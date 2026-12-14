"""Bounded order/path search using the existing continuous translation certificates."""
from itertools import permutations
import re
from .assembly_pose import UNIT, ZERO, MAX_PARTS, candidate, ident, vec, sub, aggregate
from .assembly_motion import (AXES, INITIAL, MAX_TOOLS, parse_inputs as parse_motion,
                              geometry, segment, tool_check, tool_trajectory, swept_overlap,
                              shifted, box_at, interval_wire)
from .assembly_translation import decimal_wire
from ..contracts import exact, require

ALGORITHM = 'engineering.assembly_sequence_search'
SCOPE = 'STAGED_SINGLE_PANEL_DIRECT_OR_MONOTONE_AXIS_PATHS_FIXED_ORIENTATION'
MAX_CHECKS, MAX_FIXTURES, MAX_DIAGNOSTICS = 128, 16, 64
FINAL = 'FINAL'
POLICIES = ('DIRECT_ONLY', 'DIRECT_AND_AXIS_ORDER')
TOOL_FIELDS = ('id','checkpoint','part_id','face_axis','face_side','target_mm','envelope_size_mm','approach_mm')


def wire(point):
    return [decimal_wire(x) for x in point]


def contained(box, workspace):
    return all(l<=a<=b<=h for a,b,l,h in zip(*box,*workspace))


def parse_inputs(inputs, *, partial_joints=False):
    exact(inputs, ('parts','joints','anchor_part_id','initial_translations_mm','final_translations_mm',
                   'route_policy','precedence','workspace_mm','fixtures','tool_access','max_search_checks'))
    policy=inputs['route_policy'];require(policy in POLICIES,'invalid sequence route policy')
    budget=inputs['max_search_checks']
    require(isinstance(budget,str) and re.fullmatch(r'[0-9]{1,3}',budget) and 1<=int(budget)<=MAX_CHECKS,'sequence search check budget must be 1..128')
    initial=inputs['initial_translations_mm'];final=inputs['final_translations_mm']
    require(isinstance(initial,dict) and isinstance(final,dict) and set(initial)==set(final) and 2<=len(initial)<=MAX_PARTS,'initial/final panel maps differ or exceed limits')
    start={p:vec(t) for p,t in initial.items()};goal={p:vec(t) for p,t in final.items()}
    movers=tuple(sorted(p for p in start if start[p]!=goal[p]))
    require(movers and inputs['anchor_part_id'] not in movers,'at least one non-anchor panel must move; anchor is fixed')
    # Use the original parser for all nominal geometry, staging and tool target validation.
    mapping={p:'place-'+str(i+1) for i,p in enumerate(movers)}
    checkpoints={INITIAL:INITIAL,FINAL:mapping[movers[-1]],**{'AFTER:'+p:mapping[p] for p in movers}}
    tools=inputs['tool_access'];require(isinstance(tools,list) and len(tools)<=MAX_TOOLS,'tool access limit')
    normalized=[]
    for row in tools:
        exact(row,TOOL_FIELDS);cp=row['checkpoint']
        require(isinstance(cp,str) and cp in checkpoints,'unknown sequence tool checkpoint')
        normalized.append({**row,'checkpoint':checkpoints[cp]})
    base={k:inputs[k] for k in ('parts','joints','anchor_part_id','initial_translations_mm')}
    base.update(steps=[{'id':mapping[p],'part_id':p,'end_translation_mm':final[p]} for p in movers],tool_access=normalized)
    parts,joints,start,_,parsed_tools=parse_motion(base, partial_joints=partial_joints)
    parsed_tools=[(tool[0],row['checkpoint'],*tool[2:]) for tool,row in zip(parsed_tools,tools)]
    # Precedence applies only to moving panels. Require a consistent partial order.
    precedence=inputs['precedence'];require(isinstance(precedence,list) and len(precedence)<=105,'precedence edge limit')
    predecessors={p:set() for p in movers}
    for row in precedence:
        exact(row,('before','after'));a,b=ident(row['before']),ident(row['after'])
        require(a in predecessors and b in predecessors and a!=b and a not in predecessors[b],'invalid or duplicate precedence edge')
        predecessors[b].add(a)
    placed=set()
    while True:
        next_placed=placed|{p for p in movers if predecessors[p]<=placed}
        if next_placed==placed:break
        placed=next_placed
    require(placed==set(movers),'cyclic assembly precedence')
    w=inputs['workspace_mm'];exact(w,('lower_mm','upper_mm'));workspace=(vec(w['lower_mm']),vec(w['upper_mm']))
    require(all(a<b for a,b in zip(*workspace)),'positive workspace extent required')
    fixtures={};rows=inputs['fixtures'];require(isinstance(rows,list) and len(rows)<=MAX_FIXTURES,'fixture envelope limit')
    for row in rows:
        exact(row,('id','origin_mm','size_mm'));fid=ident(row['id']);o,s=vec(row['origin_mm']),vec(row['size_mm'])
        require(fid not in fixtures and all(0<x<=100000 for x in s),'invalid or duplicate fixture envelope')
        fixtures[fid]=box_at(o,s);require(contained(fixtures[fid],workspace),'fixture envelope outside workspace')
    return parts,joints,start,goal,movers,predecessors,workspace,fixtures,parsed_tools,policy,int(budget)


