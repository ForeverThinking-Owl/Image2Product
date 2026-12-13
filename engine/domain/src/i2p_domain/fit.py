"""Declared worst-case straight-dowel fit and axial chains; not physical qualification."""
from decimal import Decimal, localcontext

from .contracts import require
from .material_plan import exact, known_text
from i2p_math.tolerance import ALGORITHM, mm, decimal_text
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup
from i2p_math.material_condition import MODIFIERS

BANDS = ('pin_diameter', 'pin_length', 'from_bore_diameter', 'to_bore_diameter',
         'from_depth', 'to_depth', 'from_embed', 'from_stock_span', 'to_stock_span',
         'face_gap', 'from_clearance_limits', 'to_clearance_limits')


def band(value):
    exact(value, ('lower_mm','upper_mm'), 'tolerance interval')
    lo,hi = mm(value['lower_mm']),mm(value['upper_mm'])
    require(lo <= hi and max(abs(lo),abs(hi)) <= 100000, 'invalid tolerance interval')
    return lo,hi


def wire(interval):
    return dict(zip(('lower_mm','upper_mm'),map(decimal_text,interval)))


def nominal(value):
    return mm(format(Decimal(str(value)), 'f'))


def chain(*terms):
    result=execute_standard(ALGORITHM,{'terms':[{**wire(v),'coefficient':k} for v,k in terms]})
    require(result.get('route')=='result','registered linear chain blocked')
    return mm(result['result']['lower_mm']),mm(result['result']['upper_mm'])


def actual(center, deviation):
    n=nominal(center)
    r=chain(((n,n),1),(deviation,1))
    require(r[0]>0 and r[1]<=200000,'nonpositive or oversized physical dimension interval')
    return r


def classify(v):
    lo,hi=v
    if lo>0:return 'CLEARANCE'
    if hi<0:return 'INTERFERENCE'
    if lo<0<hi:return 'TRANSITION'
    return 'ZERO_BOUNDARY'


def contained(v,limits):
    return v[0]>=limits[0] and v[1]<=limits[1]


def normalize_size_inspection(value):
    if value is None:return None
    exact(value,('source_locator','applicability','from_position_modifier','to_position_modifier',
                 'min_span_fraction','max_from_axis_offset_mm'),'measured size declaration')
    require(all(value[k] in MODIFIERS for k in ('from_position_modifier','to_position_modifier')),'invalid position material modifier')
    span=mm(value['min_span_fraction']);offset=mm(value['max_from_axis_offset_mm'])
    require(0<span<=1 and 0<=offset<=100000,'invalid measured size coverage or offset limit')
    return {**value,'source_locator':known_text(value['source_locator']),'applicability':known_text(value['applicability']),
            'min_span_fraction':decimal_text(span),'max_from_axis_offset_mm':decimal_text(offset)}


def normalize(spec):
    fields=('source_locator','applicability','datum','max_relative_axis_offset_mm','max_face_gap_mm',*BANDS)
    has_size=isinstance(spec,dict) and 'size_inspection' in spec
    exact(spec, (*fields,'size_inspection') if has_size else fields, 'fit declaration')
    require(spec['datum']=='PARALLEL_AXES_PIN_CENTERED_FROM','unsupported assembly datum assumption')
    values={key:band(spec[key]) for key in BANDS}
    offset=mm(spec['max_relative_axis_offset_mm']); gap=mm(spec['max_face_gap_mm'])
    require(0<=offset<=100000 and 0<=gap<=100000,'invalid offset or gap limit')
    result={'source_locator':known_text(spec['source_locator']),'applicability':known_text(spec['applicability']),'datum':spec['datum'],
            'max_relative_axis_offset_mm':decimal_text(offset),'max_face_gap_mm':decimal_text(gap),
            **{key:wire(v) for key,v in values.items()}}
    if has_size:result['size_inspection']=normalize_size_inspection(spec['size_inspection'])
    return result,values,offset,gap


def build_fit_model(geometry, joinery_plan, joinery_model, tolerance_plan):
    with localcontext() as ctx:
        ctx.prec=64
        return _build(geometry,joinery_plan,joinery_model,tolerance_plan)


