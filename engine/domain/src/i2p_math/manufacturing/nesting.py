"""Bounded multi-stock guillotine nesting with grain, cost, inventory and remnant accounting."""
from decimal import Decimal, InvalidOperation
import math
import re
from ..contracts import exact, finite, require
from .guillotine import EPS, MAX_NODES, _id, validate_stock, verify_guillotine

OPTIMIZE = 'manufacturing.nesting_optimize'
VERIFY = 'manufacturing.nesting_verify'
MAX_PIECES, MAX_STOCK_OPTIONS, MAX_SHEETS = 512, 12, 1000
MAX_EVALUATIONS = 100000
GRAIN = ('U', 'V', 'NONE')
KINDS = ('NEW_STOCK', 'REMNANT')
OPTION_FIELDS = ('stock_id','kind','stock','grain_axis','available_sheets','cost_per_sheet','minimum_remnant_mm')
PIECE_FIELDS = ('id','u_mm','v_mm','thickness_mm','material_id','allow_rotate','grain_axis')
SCOPE = ('bounded multi-start greedy rectangular guillotine planning with declared stock inventory, grain orientation, trim, kerf, '
         'sheet cost, cutting-tree sequence and candidate offcut accounting; no global optimum, irregular nesting, machine safety or release')
STRATEGIES = ('AREA_DESC','LONG_SIDE_DESC','SHORT_SIDE_DESC','PERIMETER_DESC','U_DESC','V_DESC')


def _cost(value):
    require(isinstance(value,str) and re.fullmatch(r'[0-9]{1,10}(?:\.[0-9]{1,8})?',value),'nonnegative decimal cost string required')
    try: result=Decimal(value)
    except InvalidOperation: raise ValueError('invalid stock cost') from None
    require(result.is_finite() and 0<=result<=Decimal('1000000000'),'stock cost outside range')
    return result


def _wire_cost(value):
    return format(value.normalize(),'f') if value else '0'


def _grain(value,label):
    require(value in GRAIN,label+' must be U, V or NONE')
    return value


def _grain_allows(piece,stock,rotated):
    p,s=piece['grain_axis'],stock['grain_axis']
    if p=='NONE' or s=='NONE':return True
    axis=('V' if p=='U' else 'U') if rotated else p
    return axis==s


def _orientations(piece,stock):
    # A square can still need a quarter-turn to satisfy the specified grain.
    distinct = piece['u_mm'] != piece['v_mm'] or not _grain_allows(piece, stock, False)
    rows=[False,True] if piece['allow_rotate'] and distinct else [False]
    return [r for r in rows if _grain_allows(piece,stock,r)]


def validate_stock_options(rows):
    require(isinstance(rows,list) and 1<=len(rows)<=MAX_STOCK_OPTIONS,'stock option count outside 1..12')
    options={};groups={}
    for row in rows:
        exact(row,OPTION_FIELDS,'stock option')
        sid=_id(row['stock_id'],'stock_id')
        require(sid not in options,'duplicate stock option '+sid)
        require(row['kind'] in KINDS,'invalid stock kind')
        stock=row['stock'];root=validate_stock(stock)
        require(type(row['available_sheets']) is int and 1<=row['available_sheets']<=MAX_SHEETS and
                stock['max_sheets']==row['available_sheets'],'stock availability and max_sheets must match')
        grain=_grain(row['grain_axis'],'stock grain axis')
        cost=_cost(row['cost_per_sheet'])
        if row['kind']=='NEW_STOCK':require(cost>0,'new stock must have positive sourced cost')
        else:require(cost==0 and row['available_sheets']==1,'a remnant is one physical zero-incremental-cost stock option')
        minimum=exact(row['minimum_remnant_mm'],('u_mm','v_mm'),'minimum remnant')
        minimum={k:finite(v,k,1e-6,100000) for k,v in minimum.items()}
        option={**row,'stock_id':sid,'root':root,'grain_axis':grain,'cost':cost,'minimum_remnant_mm':minimum}
        options[sid]=option
        key=(stock['material_id'],stock['thickness_mm'])
        groups.setdefault(key,[]).append(sid)
    return options,groups


