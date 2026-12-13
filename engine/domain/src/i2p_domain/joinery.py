"""Nominal coaxial dowel rows on declared contacts; no machining or load approval."""
from collections import defaultdict
from decimal import Decimal
import math

from .contracts import require
from .material_plan import exact, code, known_text, text, decimal, canonical_decimal, normalize_material_plan
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

AXES = ('x', 'y', 'z')
LOCAL = ('u', 'v', 'n')
EPS = 1e-7
MAX_INSTANCES = 512
SPEC_MM = ('diameter_mm', 'length_mm', 'min_embed_mm', 'min_axial_clearance_mm',
           'min_edge_web_mm', 'min_bottom_web_mm', 'min_between_holes_mm')
ROW_MM = ('pitch_mm', 'depth_from_mm', 'depth_to_mm', 'embed_from_mm', 'embed_to_mm')


def positive_mm(value):
    n = decimal(value)
    require(n <= 100000, 'joinery dimension outside range')
    return canonical_decimal(n)


def number(value):
    require(type(value) in (int, float) and math.isfinite(value), 'nonfinite nominal coordinate')
    return float(value)


def point_dict(values, axes=AXES):
    return dict(zip(axes, values))


def part_frame(part):
    lo = [number(part['origin_mm'][k]) for k in AXES]
    size = [number(part['size_mm'][k]) for k in AXES]
    require(all(0 < s <= 100000 for s in size), 'invalid nominal panel extent')
    axes = [part['local_axes'][k] for k in ('u', 'v', 'normal')]
    require(all(isinstance(a, str) and len(a) == 2 and a[0] in '+-' and a[1] in AXES for a in axes) and
            len({a[1] for a in axes}) == 3, 'invalid local panel axes')
    return lo, size, [(AXES.index(a[1]), 1 if a[0] == '+' else -1) for a in axes]


def contact_index(parts, contacts):
    require(isinstance(contacts, list) and len(contacts) <= 160, 'unsupported contact inventory')
    index = {}
    for c in contacts:
        key = (c['from'], c['to']); axis = AXES.index(c['normal_axis']); plane = number(c['coordinate_mm'])
        require(key[0] in parts and key[1] in parts and key[0] != key[1] and key not in index, 'invalid contact identity')
        bounds = {AXES.index(r['axis']): (number(r['min_mm']), number(r['max_mm'])) for r in c['face_bounds']}
        require(set(bounds) == set(range(3)) - {axis} and all(a < b for a,b in bounds.values()), 'invalid contact bounds')
        sides = []
        for pid in key:
            lo, size, _ = part_frame(parts[pid]); hi = [a+b for a,b in zip(lo,size)]
            low, high = abs(plane-lo[axis]) <= EPS, abs(plane-hi[axis]) <= EPS
            require(low != high, 'contact is not a unique panel face')
            require(all(a >= lo[k]-EPS and b <= hi[k]+EPS for k,(a,b) in bounds.items()), 'contact outside panel')
            sides.append(1 if low else -1)  # drilling direction into the panel
        require(sides[0] == -sides[1], 'contact faces do not oppose')
        index[key] = (axis, plane, bounds, sides)
    return index


def normalize_specs(plan, material):
    specs = plan['connector_specs']
    require(isinstance(specs, dict) and len(specs) <= 150, 'invalid connector specifications')
    hardware = {i['id']:i for i in material['items'] if i['category'] == 'hardware'}
    assigned_codes = {m['code'] for m in material['panels'].values() if m is not None}
    normalized = {}
    for ident, spec in specs.items():
        require(code(ident) in hardware, 'connector spec must reference a hardware BOM item')
        exact(spec, ('kind','source_locator','applicability','compatible_material_codes',*SPEC_MM), 'connector spec')
        require(spec['kind'] == 'CYLINDRICAL_DOWEL', 'unsupported connector kind')
        codes = spec['compatible_material_codes']
        require(isinstance(codes,list) and 1 <= len(codes) <= len(assigned_codes) and all(isinstance(c,str) and c in assigned_codes for c in codes) and len(set(codes)) == len(codes), 'invalid compatible material codes')
        row = {'kind': spec['kind'], 'source_locator': known_text(spec['source_locator']),
               'applicability': known_text(spec['applicability']), 'compatible_material_codes': sorted(codes)}
        row.update({k:positive_mm(spec[k]) for k in SPEC_MM})
        require(2*Decimal(row['min_embed_mm']) <= Decimal(row['length_mm']), 'connector length cannot satisfy two embeddings')
        normalized[ident] = row
    return normalized, hardware


