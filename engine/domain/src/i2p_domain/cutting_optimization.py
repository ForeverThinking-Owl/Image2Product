"""Revision-bound cabinet blank, multi-stock nesting and cutting-yield scenario."""
import hashlib
import json
import re
from decimal import Decimal, InvalidOperation, localcontext
from .contracts import require, trim, length
from .material_plan import exact, known_text, code, normalize_material_plan, inventory_status
from .gdt import unique, invalid_number
from i2p_math.manufacturing.nesting import OPTIMIZE, VERIFY
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE='cabinet_cutting_optimization_json'
MAX_BYTES=1024*1024
AUTHORITY='REVIEWED_MANUFACTURING_SCENARIO_NOT_MEASUREMENT'
OBJECTIVE='MIN_COST_THEN_NEW_SHEETS_THEN_TOTAL_SHEETS_THEN_WASTE_THEN_CUTS'
DECIMAL=re.compile(r'[0-9]{1,10}(?:\.[0-9]{1,8})?')
INTEGER=re.compile(r'[0-9]{1,6}')
GRAIN=('U','V','NONE')
KINDS=('NEW_STOCK','REMNANT')
STOCK_FIELDS=('stock_id','kind','material_id','thickness_mm','u_mm','v_mm','kerf_mm','trim_mm','grain_axis',
              'available_sheets','cost_per_sheet','minimum_remnant_mm','source_locator','applicability')
SCOPE=('Reviewed Product IR and material inventory; derived core-board blanks from explicit edge-band allowances; bounded multi-start '
       'multi-stock rectangular guillotine plan with grain, kerf, trim, stock availability, incremental cost, cut-tree verification and '
       'candidate offcut accounting. No global optimum, irregular nesting, machine safety, clamping or production release.')


def describe():
    return {'artifact_type':TYPE,'tool':'i2p_external_artifact_import',
            'provider':{'id':'image2project.external_cutting_optimization','version':'1.0.0','transport':'file_exchange'},
            'capability_id':'validation.dfm','profile_id':'frameless_open_equal_shelves','max_bytes':MAX_BYTES,
            'input_directory':'work/external','filename_pattern':r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$',
            'source_path':'inputs/external-cutting-optimization.json',
            'output_path':'engineering/cutting-optimization-scenario.json','output_kind':'reviewed_cutting_optimization_scenario',
            'units':'mm','requires':'Current reviewed cabinet Product IR with complete material inventory, sourced blank/grain rules and actual stock inventory/cost',
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}


def decimal_value(value,label,low=Decimal(0),high=Decimal('1000000000'),positive=False):
    require(isinstance(value,str) and DECIMAL.fullmatch(value),label+' must be a decimal string')
    try: result=Decimal(value)
    except InvalidOperation: raise ValueError('invalid '+label) from None
    require(result.is_finite() and low<=result<=high and (not positive or result>0),label+' outside range')
    return result


def integer_value(value,label,low,high):
    require(isinstance(value,str) and INTEGER.fullmatch(value),label+' must be an integer string')
    result=int(value);require(low<=result<=high,label+' outside range');return result


def incomplete(revision,source_sha256,size,provenance,blockers,**fields):
    return {'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
            'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':size,'scenario_status':'INCOMPLETE',
            'blockers':blockers,'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'reviewed_manufacturing_inputs','status':'NOT_RUN','method':'Incomplete required evidence','scope':SCOPE},
                      {'id':'independent_cut_tree_verification','status':'NOT_RUN','method':'No complete plan','scope':'No cutting plan admitted.'},
                      {'id':'machine_safety_validation','status':'NOT_RUN','method':'Outside contract','scope':'No saw safety or production release.'}],
            'warnings':['No cut plan was generated because reviewed manufacturing inputs are incomplete.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE',**fields}