def routes(start,goal,policy):
    """Finite route family; each coordinate moves monotonically between its endpoints."""
    seen={(goal,)};yield 'DIRECT',(goal,)
    if policy=='DIRECT_ONLY':return
    axes=[i for i,(a,b) in enumerate(zip(start,goal)) if a!=b]
    for order in permutations(axes):
        points=[];p=list(start)
        for i in order:
            p[i]=goal[i];points.append(tuple(p))
        path=tuple(points)
        if path not in seen:
            seen.add(path);yield 'AXIS_'+''.join(AXES[i].upper() for i in order),path


def environment_check(panels,pins,current,mover,delta,workspace,fixtures):
    """Continuous checks on fixed enclosing boxes; no actual fixture shape claim."""
    bodies=[('PANEL',p,p,b) for p,b in sorted(panels.items())]
    bodies.extend(('PIN',j,pin[0][0],pin[-1]) for j,pin in sorted(pins.items()))
    conflicts=[];tested=0
    for kind,bid,owner,box in bodies:
        if mover is not None and owner!=mover:continue
        start=shifted(box,current[owner]);end=shifted(start,delta)
        if not contained(start,workspace) or not contained(end,workspace):
            conflicts.append({'kind':kind+'_WORKSPACE_ENVELOPE_OUTSIDE','id':bid,'status':'INDETERMINATE'})
        for fid,fixture in sorted(fixtures.items()):
            tested+=1;iv=swept_overlap(start,fixture,delta)
            if iv is not None:
                conflicts.append({'kind':kind+'_FIXTURE_ENVELOPE_OVERLAP','id':bid,'fixture_id':fid,'time_interval':interval_wire(iv),'status':'INDETERMINATE'})
    return {'status':'INDETERMINATE' if conflicts else 'PASS','fixture_pair_checks':tested,'conflicts':conflicts}


def access_check(tool,panels,pins,current,workspace,fixtures):
    row=tool_check(tool,panels,pins,current);_,start,end,velocity=tool_trajectory(tool,current)
    if not contained(start,workspace) or not contained(end,workspace):
        row['conflicts'].append({'kind':'TOOL_WORKSPACE_ENVELOPE_OUTSIDE'})
    for fid,fixture in sorted(fixtures.items()):
        iv=swept_overlap(start,fixture,velocity)
        if iv is not None:row['conflicts'].append({'kind':'TOOL_FIXTURE_ENVELOPE_OVERLAP','id':fid,'time_interval':interval_wire(iv)})
    row['status']='INDETERMINATE' if row['conflicts'] else 'PASS'
    return row


COMPONENTS = "engineering.component_sequence_search"


def component_search(**request):
    """Allow mixed contact graphs while retaining every declared physical pin."""
    pairs = request.pop("attachment_pairs")
    parsed = parse_inputs(request, partial_joints=True)
    parts, joints, start, goal, movers = parsed[:5]
    require(len(movers) == len(parts) - 1, "Stage each non-anchor component")
    require(isinstance(pairs, list) and 1 <= len(pairs) <= 120, "Invalid attachment graph")
    links = {p: set() for p in parts}
    for pair in pairs:
        require(isinstance(pair, list) and len(pair) == 2 and all(ident(p) in parts for p in pair),
                "Unknown attachment part")
        a, b = pair
        require(a != b and b not in links[a], "Duplicate attachment or self link")
        links[a].add(b)
        links[b].add(a)
    for owners, *_ in joints.values():
        require(owners[1] in links[owners[0]], "Unlinked pin")
    result = search_staged(parsed, links)
    result["search_scope"] = "STAGED_COMPONENT_ENVELOPES_AND_DECLARED_DOWELS"
    result["unmodelled"] = ["non-dowel connectors", "rotation", "force", "deformation"]
    return result


def solve(inputs):
    return search_staged(parse_inputs(inputs))