def hole(part, entry, axis, sign, depth, radius, spec, ident, connector_id):
    depth_text=canonical_decimal(depth); depth=float(depth)
    lo,size,frame = part_frame(part); hi=[a+b for a,b in zip(lo,size)]
    edge = float(spec['min_edge_web_mm']); bottom=float(spec['min_bottom_web_mm'])
    require(size[axis]-depth >= bottom, 'blind hole breaks through or lacks bottom web: '+ident)
    require(all(min(entry[k]-lo[k],hi[k]-entry[k]) >= radius+edge for k in range(3) if k!=axis), 'hole lacks panel edge web: '+ident)
    # Entry exactly on the part face, including when the contact rectangle has tiny numerical noise.
    entry=list(entry); entry[axis]=lo[axis] if sign>0 else hi[axis]
    end=entry.copy(); end[axis]+=sign*depth
    lower=[min(a,b) if k==axis else a-radius for k,(a,b) in enumerate(zip(entry,end))]
    upper=[max(a,b) if k==axis else a+radius for k,(a,b) in enumerate(zip(entry,end))]
    local=[entry[k]-lo[k] if s>0 else hi[k]-entry[k] for k,s in frame]
    local_axis=next(i for i,(k,s) in enumerate(frame) if k==axis); local_sign=sign*frame[local_axis][1]
    direction=[sign if k==axis else 0 for k in range(3)]
    local_direction=[local_sign if k==local_axis else 0 for k in range(3)]
    record={'hole_id':ident,'connector_id':connector_id,'part_id':part['id'],'kind':'BLIND_CYLINDRICAL',
            'entry_mm':point_dict(entry),'direction':point_dict(direction),'end_mm':point_dict(end),
            'local_entry_mm':point_dict(local,LOCAL),'local_direction':point_dict(local_direction,LOCAL),
            'entry_face':LOCAL[local_axis]+('_min' if local_sign>0 else '_max'),
            'diameter_mm':spec['diameter_mm'],'depth_mm':depth_text}
    return record,lower,upper


def check_separation(prior, lower, upper, web, ident):
    # Conservative separation of cylinder bounding boxes. Reject uncertain crossing or close holes.
    for other,lo,hi,margin in prior:
        gap=max(max(a-d,c-b) for a,b,c,d in zip(lower,upper,lo,hi))
        require(gap >= max(web,margin), 'hole envelopes intersect or lack separation: '+other+' / '+ident)