def validate_nesting_pieces(rows):
    require(isinstance(rows,list) and 1<=len(rows)<=MAX_PIECES,'nesting piece count outside 1..512')
    pieces={};groups={}
    for row in rows:
        exact(row,PIECE_FIELDS,'nesting piece')
        pid=_id(row['id'],'piece id')
        require(pid not in pieces,'duplicate piece '+pid)
        finite(row['u_mm'],'piece.u_mm',1e-6,100000);finite(row['v_mm'],'piece.v_mm',1e-6,100000)
        finite(row['thickness_mm'],'piece.thickness_mm',1e-6,100000)
        _id(row['material_id'],'piece material_id')
        require(type(row['allow_rotate']) is bool,'allow_rotate requires explicit boolean')
        piece={**row,'grain_axis':_grain(row['grain_axis'],'piece grain axis')}
        pieces[pid]=piece
        groups.setdefault((piece['material_id'],piece['thickness_mm']),[]).append(pid)
    return pieces,groups


def _leaf(rect):
    return {**rect,'kind':'free'}


def _split(node,axis,at,first,second,kerf):
    total=node['w'] if axis=='u' else node['h']
    if abs(total-at)<=EPS:return first
    return {**node,'kind':'cut','axis':axis,'offset_mm':at,'kerf_mm':kerf,'children':[first,second]}


def _fits(node,w,h,kerf):
    dw=node['w']-w;dh=node['h']-h
    fit=lambda slack:abs(slack)<=EPS or slack>=kerf+EPS
    return w<=node['w']+EPS and h<=node['h']+EPS and fit(dw) and fit(dh)


def _place(node,p,w,h,rotated,kerf):
    piece={'x':node['x'],'y':node['y'],'w':w,'h':h,'kind':'piece','piece_id':p['id'],'rotated':rotated}
    left=piece
    if node['h']-h>EPS:
        left=_split({'x':node['x'],'y':node['y'],'w':w,'h':node['h']},'v',h,piece,
                    _leaf({'x':node['x'],'y':node['y']+h+kerf,'w':w,'h':node['h']-h-kerf}),kerf)
    if node['w']-w>EPS:
        return _split(node,'u',w,left,_leaf({'x':node['x']+w+kerf,'y':node['y'],'w':node['w']-w-kerf,'h':node['h']}),kerf)
    return left


def _free_nodes(node,parent=None,index=0):
    if node['kind']=='free':
        yield node,parent,index
    elif node['kind']=='cut':
        for i,child in enumerate(node['children']):
            yield from _free_nodes(child,node,i)


def _piece_order(pieces,strategy):
    def key(p):
        u,v=p['u_mm'],p['v_mm'];area=u*v;long=max(u,v);short=min(u,v);perimeter=2*(u+v)
        return {
            'AREA_DESC':(-area,-long,-short,p['id']),
            'LONG_SIDE_DESC':(-long,-area,-short,p['id']),
            'SHORT_SIDE_DESC':(-short,-area,-long,p['id']),
            'PERIMETER_DESC':(-perimeter,-area,p['id']),
            'U_DESC':(-u,-v,-area,p['id']),
            'V_DESC':(-v,-u,-area,p['id'])
        }[strategy]
    return sorted(pieces,key=key)


def _candidates_on_open_sheets(p,open_sheets,options,consume):
    out=[]
    for sheet in sorted(open_sheets,key=lambda s:s['sheet_id']):
        option=options[sheet['stock_id']];stock=option['stock'];kerf=stock['kerf_mm']
        for node,parent,index in _free_nodes(sheet['tree']):
            for rotated in _orientations(p,option):
                if not consume():return None
                w=p['v_mm'] if rotated else p['u_mm'];h=p['u_mm'] if rotated else p['v_mm']
                if _fits(node,w,h,kerf):
                    dw=max(0.0,node['w']-w);dh=max(0.0,node['h']-h)
                    score=(node['w']*node['h']-w*h,max(dw,dh),min(dw,dh),
                           sheet['sheet_id'],node['y'],node['x'],rotated)
                    out.append((score,sheet,node,parent,index,w,h,rotated))
    return out


def _new_sheet_candidates(p,option_ids,options,used,consume):
    out=[]
    for sid in sorted(option_ids):
        option=options[sid]
        if used.get(sid,0)>=option['available_sheets']:continue
        stock=option['stock'];root=option['root'];kerf=stock['kerf_mm']
        for rotated in _orientations(p,option):
            if not consume():return None
            w=p['v_mm'] if rotated else p['u_mm'];h=p['u_mm'] if rotated else p['v_mm']
            if _fits(root,w,h,kerf):
                waste=root['w']*root['h']-w*h
                score=(option['cost'],stock['u_mm']*stock['v_mm'],root['w']*root['h'],waste,sid,rotated)
                out.append((score,option,w,h,rotated))
    return out


