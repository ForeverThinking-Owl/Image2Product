"""Exact bounded translation-only coaxial pose synthesis, followed by static verification."""
from fractions import Fraction as F
from itertools import product
from .assembly_pose import (UNIT, ZERO, MAX_PARTS, candidate, inside, parse, rational, band)
from ..contracts import exact, require

ALGORITHM = 'engineering.coaxial_translation_search'
AXES = ('x', 'y', 'z')
SCOPE = 'FIXED_ROTATION_EXACT_COAXIAL_BOUNDED_TRANSLATION'


def identity(parts):
    return {p['id']: {'quaternion_wxyz': ['1','0','0','0'], 'translation_mm': ['0','0','0']}
            for p in parts}


def difference_bounds(inputs):
    """Use the existing static geometry parser; derive exact interval graph edges."""
    exact(inputs, ('parts','joints','anchor_part_id','translation_bounds_mm'))
    require(isinstance(inputs['parts'], list) and 2<=len(inputs['parts'])<=MAX_PARTS, 'assembly panel limit')
    base = {k: inputs[k] for k in ('parts','joints','anchor_part_id')}
    base['candidates'] = [{'id':'identity', 'poses':identity(inputs['parts'])}]
    parts, joints, _ = parse(base)
    anchor = inputs['anchor_part_id']
    bounds = inputs['translation_bounds_mm']
    exact(bounds, parts, 'one translation domain per panel')
    edges = {axis: [] for axis in AXES}
    def interval(axis, a, b, lo, hi, label):
        # lo <= t_b - t_a <= hi; each directed edge imposes t_v <= t_u + weight.
        edges[axis].extend([(a,b,hi,label+':upper'), (b,a,-lo,label+':lower')])
    for pid in sorted(parts):
        exact(bounds[pid], AXES, 'three translation intervals')
        for axis in AXES:
            lo, hi = band(bounds[pid][axis])
            require(pid != anchor or lo == hi == 0, 'anchor translation bounds must be zero')
            interval(axis,anchor,pid,lo,hi,'domain/'+pid+'/'+axis)
    contradictions = []
    for jid,(pids,a,b,u,v,d) in sorted(joints.items()):
        pa,pb = pids
        e,L,r = d['from_embed_mm'],d['pin_length_mm'],d['pin_diameter_mm']/2
        ra,rb = d['from_bore_diameter_mm']/2,d['to_bore_diameter_mm']/2
        minimum = d['min_embed_mm']; clearance = d['min_axial_clearance_mm']
        independent = {'from_embedding':minimum<=e<L, 'from_bottom_clearance':d['from_depth_mm']-e>=clearance,
                       'from_radial':ra>=r, 'to_radial':rb>=r,
                       'from_clearance_range':inside(2*(ra-r),d['from_clearance_limits_mm']),
                       'to_clearance_range':inside(2*(rb-r),d['to_clearance_limits_mm'])}
        for key,ok in independent.items():
            if not ok: contradictions.append({'joint_id':jid,'criterion':key})
        lo=max(d['gap_limits_mm'][0], L-e-d['to_depth_mm']+clearance)
        hi=min(d['gap_limits_mm'][1], L-e-minimum)
        if lo>hi:
            contradictions.append({'joint_id':jid,'criterion':'empty_axial_gap_interval',
                                   'required_lower_mm':rational(lo),'allowed_upper_mm':rational(hi)})
            continue
        for i,axis in enumerate(AXES):
            delta=b[i]-a[i]
            if v[i]==0: l=h=-delta
            elif v[i]>0: l,h=lo-delta,hi-delta
            else: l,h=-hi-delta,-lo-delta
            interval(axis,pa,pb,l,h,'joint/'+jid+'/'+axis)
    return parts,joints,anchor,edges,contradictions