def build_joinery_model(geometry, contacts, material_plan, joinery_plan):
    require(geometry.get('profile_id') == 'frameless_open_equal_shelves', 'unsupported joinery profile')
    require(material_plan is not None, 'REVIEWED_MATERIAL_PLAN_REQUIRED')
    parts_list=geometry['parts']; material=normalize_material_plan(parts_list, material_plan)
    model = solve_joint_rows(parts_list, contacts, material, joinery_plan, geometry['coordinate_system'])
    return {'schema_version':'i2p-cabinet-joinery/1.0', **model,
            'scope':'Nominal declared cylindrical dowel geometry and conservative hole-envelope checks; no source verification, fit/tolerance, strength, assembly sequence, tool access, machining or manufacturing approval. Existing CAD/mesh/drawing artifacts remain unmachined nominal geometry.',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def solve_joint_rows(parts_list, contacts, material, joinery_plan, coordinate_system):
    """Shared local frames, row placement, embedment, web and hardware checks."""
    parts={p['id']:p for p in parts_list}
    exact(joinery_plan, ('connector_specs','contacts'), 'joinery plan')
    index=contact_index(parts,contacts)
    specs,hardware=normalize_specs(joinery_plan,material)
    rows=joinery_plan['contacts']; require(isinstance(rows,list) and len(rows)==len(index), 'every nominal contact requires one explicit decision')
    normalized={}; by_part=defaultdict(list); holes=[]; connectors=[]; constraints=[]; used=defaultdict(int); associations=defaultdict(set)
    graph={pid:set() for pid in parts}; unresolved=[]
    for row in rows:
        require(isinstance(row,dict), 'invalid joinery contact decision')
        state=row.get('state'); key=(row.get('from'),row.get('to'))
        require(all(isinstance(k,str) for k in key) and key in index and key not in normalized, 'unknown or duplicate contact decision')
        base=('from','to','state','note')
        if state in ('UNRESOLVED','NO_CONNECTOR'):
            exact(row,base,'contact decision'); normalized[key]={**row,'note':text(row['note'],500)}
            if state=='UNRESOLVED':unresolved.append('Unresolved contact: '+key[0]+' / '+key[1])
            continue
        require(state=='DOWEL_ROW', 'unsupported contact state')
        exact(row,(*base,'hardware_item_id','row_axis','count',*ROW_MM),'dowel row')
        ident=row['hardware_item_id']; require(isinstance(ident,str) and ident in specs,'missing connector specification')
        spec=specs[ident]; item=hardware[ident]
        require(set(key)<=set(item['part_ids']), 'connector part association differs from BOM')
        for pid in key:
            panel=material['panels'][pid]
            require(panel is not None and panel['code'] in spec['compatible_material_codes'], 'undeclared connector/material applicability: '+pid)
        axis,plane,bounds,sides=index[key]; row_axis=row['row_axis']
        require(row_axis in AXES and AXES.index(row_axis) in bounds, 'row axis must lie in the contact plane')
        count=row['count']; require(type(count) is int and 1<=count<=16 and len(connectors)+count<=MAX_INSTANCES,'connector row or project limit exceeded')
        mm={k:positive_mm(row[k]) for k in ROW_MM}
        embeds=[Decimal(mm['embed_from_mm']),Decimal(mm['embed_to_mm'])]; depths=[Decimal(mm['depth_from_mm']),Decimal(mm['depth_to_mm'])]
        require(sum(embeds)==Decimal(spec['length_mm']), 'connector length differs from total nominal embedding')
        require(all(e>=Decimal(spec['min_embed_mm']) and d-e>=Decimal(spec['min_axial_clearance_mm']) for e,d in zip(embeds,depths)), 'insufficient embed or blind-hole axial clearance')
        radius=float(spec['diameter_mm'])/2; margin=radius+float(spec['min_edge_web_mm']); along=AXES.index(row_axis); transverse=next(k for k in bounds if k!=along)
        a,b=bounds[along]; t0,t1=bounds[transverse]
        calculation=execute_standard('geometry.centered_row',{'span_mm':b-a,'pitch_mm':float(mm['pitch_mm']),'count':count})
        require(calculation.get('route')=='result', 'registered centered-row calculation blocked')
        offsets=calculation['result']['positions_mm']; require(len(offsets)==count, 'invalid registered row result')
        normalized[key]={**row,**mm,'note':text(row['note'],500)}
        used[ident]+=count; associations[ident].update(key)
        require(Decimal(used[ident])<=Decimal(item['quantity']), 'connector quantity exceeds reviewed BOM: '+ident)
        for i,offset in enumerate(offsets,1):
            p=[0.0]*3; p[axis]=plane;p[along]=a+offset;p[transverse]=(t0+t1)/2
            require(all(min(p[k]-l,h-p[k])>=margin for k,(l,h) in bounds.items()), 'dowel row exceeds contact edge web')
            cid='joint:'+key[0]+':'+key[1]+':'+str(i); hids=[]
            for j,pid in enumerate(key):
                hid=cid+':'+str(j+1); h,lo,hi=hole(parts[pid],p,axis,sides[j],depths[j],radius,spec,hid,cid)
                web=float(spec['min_between_holes_mm']); check_separation(by_part[pid],lo,hi,web,hid)
                by_part[pid].append((hid,lo,hi,web)); holes.append(h);hids.append(hid)
            connectors.append({'connector_id':cid,'hardware_item_id':ident,'material_code':item['code'],'part_ids':list(key),
                               'interface_center_mm':point_dict(p),'axis':AXES[axis],'length_mm':spec['length_mm'],'diameter_mm':spec['diameter_mm'],
                               'embed_mm':dict(zip(key,map(canonical_decimal,embeds))),'hole_ids':hids})
            constraints.append({'connector_id':cid,'kind':'COAXIAL_OPPOSED_BLIND_HOLES','hole_ids':hids,'part_ids':list(key),
                                'nominal_contact_coordinate_mm':plane,'normal_axis':AXES[axis],'inward_directions':sides,
                                'nominal_gap_mm':0,'assembly_motion':'NOT_EVALUATED'})
        graph[key[0]].add(key[1]); graph[key[1]].add(key[0])
    require(set(normalized)==set(index) and set(specs)==set(used), 'missing contact or unused connector specification')
    counts=[]
    for ident,item in sorted(hardware.items()):
        complete=Decimal(used[ident])==Decimal(item['quantity']) and associations[ident]==set(item['part_ids'])
        counts.append({'hardware_item_id':ident,'bom_quantity':item['quantity'],'assigned_quantity':used[ident],
                       'assigned_part_ids':sorted(associations[ident]),'status':'MATCH' if complete else 'UNALLOCATED_OR_INCOMPLETE'})
        if not complete:unresolved.append('Unallocated hardware or part association: '+ident)
    if material['categories']['hardware']['state']!='DECLARED':unresolved.append('Hardware inventory not fully declared')
    visited=set(); pending=[next(iter(parts))]
    while pending:
        pid=pending.pop()
        if pid not in visited:visited.add(pid);pending.extend(sorted(graph[pid]-visited))
    connected=len(visited)==len(parts)
    if not connected:unresolved.append('Nominal connector graph is disconnected')
    status='NOMINAL_CONNECTIONS_COMPLETE' if not unresolved else 'INCOMPLETE'
    return {'status':status,
            'plan':{'connector_specs':specs,'contacts':[normalized[k] for k in sorted(normalized)]},
            'row_algorithm':{'id':'geometry.centered_row','version':lookup('geometry.centered_row')['version'],'backend':'python_stdlib_explicit_canonical'},
            'coordinate_system':coordinate_system,'connector_count':len(connectors),'hole_count':len(holes),
            'connectors':sorted(connectors,key=lambda r:r['connector_id']),'holes':sorted(holes,key=lambda r:r['hole_id']),
            'assembly_constraints':sorted(constraints,key=lambda r:r['connector_id']),'hardware_reconciliation':counts,
            'connection_graph_connected':connected,'unresolved':sorted(unresolved)}