def _build_strategy(pieces,groups,options,strategy,budget):
    sheets=[];used={sid:0 for sid in options};evaluations=0;exhausted=False;blocked=None
    def consume():
        nonlocal evaluations,exhausted
        if evaluations>=budget:
            exhausted=True;return False
        evaluations+=1;return True
    for p in _piece_order(pieces,strategy):
        key=(p['material_id'],p['thickness_mm']);option_ids=groups.get(key,[])
        if not option_ids:
            blocked={'piece_id':p['id'],'reason':'NO_COMPATIBLE_STOCK_OPTION'};return None,evaluations,blocked,False
        existing=[s for s in sheets if s['stock_id'] in option_ids]
        candidates=_candidates_on_open_sheets(p,existing,options,consume)
        if candidates is None:return None,evaluations,{'piece_id':p['id'],'reason':'SEARCH_BUDGET_EXHAUSTED'},True
        if candidates:
            _,sheet,node,parent,index,w,h,rotated=min(candidates,key=lambda row:row[0])
            replacement=_place(node,p,w,h,rotated,options[sheet['stock_id']]['stock']['kerf_mm'])
            if parent is None:sheet['tree']=replacement
            else:parent['children'][index]=replacement
            continue
        candidates=_new_sheet_candidates(p,option_ids,options,used,consume)
        if candidates is None:return None,evaluations,{'piece_id':p['id'],'reason':'SEARCH_BUDGET_EXHAUSTED'},True
        if not candidates:
            blocked={'piece_id':p['id'],'reason':'NO_FITTING_STOCK_WITH_REMAINING_INVENTORY'}
            return None,evaluations,blocked,False
        _,option,w,h,rotated=min(candidates,key=lambda row:row[0])
        sid=option['stock_id'];used[sid]+=1
        sheet={'sheet_id':len(sheets)+1,'stock_id':sid,'tree':_leaf(option['root'])}
        sheet['tree']=_place(sheet['tree'],p,w,h,rotated,option['stock']['kerf_mm'])
        sheets.append(sheet)
    return sheets,evaluations,None,exhausted