def _stock_options(rows,material_rows):
    require(isinstance(rows,list) and 1<=len(rows)<=12,'stock options must contain 1..12 entries')
    options=[];sources={};seen=set()
    for row in rows:
        exact(row,STOCK_FIELDS,'stock option')
        sid=code(row['stock_id']);require(sid not in seen,'duplicate stock option id');seen.add(sid)
        require(row['kind'] in KINDS,'invalid stock option kind')
        mid=code(row['material_id']);material=material_rows.get(mid)
        require(material is not None,'stock material is not present in reviewed panel inventory')
        thickness=decimal_value(row['thickness_mm'],'stock thickness',positive=True)
        require(thickness==Decimal(material['thickness_mm']),'stock thickness differs from reviewed material')
        u=decimal_value(row['u_mm'],'stock U',positive=True);v=decimal_value(row['v_mm'],'stock V',positive=True)
        kerf=decimal_value(row['kerf_mm'],'saw kerf')
        exact(row['trim_mm'],('uMin','uMax','vMin','vMax'),'stock trim');trim_row=row['trim_mm']
        trims={k:decimal_value(x,'stock trim '+k,high=Decimal(10000)) for k,x in trim_row.items()}
        require(u-trims['uMin']-trims['uMax']>0 and v-trims['vMin']-trims['vMax']>0,'stock trim consumes sheet')
        grain=row['grain_axis'];require(grain in GRAIN,'invalid stock grain axis')
        available=integer_value(row['available_sheets'],'available sheets',1,1000)
        cost=decimal_value(row['cost_per_sheet'],'stock cost')
        if row['kind']=='NEW_STOCK':require(cost>0,'new stock requires positive source cost')
        else:require(cost==0 and available==1,'remnant must be one physically inventoried sheet with zero incremental cost')
        exact(row['minimum_remnant_mm'],('u_mm','v_mm'),'minimum remnant dimensions');minimum=row['minimum_remnant_mm']
        minimum={k:decimal_value(x,'minimum remnant '+k,positive=True,high=Decimal(100000)) for k,x in minimum.items()}
        source={'source_locator':known_text(row['source_locator']),'applicability':known_text(row['applicability'])}
        stock={'material_id':mid,'thickness_mm':float(thickness),'u_mm':float(u),'v_mm':float(v),'kerf_mm':float(kerf),
               'trim_mm':{k:float(x) for k,x in trims.items()},'max_sheets':available}
        options.append({'stock_id':sid,'kind':row['kind'],'stock':stock,'grain_axis':grain,'available_sheets':available,
                        'cost_per_sheet':format(cost.normalize(),'f') if cost else '0',
                        'minimum_remnant_mm':{k:float(x) for k,x in minimum.items()}})
        sources[sid]={**source,'kind':row['kind'],'material_id':mid,'thickness_mm':format(thickness.normalize(),'f'),
                      'stock_u_mm':format(u.normalize(),'f'),'stock_v_mm':format(v.normalize(),'f'),'kerf_mm':format(kerf.normalize(),'f'),
                      'trim_mm':{k:format(x.normalize(),'f') if x else '0' for k,x in trims.items()},
                      'minimum_remnant_mm':{k:format(x.normalize(),'f') for k,x in minimum.items()},
                      'grain_axis':grain,'available_sheets':available,'cost_per_sheet':format(cost.normalize(),'f') if cost else '0'}
    return options,sources