def _build(geometry, plan, model, tolerance):
    require(geometry.get('profile_id')=='frameless_open_equal_shelves' and isinstance(plan,dict) and
            isinstance(model,dict) and model.get('schema_version')=='i2p-cabinet-joinery/1.0','REVIEWED_JOINERY_REQUIRED')
    result = solve_dowel_fit(geometry['parts'], plan, model, tolerance)
    return {'schema_version':'i2p-cabinet-fit/1.0', **result, 'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def solve_dowel_fit(parts, plan, model, tolerance):
    """Shared interval calculation on reconstructed contacts and axial spans."""
    exact(tolerance,('contacts',),'tolerance plan')
    rows={(r['from'],r['to']):r for r in plan['contacts'] if r['state']=='DOWEL_ROW'}
    raw=tolerance['contacts'];require(isinstance(raw,list) and len(raw)==len(rows)<=160,'one tolerance decision per dowel row required')
    entries={}; configs={}
    for row in raw:
        exact(row,('from','to','spec'),'tolerance contact')
        require(isinstance(row['from'],str) and isinstance(row['to'],str),'invalid tolerance contact ID')
        key=(row['from'],row['to']);require(key in rows and key not in entries,'unknown or duplicate tolerance contact')
        spec=row['spec']
        configs[key]=None if spec is None else normalize(spec)
        entries[key]={'from':key[0],'to':key[1],'spec':None if spec is None else configs[key][0]}
    require(set(entries)==set(rows),'incomplete tolerance contact inventory')
    parts={p['id']:p for p in parts}; holes={h['hole_id']:h for h in model['holes']}
    results=[]; missing=[]; failed=[]; seen=set(); hardware_bands={}; stock_bands={}
    require(0<=len(model['connectors'])<=512,'unsupported fit connector inventory')
    for pin in model['connectors']:
        ident=pin['connector_id']; key=tuple(pin['part_ids'])
        require(ident not in seen and key in rows,'invalid fit connector identity');seen.add(ident)
        if configs[key] is None:
            missing.append(ident);continue
        spec,b,offset,gap_limit=configs[key]
        limits=plan['connector_specs'][pin['hardware_item_id']]
        a,z=(holes[h] for h in pin['hole_ids']); require((a['part_id'],z['part_id'])==key,'fit hole/part association mismatch')
        axis=pin['axis']
        pair=(b['pin_diameter'],b['pin_length'])
        require(hardware_bands.setdefault(pin['hardware_item_id'],pair)==pair,'inconsistent hardware dimensional tolerances')
        for pid,field in zip(key,('from_stock_span','to_stock_span')):
            require(stock_bands.setdefault((pid,axis),b[field])==b[field],'inconsistent panel axial span tolerances: '+pid)
        pd=actual(pin['diameter_mm'],b['pin_diameter']); pl=actual(pin['length_mm'],b['pin_length'])
        ad=actual(a['diameter_mm'],b['from_bore_diameter']); zd=actual(z['diameter_mm'],b['to_bore_diameter'])
        da=actual(a['depth_mm'],b['from_depth']); dz=actual(z['depth_mm'],b['to_depth'])
        ea=actual(pin['embed_mm'][key[0]],b['from_embed']); gap=b['face_gap']
        sa=actual(parts[key[0]]['size_mm'][axis],b['from_stock_span']);sz=actual(parts[key[1]]['size_mm'][axis],b['to_stock_span'])
        ca=chain((ad,1),(pd,-1));cz=chain((zd,1),(pd,-1))
        ez=chain((pl,1),(ea,-1),(gap,-1))
        ba=chain((da,1),(ea,-1));bz=chain((dz,1),(pl,-1),(ea,1),(gap,1))
        wa=chain((sa,1),(da,-1));wz=chain((sz,1),(dz,-1))
        minimum_embed=nominal(limits['min_embed_mm']);minimum_axial=nominal(limits['min_axial_clearance_mm']);minimum_web=nominal(limits['min_bottom_web_mm'])
        checks={'from_diametral_range':contained(ca,b['from_clearance_limits']), 'to_diametral_range':contained(cz,b['to_clearance_limits']),
                'from_rigid_clearance':ca[0]>=0, 'to_rigid_offset_clearance':cz[0]>=2*offset,
                'from_embed':ea[0]>=minimum_embed,'to_embed':ez[0]>=minimum_embed,
                'from_bottom_clearance':ba[0]>=minimum_axial,'to_bottom_clearance':bz[0]>=minimum_axial,
                'from_bottom_web':wa[0]>=minimum_web,'to_bottom_web':wz[0]>=minimum_web,
                'face_gap':gap[0]>=0 and gap[1]<=gap_limit}
        bad=[k for k,v in checks.items() if not v]
        if bad:failed.append(ident)
        results.append({'connector_id':ident,'part_ids':list(key),'status':'FAIL' if bad else 'PASS',
                        'from_fit':classify(ca),'to_fit':classify(cz),'from_clearance_mm':wire(ca),'to_clearance_mm':wire(cz),
                        'from_embed_mm':wire(ea),'to_embed_mm':wire(ez),'from_bottom_clearance_mm':wire(ba),'to_bottom_clearance_mm':wire(bz),
                        'from_bottom_web_mm':wire(wa),'to_bottom_web_mm':wire(wz),'face_gap_mm':wire(gap),
                        'max_relative_axis_offset_mm':decimal_text(offset),'to_offset_diametral_margin_mm':decimal_text(cz[0]-2*offset),
                        'input_intervals_mm':{k:wire(v) for k,v in [('pin_diameter',pd),('pin_length',pl),('from_bore_diameter',ad),('to_bore_diameter',zd),('from_depth',da),('to_depth',dz),('from_stock_span',sa),('to_stock_span',sz)]},
                        'checks':{k:'PASS' if v else 'FAIL' for k,v in checks.items()},'failed_checks':bad})
    require(len(seen)==model['connector_count'],'fit connector count mismatch')
    complete=model['status']=='NOMINAL_CONNECTIONS_COMPLETE' and bool(seen) and not missing
    status='FAIL' if failed else 'PASS' if complete else 'INCOMPLETE'
    return {'status':status,'plan':{'contacts':[entries[k] for k in sorted(entries)]},
            'algorithm':{'id':ALGORITHM,'version':lookup(ALGORITHM)['version'],'backend':'python_stdlib_explicit_canonical'},
            'connector_count':len(seen),'evaluated_count':len(results),'missing_connector_ids':sorted(missing),'failed_connector_ids':sorted(failed),
            'nominal_joinery_complete':model['status']=='NOMINAL_CONNECTIONS_COMPLETE','results':sorted(results,key=lambda r:r['connector_id']),
            'scope':'Independent declared intervals; parallel axes, pin centered in from bore, declared radial offset bound and insertion/gap datum. No angular/form errors, tolerance of edge/inter-hole webs, material deformation, multi-pin assembly motion, cabinet closure, measured conformance, load or process qualification.'}