def _walk_tree(node,rect,stock,grain_axis,pieces,sheet_id,stock_id,found,cut_sequence,remnants,minimum,cut_counter):
    for key in ('x','y','w','h'):
        require(type(node.get(key)) in (int,float) and math.isfinite(node[key]) and
                abs(node[key]-rect[key])<=EPS*max(1,abs(rect[key])),'cut tree rectangle mismatch '+key)
    require(rect['w']>0 and rect['h']>0,'nonpositive cut rectangle')
    kind=node.get('kind')
    if kind=='free':
        if rect['w']+EPS>=minimum['u_mm'] and rect['h']+EPS>=minimum['v_mm']:
            remnant_index=len(remnants)+1
            remnants.append({'remnant_id':stock_id+'-S'+str(sheet_id)+'-R'+str(remnant_index),
                             'stock_id':stock_id,'sheet_id':sheet_id,'x_mm':rect['x'],'y_mm':rect['y'],
                             'u_mm':rect['w'],'v_mm':rect['h'],'material_id':stock['material_id'],
                             'thickness_mm':stock['thickness_mm'],'grain_axis':grain_axis,
                             'candidate_status':'REQUIRES_PHYSICAL_REMEASUREMENT'})
        return
    if kind=='piece':
        pid=node.get('piece_id');rotated=node.get('rotated');piece=pieces.get(pid)
        require(piece is not None and pid not in found and type(rotated) is bool,'unknown, duplicate or malformed nesting piece')
        require(type(node.get('w')) in (int,float) if 'w' in node else True,'invalid piece node')
        found[pid]=(sheet_id,stock_id,rotated,dict(rect))
        return
    require(kind=='cut' and node.get('axis') in ('u','v') and
            type(node.get('offset_mm')) in (int,float) and math.isfinite(node['offset_mm']) and
            abs(node.get('kerf_mm',-1)-stock['kerf_mm'])<=EPS,'invalid guillotine cut node')
    axis=node['axis'];offset=node['offset_mm'];kerf=stock['kerf_mm']
    if axis=='u':
        total=rect['w'];require(offset>0 and total-offset-kerf>0,'invalid u split')
        start=rect['x']+offset;end=start+kerf
        cut_counter[0]+=1
        cut_sequence.append({'sequence_no':cut_counter[0],'sheet_id':sheet_id,'stock_id':stock_id,'axis':'U',
                             'kerf_start_mm':start,'kerf_end_mm':end,'span_start_mm':rect['y'],
                             'span_end_mm':rect['y']+rect['h'],'parent_rectangle_mm':{'x_mm':rect['x'],'y_mm':rect['y'],'u_mm':rect['w'],'v_mm':rect['h']}})
        first=dict(rect,w=offset);second=dict(rect,x=end,w=rect['w']-offset-kerf)
    else:
        total=rect['h'];require(offset>0 and total-offset-kerf>0,'invalid v split')
        start=rect['y']+offset;end=start+kerf
        cut_counter[0]+=1
        cut_sequence.append({'sequence_no':cut_counter[0],'sheet_id':sheet_id,'stock_id':stock_id,'axis':'V',
                             'kerf_start_mm':start,'kerf_end_mm':end,'span_start_mm':rect['x'],
                             'span_end_mm':rect['x']+rect['w'],'parent_rectangle_mm':{'x_mm':rect['x'],'y_mm':rect['y'],'u_mm':rect['w'],'v_mm':rect['h']}})
        first=dict(rect,h=offset);second=dict(rect,y=end,h=rect['h']-offset-kerf)
    require(isinstance(node.get('children'),list) and len(node['children'])==2,'cut requires two children')
    _walk_tree(node['children'][0],first,stock,grain_axis,pieces,sheet_id,stock_id,found,cut_sequence,remnants,minimum,cut_counter)
    _walk_tree(node['children'][1],second,stock,grain_axis,pieces,sheet_id,stock_id,found,cut_sequence,remnants,minimum,cut_counter)