def shortest(nodes, edges, anchor):
    """Bellman-Ford, with a checked negative-cycle certificate when infeasible."""
    dist={p:None for p in nodes};dist[anchor]=F(0);pred={}
    for _ in range(len(nodes)):
        changed=None
        for a,b,w,label in edges:
            if dist[a] is not None and (dist[b] is None or dist[a]+w<dist[b]):
                dist[b]=dist[a]+w;pred[b]=(a,b,w,label);changed=b
        if changed is None:
            require(all(v is not None for v in dist.values()) and dist[anchor]==0,'invalid bounded constraint graph')
            return dist,None
    p=changed
    for _ in nodes:p=pred[p][0]
    start=p;cycle=[]
    for _ in nodes:
        edge=pred[p];cycle.append(edge);p=edge[0]
        if p==start:break
    require(p==start,'negative-cycle reconstruction failed')
    cycle.reverse()
    total=sum((edge[2] for edge in cycle),F(0))
    require(total<0 and all(cycle[i][1]==cycle[(i+1)%len(cycle)][0] for i in range(len(cycle))),
            'invalid negative-cycle certificate')
    return None,{'edges':[{'from':a,'to':b,'upper_mm':rational(w),'constraint':label} for a,b,w,label in cycle],
                 'sum_upper_mm':rational(total)}


def satisfies(edges,values):
    return all(values[b]-values[a]<=w for a,b,w,_ in edges)


def decimal_wire(value):
    # Addition and subtraction of admitted decimals preserve the 24-place grid.
    ticks=value*10**24
    require(ticks.denominator==1, 'translation exceeds decimal grid')
    n=ticks.numerator;whole,frac=divmod(abs(n),10**24)
    return ('-' if n<0 else '')+str(whole)+('.'+str(frac).zfill(24).rstrip('0') if frac else '')


def solve(inputs):
    parts,joints,anchor,edges,contradictions=difference_bounds(inputs)
    nodes=sorted(parts);lower={};upper={};cycles={}
    for axis in AXES:
        d,cycle=shortest(nodes,edges[axis],anchor)
        if cycle is not None:
            cycles[axis]=cycle;continue
        reverse=[(b,a,w,label) for a,b,w,label in edges[axis]]
        rev,cycle=shortest(nodes,reverse,anchor)
        require(cycle is None,'reverse constraint graph inconsistency')
        upper[axis]=d;lower[axis]={p:-rev[p] for p in nodes}
        require(satisfies(edges[axis],d) and satisfies(edges[axis],lower[axis]),'invalid feasible potential')
    result={'status':'INDETERMINATE','linear_constraint_status':'FAIL' if contradictions or cycles else 'PASS',
            'search_scope':SCOPE,'dimension_contradictions':contradictions,'negative_cycles':cycles,
            'witness_candidate_id':None,'candidates':{},'production_release':'NONE',
            'no_witness_does_not_prove_general_assembly_infeasibility':True}
    if contradictions or cycles:return result
    result['linear_translation_bounds_mm']={p:{a:[decimal_wire(lower[a][p]),decimal_wire(upper[a][p])]
                                                for a in AXES} for p in nodes}
    # Extremal graph potentials are feasible simultaneously; collisions are nonlinear and not in the graph.
    choices=[]
    zero={p:F(0) for p in nodes}
    if all(satisfies(edges[a],zero) for a in AXES):choices.append(('nominal',[zero]*3))
    for bits in product((0,1),repeat=3):
        choices.append(('extreme-'+''.join(map(str,bits)),[upper[a] if b else lower[a] for a,b in zip(AXES,bits)]))
    seen=set()
    for cid,coordinates in choices:
        translations={p:tuple(c[p] for c in coordinates) for p in nodes}
        key=tuple(translations.values())
        if key in seen:continue
        seen.add(key)
        require(translations[anchor]==ZERO,'anchor translation changed')
        poses={p:(UNIT,t) for p,t in translations.items()}
        row=candidate(parts,joints,poses)
        result['candidates'][cid]={'translation_mm':{p:[decimal_wire(x) for x in t] for p,t in translations.items()},
                                   'static_verification':row}
        if row['status']=='PASS' and result['witness_candidate_id'] is None:
            result['witness_candidate_id']=cid;result['status']='PASS'
    return result