def validate(revision,product_ir,raw,source_sha256,provenance):
    require(0<len(raw)<=MAX_BYTES and hashlib.sha256(raw).hexdigest()==source_sha256,'cutting scenario size or digest mismatch')
    data=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_int=invalid_number,parse_float=invalid_number,parse_constant=invalid_number)
    exact(data,('schema_version','revision_sha256','units','scenario_authority','review','currency_code','objective_policy',
                'blank_rules','stock_options','max_search_evaluations'),'cutting optimization scenario')
    require(data['schema_version']=='i2p-cabinet-cutting/1.0' and data['revision_sha256']==revision and data['units']=='mm' and
            data['scenario_authority']==AUTHORITY,'cutting scenario identity or authority mismatch')
    review=data['review'];exact(review,('confirmed','user_answer'),'cutting review')
    require(review['confirmed'] is True and isinstance(review['user_answer'],str) and trim(review['user_answer']) and
            length(review['user_answer'])<=4000,'actual explicit cutting scenario review required')
    currency=data['currency_code'];require(isinstance(currency,str) and re.fullmatch(r'[A-Z]{3}',currency),'ISO-style currency code required')
    require(data['objective_policy']==OBJECTIVE,'unsupported cutting objective policy')
    budget=integer_value(data['max_search_evaluations'],'search evaluation budget',1,100000)
    geometry=product_ir.get('nominal_geometry');require(isinstance(geometry,dict),'reviewed nominal geometry required')
    parts=geometry.get('parts');require(isinstance(parts,list) and 4<=len(parts)<=55,'unsupported cabinet panel inventory')
    nominal={p['id']:p for p in parts};require(len(nominal)==len(parts),'duplicate nominal panel id')
    require(product_ir.get('profile_id','frameless_open_equal_shelves')=='frameless_open_equal_shelves','unsupported furniture profile')
    require('material_plan' in product_ir,'reviewed material inventory required')
    material=normalize_material_plan(parts,product_ir['material_plan'])
    require(material==product_ir['material_plan'],'reviewed material reconstruction mismatch')
    if inventory_status(material)!='DECLARATION_COMPLETE':
        missing=[pid for pid,value in material['panels'].items() if value is None]
        return incomplete(revision,source_sha256,len(raw),provenance,[{'code':'MATERIAL_INVENTORY_INCOMPLETE','panel_ids':missing}],
                          material_inventory_status='INCOMPLETE')
    edge_state=material['categories']['edge_band']['state']
    if edge_state=='UNRESOLVED':
        return incomplete(revision,source_sha256,len(raw),provenance,[{'code':'EDGE_BAND_INVENTORY_UNRESOLVED'}],
                          material_inventory_status='DECLARATION_COMPLETE')
    rules=data['blank_rules']
    require(isinstance(rules,dict),'blank_rules must be an exact panel map')
    if set(rules)!=set(nominal):
        missing=sorted(set(nominal)-set(rules));extra=sorted(set(rules)-set(nominal))
        return incomplete(revision,source_sha256,len(raw),provenance,[{'code':'BLANK_RULE_INVENTORY_MISMATCH','missing':missing,'extra':extra}])
    pieces=[];blank_records={};blank_sources={};edge_items=[x for x in material['items'] if x['category']=='edge_band']
    any_band=False
    for pid,panel in sorted(nominal.items()):
        rule=rules[pid];exact(rule,('edge_band_mm','grain_axis','allow_rotate','source_locator','applicability'),'panel blank rule')
        exact(rule['edge_band_mm'],('uMin','uMax','vMin','vMax'),'panel edge band allowances');band=rule['edge_band_mm']
        bands={k:decimal_value(v,'edge band '+pid+'/'+k,high=Decimal(20)) for k,v in band.items()}
        grain=rule['grain_axis'];require(grain in GRAIN,'invalid panel grain axis')
        require(type(rule['allow_rotate']) is bool,'allow_rotate requires explicit boolean')
        source={'source_locator':known_text(rule['source_locator']),'applicability':known_text(rule['applicability'])}
        mat=material['panels'][pid];require(mat is not None,'panel material missing')
        finished=panel['finished_panel_mm']
        fu=Decimal(str(finished['u']));fv=Decimal(str(finished['v']))
        with localcontext() as ctx:
            ctx.prec=64
            expected_u=fu-bands['uMin']-bands['uMax'];expected_v=fv-bands['vMin']-bands['vMax']
        require(expected_u>0 and expected_v>0,'edge bands consume panel '+pid)
        blank=execute_standard('manufacturing.panel_blank',{'finished_u_mm':float(fu),'finished_v_mm':float(fv),
                    'bands':{k:float(v) for k,v in bands.items()}})
        require(blank.get('route')=='result','registered panel blank calculation blocked')
        result=blank['result']
        require(abs(Decimal(str(result['blank_u_mm']))-expected_u)<=Decimal('0.00000001') and
                abs(Decimal(str(result['blank_v_mm']))-expected_v)<=Decimal('0.00000001'),'registered blank calculation mismatch')
        edge_length=(fv if bands['uMin']>0 else Decimal(0))+(fv if bands['uMax']>0 else Decimal(0))+\
                    (fu if bands['vMin']>0 else Decimal(0))+(fu if bands['vMax']>0 else Decimal(0))
        has_band=any(v>0 for v in bands.values());any_band=any_band or has_band
        if has_band:
            require(edge_state=='DECLARED' and any(pid in item['part_ids'] and item['unit']=='m' for item in edge_items),
                    'edge-banded panel requires a declared associated linear-metre edge-band BOM item: '+pid)
        mid=mat['code'];thickness=Decimal(mat['thickness_mm'])
        pieces.append({'id':pid,'u_mm':float(expected_u),'v_mm':float(expected_v),'thickness_mm':float(thickness),
                       'material_id':mid,'allow_rotate':rule['allow_rotate'],'grain_axis':grain})
        blank_records[pid]={'material_id':mid,'thickness_mm':format(thickness.normalize(),'f'),
                            'finished_u_mm':str(fu),'finished_v_mm':str(fv),
                            'edge_band_mm':{k:format(v.normalize(),'f') if v else '0' for k,v in bands.items()},
                            'blank_u_mm':format(expected_u.normalize(),'f'),'blank_v_mm':format(expected_v.normalize(),'f'),
                            'grain_axis':grain,'allow_rotate':rule['allow_rotate'],'edge_band_required_length_mm':format(edge_length.normalize(),'f')}
        blank_sources[pid]=source
    require(not any_band or edge_state=='DECLARED','edge band material declaration required')
    material_rows={v['code']:v for v in material['panels'].values() if v is not None}
    if data['stock_options']==[]:
        return incomplete(revision,source_sha256,len(raw),provenance,[{'code':'STOCK_INVENTORY_MISSING'}],
                          material_inventory_status='DECLARATION_COMPLETE',blank_records=blank_records,blank_sources=blank_sources)
    stock_options,stock_sources=_stock_options(data['stock_options'],material_rows)
    piece_groups={(p['material_id'],p['thickness_mm']) for p in pieces}
    stock_groups={(o['stock']['material_id'],o['stock']['thickness_mm']) for o in stock_options}
    missing_groups=sorted([{'material_id':m,'thickness_mm':t} for m,t in piece_groups if (m,t) not in stock_groups],
                          key=lambda x:(x['material_id'],x['thickness_mm']))
    if missing_groups:
        return incomplete(revision,source_sha256,len(raw),provenance,[{'code':'NO_STOCK_OPTION_FOR_PANEL_GROUP','groups':missing_groups}],
                          material_inventory_status='DECLARATION_COMPLETE',blank_records=blank_records,blank_sources=blank_sources)
    math_inputs={'stock_options':stock_options,'pieces':pieces,'currency_code':currency,'max_search_evaluations':budget}
    solved=execute_standard(OPTIMIZE,math_inputs);require(solved.get('route')=='result','registered nesting optimizer blocked')
    plan=solved['result']
    require(plan.get('schema_version')=='i2p-nesting/1.0' and plan.get('status') in ('PASS','INCOMPLETE') and
            plan.get('authority')=='ENGINEERING_DRAFT' and plan.get('production_release')=='NONE','invalid nesting optimizer result')
    base_result={'schema_version':'i2p-external-artifact-validation/1.0','artifact_type':TYPE,'validator':describe()['provider'],
                 'revision_sha256':revision,'source_sha256':source_sha256,'size_bytes':len(raw),'currency_code':currency,
                 'material_inventory_status':'DECLARATION_COMPLETE','panel_count':len(parts),'piece_count':len(pieces),
                 'blank_records':blank_records,'blank_sources':blank_sources,'stock_sources':stock_sources,
                 'objective_policy':OBJECTIVE,'algorithm':{'id':OPTIMIZE,'version':lookup(OPTIMIZE)['version']},
                 'verifier_algorithm':{'id':VERIFY,'version':lookup(VERIFY)['version']},
                 'provenance':provenance,'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
                 'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
    if plan['status']!='PASS':
        return {**base_result,'scenario_status':'INCOMPLETE','search_status':plan['search_status'],
                'blocking':plan.get('blocking'),'optimization':plan['optimization'],
                'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                          {'id':'reviewed_blank_and_stock_inputs','status':'PASS','method':'Exact Product IR/material/blank/stock identity','scope':SCOPE},
                          {'id':'bounded_nesting_search','status':'NOT_RUN','method':'No feasible heuristic plan','scope':'No general infeasibility proof.'},
                          {'id':'machine_safety_validation','status':'NOT_RUN','method':'Outside contract','scope':'No saw safety or production release.'}],
                'warnings':['No feasible plan found within the bounded heuristic family; this does not prove general nesting infeasibility.'] }
    verify_inputs={'stock_options':stock_options,'pieces':pieces,'sheets':plan['sheets'],'currency_code':currency}
    checked=execute_standard(VERIFY,verify_inputs);require(checked.get('route')=='result','independent nesting verifier blocked')
    verified=checked['result'];require(verified.get('ok') is True and verified['report']==plan['report'] and
            verified['cut_sequence']==plan['cut_sequence'] and verified['candidate_remnants']==plan['candidate_remnants'],
            'independent cutting tree verification differs from optimizer output')
    remnants=[]
    for row in verified['candidate_remnants']:
        source=stock_sources[row['stock_id']]
        remnants.append({**row,'source_locator':source['source_locator'],'applicability':source['applicability'],
                         'stock_kind':source['kind'],'reuse_requires_physical_remeasurement':True})
    cutting_plan={'schema_version':plan['schema_version'],'strategy':plan['strategy'],'stock_options':data['stock_options'],'pieces':pieces,'sheets':plan['sheets'],
                  'cut_sequence':verified['cut_sequence'],'candidate_remnants':remnants,'report':verified['report'],
                  'optimization':plan['optimization'],'objective_policy':OBJECTIVE,'optimality_proven':False,
                  'note':plan['note']}
    return {**base_result,'scenario_status':'PASS','search_status':plan['search_status'],
            'optimization':plan['optimization'],'cutting_plan':cutting_plan,
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 and revision binding','scope':'Byte identity only.'},
                      {'id':'reviewed_blank_and_stock_inputs','status':'PASS','method':'Exact Product IR/material/blank/stock identity','scope':'Declared source and applicability, not independently proven.'},
                      {'id':'grain_kerf_trim_inventory','status':'PASS','method':'Independent orientation, stock availability and guillotine geometry checks','scope':'Rectangular full-length cuts only.'},
                      {'id':'independent_cut_tree_verification','status':'PASS','method':'Existing independent guillotine verifier plus multi-stock inventory/grain/cost verification','scope':'Dimensions, piece inventory, cut tree and area conservation.'},
                      {'id':'machine_safety_validation','status':'NOT_RUN','method':'Outside contract','scope':'Saw sequence, guarding, clamps, handling, operator safety and machine execution.'}],
            'warnings':['Optimization is a bounded multi-start greedy heuristic; global optimality is not proven.',
                        'Candidate remnants are planning envelopes only; physically inspect and remeasure each remnant before adding it to stock inventory.',
                        'Material cost is incremental declared sheet cost only; taxes, transport, labor, supplier minimums and disposal are excluded.',
                        'Saw handling, clamp placement, machine-specific cut order, edge banding application, drilling, machining and production release remain outside this contract.'],
            'algorithm_scope':SCOPE}