def verify_nesting(inputs):
    exact(inputs,('stock_options','pieces','sheets','currency_code'),'nesting verification inputs')
    options,groups=validate_stock_options(inputs['stock_options'])
    pieces,piece_groups=validate_nesting_pieces(inputs['pieces'])
    code=inputs['currency_code'];require(isinstance(code,str) and re.fullmatch(r'[A-Z]{3}',code),'ISO-style currency code required')
    sheets=inputs['sheets'];require(isinstance(sheets,list) and 1<=len(sheets)<=MAX_SHEETS*len(options),'invalid nesting sheet count')
    ids=set();by_stock={sid:[] for sid in options};found={};cut_sequence=[];remnants=[];cut_counter=[0]
    for sheet in sheets:
        exact(sheet,('sheet_id','stock_id','tree'),'nesting sheet')
        sid=sheet['sheet_id'];stock_id=sheet['stock_id']
        require(type(sid) is int and sid>=1 and sid not in ids and stock_id in options,'invalid or duplicate sheet/stock identity')
        ids.add(sid);by_stock[stock_id].append(sheet)
        option=options[stock_id]
        _walk_tree(sheet['tree'],option['root'],option['stock'],option['grain_axis'],pieces,sid,stock_id,found,cut_sequence,remnants,
                   option['minimum_remnant_mm'],cut_counter)
    require(set(found)==set(pieces),'missing nesting pieces')
    for pid,(sheet_id,stock_id,rotated,rect) in found.items():
        piece=pieces[pid];option=options[stock_id];stock=option['stock']
        expected_u=piece['v_mm'] if rotated else piece['u_mm']
        expected_v=piece['u_mm'] if rotated else piece['v_mm']
        require(abs(rect['w']-expected_u)<=EPS and abs(rect['h']-expected_v)<=EPS,'cut tree piece dimensions mismatch: '+pid)
        require(piece['material_id']==stock['material_id'] and piece['thickness_mm']==stock['thickness_mm'],
                'piece assigned to incompatible material/thickness stock')
        require(not rotated or piece['allow_rotate'],'piece rotation not allowed')
        require(_grain_allows(piece,option,rotated),'piece grain direction does not align with stock')
    placement_map={pid:{'piece_id':pid,'sheet_id':row[0],'stock_id':row[1],'rotated':row[2],
                        'x_mm':row[3]['x'],'y_mm':row[3]['y'],'u_mm':row[3]['w'],'v_mm':row[3]['h']}
                   for pid,row in found.items()}
    metrics=[];grouped={};total_raw=total_usable=total_part=total_kerf=total_free=total_trim=0.0
    total_cost=Decimal(0);new_sheets=remnant_sheets=0;usage={}
    for stock_id,option in sorted(options.items()):
        assigned=by_stock[stock_id]
        require(len(assigned)<=option['available_sheets'],'stock inventory exceeded')
        if not assigned:continue
        subset=[pieces[pid] for pid,(sheet_id,sid,rotated,rect) in found.items() if sid==stock_id]
        base_pieces=[{k:p[k] for k in ('id','u_mm','v_mm','thickness_mm','material_id','allow_rotate')} for p in subset]
        result=verify_guillotine({'stock':option['stock'],'pieces':base_pieces,
                                  'sheets':[{'sheet_id':s['sheet_id'],'tree':s['tree']} for s in assigned]})
        require(result.get('ok') is True,'independent guillotine verification failed: '+str(result.get('error')))
        root=option['root'];stock=option['stock'];raw_area=len(assigned)*stock['u_mm']*stock['v_mm']
        usable_area=len(assigned)*root['w']*root['h'];part_area=result['part_area_mm2'];kerf_area=result['kerf_area_mm2']
        free_area=result['free_area_mm2'];trim_area=result['trim_area_mm2'];candidate_area=sum(r['u_mm']*r['v_mm'] for r in remnants if r['stock_id']==stock_id)
        cost=option['cost']*len(assigned);total_cost+=cost
        group_key=(stock['material_id'],stock['thickness_mm'])
        group=grouped.setdefault(group_key,{'material_id':stock['material_id'],'thickness_mm':stock['thickness_mm'],'sheets':0,'raw_area_mm2':0.0,'usable_area_mm2':0.0,'part_area_mm2':0.0,'kerf_area_mm2':0.0,'free_area_mm2':0.0,'trim_area_mm2':0.0,'candidate_remnant_area_mm2':0.0,'cost':Decimal(0)})
        group['sheets']+=len(assigned);group['raw_area_mm2']+=raw_area;group['usable_area_mm2']+=usable_area
        group['part_area_mm2']+=part_area;group['kerf_area_mm2']+=kerf_area;group['free_area_mm2']+=free_area
        group['trim_area_mm2']+=trim_area;group['candidate_remnant_area_mm2']+=candidate_area;group['cost']+=cost
        total_raw+=raw_area;total_usable+=usable_area;total_part+=part_area;total_kerf+=kerf_area;total_free+=free_area;total_trim+=trim_area
        if option['kind']=='NEW_STOCK':new_sheets+=len(assigned)
        else:remnant_sheets+=len(assigned)
        usage[stock_id]={'kind':option['kind'],'sheets_used':len(assigned),'available_sheets':option['available_sheets'],
                         'cost_per_sheet':_wire_cost(option['cost']),'total_cost':_wire_cost(cost)}
        metrics.append({'stock_id':stock_id,'material_id':stock['material_id'],'thickness_mm':stock['thickness_mm'],
                        'kind':option['kind'],'sheets_used':len(assigned),'raw_area_mm2':raw_area,'usable_area_mm2':usable_area,
                        'part_area_mm2':part_area,'kerf_area_mm2':kerf_area,'free_area_mm2':free_area,
                        'trim_area_mm2':trim_area,'candidate_remnant_area_mm2':candidate_area,
                        'gross_utilization':part_area/raw_area,'usable_utilization':part_area/usable_area,
                        'offcut_recovery_rate':candidate_area/free_area if free_area else 0.0})
    require(total_raw>0 and total_usable>0,'no stock sheets used')
    group_reports=[]
    for _,group in sorted(grouped.items()):
        group_reports.append({**{k:v for k,v in group.items() if k!='cost'},'total_cost':_wire_cost(group['cost']),
                              'gross_utilization':group['part_area_mm2']/group['raw_area_mm2'],
                              'usable_utilization':group['part_area_mm2']/group['usable_area_mm2']})
    report={'ok':True,'pieces':len(pieces),'sheets':len(sheets),'new_stock_sheets':new_sheets,'remnant_sheets_used':remnant_sheets,
            'cut_count':len(cut_sequence),'currency_code':code,'total_material_cost':_wire_cost(total_cost),
            'raw_stock_area_mm2':total_raw,'usable_stock_area_mm2':total_usable,'part_area_mm2':total_part,
            'kerf_area_mm2':total_kerf,'free_area_mm2':total_free,'trim_area_mm2':total_trim,
            'candidate_remnant_area_mm2':sum(r['u_mm']*r['v_mm'] for r in remnants),
            'nonrecoverable_free_area_mm2':total_free-sum(r['u_mm']*r['v_mm'] for r in remnants),
            'gross_material_utilization':total_part/total_raw,'usable_area_utilization':total_part/total_usable,
            'offcut_recovery_rate':sum(r['u_mm']*r['v_mm'] for r in remnants)/total_free if total_free else 0.0,
            'stock_option_usage':usage,'by_stock_option':metrics,'by_material_group':group_reports,
            'piece_placements':placement_map,'scope':SCOPE}
    return {'ok':True,'report':report,'cut_sequence':cut_sequence,'candidate_remnants':remnants}