def search_staged(parsed, links=None):
    parts,joints,start,goal,movers,pred,workspace,fixtures,tools,policy,budget=parsed
    panels,pins,preinstalled=geometry(parts,joints)
    initial=segment(panels,pins,start,None,ZERO)
    initial_env=environment_check(panels,pins,start,None,ZERO,workspace,fixtures)
    final=candidate(parts,joints,{p:(UNIT,t) for p,t in goal.items()})
    final_env=environment_check(panels,pins,goal,None,ZERO,workspace,fixtures)
    by_checkpoint={cp:[t for t in tools if t[1]==cp] for cp in (INITIAL,FINAL,*('AFTER:'+p for p in movers))}
    def access(cp,current):return [access_check(t,panels,pins,current,workspace,fixtures) for t in by_checkpoint[cp]]
    initial_tools=access(INITIAL,start);final_tools=access(FINAL,goal)
    result={'status':'INDETERMINATE','search_status':'ENDPOINT_NOT_CERTIFIED','motion_status':'INDETERMINATE',
            'tool_access_status':'INDETERMINATE' if tools else 'NOT_RUN','workspace_fixture_status':'INDETERMINATE',
            'search_scope':SCOPE,'route_policy':policy,'preinstalled_pin_checks':preinstalled,'initial':initial,
            'initial_environment':initial_env,'final_environment':final_env,'final_static_verification':final,
            'final_static_status':final['status'],'initial_tool_checks':initial_tools,'final_tool_checks':final_tools,
            'witness':None,'no_witness_does_not_prove_general_infeasibility':True,'production_release':'NONE'}
    endpoint=aggregate([*preinstalled.values(),initial['status'],initial_env['status'],final['status'],final_env['status'],
                        *[t['status'] for t in initial_tools+final_tools]])
    stats={'max_search_checks':budget,'segment_checks':0,'checkpoint_tool_checks':0,'expanded_states':0,
           'memoized_dead_states':0,'attempted_routes':0,'rejected_routes':0,'blocked_tool_transitions':0}
    diagnostics=[];result.update(endpoint_status=endpoint,statistics=stats,diagnostics=diagnostics)
    if endpoint!='PASS':return result
    all_movers=frozenset(movers);dead=set();exhausted=False
    def consume(key):
        nonlocal exhausted
        if stats['segment_checks']+stats['checkpoint_tool_checks']>=budget:
            exhausted=True;return False
        stats[key]+=1;return True
    def record(row):
        if len(diagnostics)<MAX_DIAGNOSTICS:diagnostics.append(row)
    def search(placed):
        if placed==all_movers:return []
        if placed in dead:return None
        stats['expanded_states']+=1
        current={p:goal[p] if p in placed else start[p] for p in parts}
        for pid in movers:
            if pid in placed or not pred[pid]<=placed:continue
            if links is not None and not links[pid].difference(all_movers - placed):
                record(dict(placed=sorted(placed), part_id=pid, status='INDETERMINATE',
                            first_conflict=dict(kind='NO_PLACED_NEIGHBOUR')))
                continue
            for route,waypoints in routes(start[pid],goal[pid],policy):
                stats['attempted_routes']+=1;state=dict(current);steps=[];block=None
                for end in waypoints:
                    if not consume('segment_checks'):return None
                    delta=sub(end,state[pid]);motion=segment(panels,pins,state,pid,delta)
                    env=environment_check(panels,pins,state,pid,delta,workspace,fixtures)
                    if motion['status']!='PASS' or env['status']!='PASS':
                        block={'placed':sorted(placed),'part_id':pid,'route':route,'segment':len(steps)+1,
                               'status':aggregate([motion['status'],env['status']]),
                               'first_conflict':next(iter(motion['conflicts']+[r for r in motion['receiving_bore_checks'] if r['status']!='PASS']+env['conflicts']),None)}
                        break
                    steps.append({'part_id':pid,'start_translation_mm':wire(state[pid]),'end_translation_mm':wire(end),
                                  'motion':motion,'environment':env});state[pid]=end
                if block is not None:
                    stats['rejected_routes']+=1;record(block);continue
                # At the same completed-panel state, tool clearance and all later routes
                # are independent of the selected incoming route; tools leave no state change.
                tool_rows=[]
                for tool in by_checkpoint['AFTER:'+pid]:
                    if not consume('checkpoint_tool_checks'):return None
                    tool_rows.append(access_check(tool,panels,pins,state,workspace,fixtures))
                if any(t['status']!='PASS' for t in tool_rows):
                    stats['blocked_tool_transitions']+=1
                    record({'placed':sorted(placed),'part_id':pid,'route':route,'status':'INDETERMINATE',
                            'first_conflict':next(t for t in tool_rows if t['status']!='PASS')});break
                rest=search(placed|{pid})
                if rest is not None:return [{'part_id':pid,'route':route,'steps':steps,'tool_checks':tool_rows}]+rest
                # Other paths for this panel end at the identical state, with identical obligations.
                if exhausted:return None
                break
            if exhausted:return None
        dead.add(placed);stats['memoized_dead_states']=len(dead);return None
    witness=search(frozenset())
    if witness is None:
        result['search_status']='SEARCH_BUDGET_EXHAUSTED' if exhausted else 'DECLARED_ROUTE_FAMILY_EXHAUSTED'
        return result
    for i,step in enumerate((s for group in witness for s in group['steps']),1):step['id']='step-'+str(i).zfill(2)
    result.update(search_status='WITNESS_FOUND',motion_status='PASS',workspace_fixture_status='PASS',
                  tool_access_status='PASS' if tools else 'NOT_RUN',status='PASS' if tools else 'INDETERMINATE',
                  witness={'order':[g['part_id'] for g in witness],'placements':witness})
    return result