def _score(verified,strategy_index):
    r=verified['report']
    return (Decimal(r['total_material_cost']),r['new_stock_sheets'],r['sheets'],
            r['nonrecoverable_free_area_mm2']+r['kerf_area_mm2']+r['trim_area_mm2'],r['cut_count'],strategy_index)


def nesting_optimize(inputs):
    exact(inputs,('stock_options','pieces','currency_code','max_search_evaluations'),'nesting optimization inputs')
    options,groups=validate_stock_options(inputs['stock_options'])
    pieces,piece_groups=validate_nesting_pieces(inputs['pieces'])
    budget=inputs['max_search_evaluations']
    require(type(budget) is int and 1<=budget<=MAX_EVALUATIONS,'search evaluation budget outside 1..100000')
    code=inputs['currency_code'];require(isinstance(code,str) and re.fullmatch(r'[A-Z]{3}',code),'ISO-style currency code required')
    for key in piece_groups:
        require(key in groups,'no stock option for material/thickness group')
    evaluations=0;attempted=0;completed=0;best=None;best_score=None;last_block=None;exhausted=False
    for i,strategy in enumerate(STRATEGIES):
        if evaluations>=budget:exhausted=True;break
        attempted+=1
        sheets,count,blocked,stopped=_build_strategy(list(pieces.values()),groups,options,strategy,budget-evaluations)
        evaluations+=count;last_block=blocked
        if sheets is not None:
            verified=verify_nesting({'stock_options':inputs['stock_options'],'pieces':inputs['pieces'],
                                     'sheets':sheets,'currency_code':code})
            score=_score(verified,i)
            completed+=1
            if best is None or score<best_score:
                best={'sheets':sheets,'verified':verified,'strategy':strategy};best_score=score
        if stopped:
            exhausted=True;break
    stats={'strategies_attempted':attempted,'strategies_with_feasible_plan':completed,
           'search_evaluations':evaluations,'search_budget':budget,'search_budget_exhausted':exhausted,
           'optimality_proven':False,'objective':'MIN_COST_THEN_NEW_SHEETS_THEN_TOTAL_SHEETS_THEN_WASTE_THEN_CUTS'}
    if best is None:
        return {'schema_version':'i2p-nesting/1.0','status':'INCOMPLETE',
                'search_status':'SEARCH_BUDGET_EXHAUSTED_NO_PLAN' if exhausted else 'DECLARED_HEURISTICS_EXHAUSTED',
                'blocking':last_block,'optimization':stats,'authority':'ENGINEERING_DRAFT','production_release':'NONE',
                'note':'No feasible plan found within the declared bounded greedy strategy family; this is not proof of general infeasibility.'}
    return {'schema_version':'i2p-nesting/1.0','status':'PASS','search_status':'SEARCH_BUDGET_EXHAUSTED_WITH_FEASIBLE_PLAN' if exhausted else 'STRATEGY_SET_COMPLETE',
            'strategy':best['strategy'],'sheets':best['sheets'],'report':best['verified']['report'],
            'cut_sequence':best['verified']['cut_sequence'],'candidate_remnants':best['verified']['candidate_remnants'],
            'optimization':stats,'authority':'ENGINEERING_DRAFT','production_release':'NONE',
            'note':'Verified bounded heuristic plan; no global optimality or machine-execution claim.'}
