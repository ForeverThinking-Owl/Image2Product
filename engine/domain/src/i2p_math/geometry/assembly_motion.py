"""Exact continuous straight-translation checks with preinstalled ideal dowels."""
from fractions import Fraction as F
from itertools import combinations
from .assembly_pose import UNIT, ZERO, parse, candidate, ident, vec, val, add, sub, mul, dot, norm2, rational, aggregate
from ..contracts import exact, require

ALGORITHM = 'engineering.assembly_translation_motion'
MAX_STEPS, MAX_TOOLS = 32, 32
SCOPE = 'FIXED_ROTATION_SINGLE_PANEL_LINEAR_SEGMENTS_PREINSTALLED_DOWELS'
AXES = ('x','y','z')
INITIAL = 'INITIAL'


def swept_overlap(a, b, velocity):
    """Closure of positive-interior overlap times in [0,1], or None.

    Both boxes have fixed axes. Velocity is the relative translation of a.
    A strict positive-volume overlap exists iff the open constraints intersect
    the unit time interval in positive length. Boundary contact is allowed.
    """
    lo, hi = F(0), F(1)
    for al, ah, bl, bh, v in zip(*a, *b, velocity):
        if v == 0:
            if ah <= bl or bh <= al:return None
            continue
        x, y = (bl-ah)/v, (bh-al)/v
        lo, hi = max(lo,min(x,y)), min(hi,max(x,y))
        if lo >= hi:return None
    return lo,hi


def box_at(origin,size):return origin,add(origin,size)
def shifted(box,t):return tuple(add(p,t) for p in box)
def interval_wire(interval):return [rational(x) for x in interval]


def parse_inputs(inputs, *, partial_joints=False):
    exact(inputs,('parts','joints','anchor_part_id','initial_translations_mm','steps','tool_access'))
    require(isinstance(inputs['initial_translations_mm'],dict),'initial panel translations required')
    poses={p:{'quaternion_wxyz':['1','0','0','0'],'translation_mm':t} for p,t in inputs['initial_translations_mm'].items()}
    base={k:inputs[k] for k in ('parts','joints','anchor_part_id')}
    base['candidates']=[{'id':'initial','poses':poses}]
    parts,joints,parsed=parse(base, partial_joints=partial_joints)
    initial={p:t for p,(_,t) in parsed['initial'].items()}
    anchor=inputs['anchor_part_id'];steps=inputs['steps'];tools=inputs['tool_access']
    require(isinstance(steps,list) and 1<=len(steps)<=MAX_STEPS,'motion step limit')
    require(isinstance(tools,list) and len(tools)<=MAX_TOOLS,'tool access limit')
    parsed_steps=[];ids={INITIAL};current=dict(initial)
    for row in steps:
        exact(row,('id','part_id','end_translation_mm'))
        sid,pid=ident(row['id']),ident(row['part_id']);end=vec(row['end_translation_mm'])
        require(sid not in ids and pid in parts and pid!=anchor and end!=current[pid],'invalid, duplicate or zero motion step')
        ids.add(sid);parsed_steps.append((sid,pid,end));current[pid]=end
    parsed_tools=[];tool_ids=set()
    for row in tools:
        exact(row,('id','checkpoint','part_id','face_axis','face_side','target_mm','envelope_size_mm','approach_mm'))
        tid,pid=ident(row['id']),ident(row['part_id']);checkpoint=ident(row['checkpoint'])
        require(tid not in tool_ids and checkpoint in ids and pid in parts,'invalid tool identity or checkpoint')
        require(row['face_axis'] in AXES and row['face_side'] in ('min','max'),'invalid tool target face')
        i=AXES.index(row['face_axis']);sign=-1 if row['face_side']=='min' else 1
        target,size=vec(row['target_mm']),vec(row['envelope_size_mm']);approach=val(row['approach_mm'],0,200000)
        require(approach>0 and all(0<s<=100000 for s in size),'positive tool envelope and approach required')
        o,s=parts[pid];require(target[i]==o[i]+(s[i] if sign>0 else 0) and all(o[k]<=target[k]<=o[k]+s[k] for k in range(3) if k!=i),'tool target must lie on declared nominal panel face')
        tool_ids.add(tid);parsed_tools.append((tid,checkpoint,pid,i,sign,target,size,approach))
    return parts,joints,initial,parsed_steps,parsed_tools


def geometry(parts,joints):
    panels={pid:box_at(o,s) for pid,(o,s) in parts.items()};pins={};checks={}
    for jid,(pids,a,b,u,v,d) in joints.items():
        e,L,r=d['from_embed_mm'],d['pin_length_mm'],d['pin_diameter_mm']/2
        base=add(a,mul(u,e));tip=add(base,mul(v,L));axis=next(i for i,x in enumerate(v) if x)
        envelope=(tuple(min(x,y)-(r if i!=axis else 0) for i,(x,y) in enumerate(zip(base,tip))),
                  tuple(max(x,y)+(r if i!=axis else 0) for i,(x,y) in enumerate(zip(base,tip))))
        pins[jid]=(pids,base,tip,b,v,r,d,envelope)
        checks[jid]='PASS' if d['min_embed_mm']<=e<L and d['from_depth_mm']-e>=d['min_axial_clearance_mm'] and 2*r<=d['from_bore_diameter_mm'] else 'FAIL'
    return panels,pins,checks


def receiving_certificate(pin,relative,velocity,interval):
    """Sufficient ideal parallel cylinder-in-bore certificate over the whole interval."""
    _,base,tip,b,v,r,d,_=pin
    origins=[add(relative,mul(velocity,t)) for t in interval]
    bases=[add(sub(base,b),o) for o in origins]
    tip_depths=[dot(v,add(sub(tip,b),o)) for o in origins]
    radial2=max(norm2(sub(p,mul(v,dot(v,p)))) for p in bases)
    cap=max(dot(v,p) for p in bases);reach=max(tip_depths);margin=d['to_bore_diameter_mm']/2-r
    ok=cap<=0 and reach<=d['to_depth_mm']-d['min_axial_clearance_mm'] and margin>=0 and radial2<=margin*margin
    return {'status':'PASS' if ok else 'INDETERMINATE','base_depth_upper_mm':rational(cap),
            'tip_depth_upper_mm':rational(reach),'radial_center_bound_squared_mm2':rational(radial2),
            'radial_margin_mm':rational(margin)}


def segment(panels,pins,current,mover,delta):
    def velocity(pid):return delta if pid==mover else ZERO
    def window(a,pa,b,pb):
        return swept_overlap(shifted(a,current[pa]),shifted(b,current[pb]),sub(velocity(pa),velocity(pb)))
    # Initial state checks every pair; subsequent segments need only moving-vs-fixed pairs.
    def affected(a,b):return mover is None or (a==mover)!=(b==mover)
    conflicts=[];receiving=[];tested=0
    for pa,pb in combinations(sorted(panels),2):
        if not affected(pa,pb):continue
        tested+=1;iv=window(panels[pa],pa,panels[pb],pb)
        if iv is not None:conflicts.append({'kind':'PANEL_BOX_OVERLAP','ids':[pa,pb],'time_interval':interval_wire(iv),'status':'FAIL'})
    for jid,pin in sorted(pins.items()):
        (owner,receiver),*_=pin
        for pid,panel in sorted(panels.items()):
            if pid==owner or not affected(owner,pid):continue
            tested+=1;iv=window(pin[-1],owner,panel,pid)
            if iv is None:continue
            if pid==receiver:
                proof=receiving_certificate(pin,sub(current[owner],current[pid]),sub(velocity(owner),velocity(pid)),iv)
                receiving.append({'joint_id':jid,'time_interval':interval_wire(iv),**proof})
            else:conflicts.append({'kind':'FOREIGN_PIN_ENVELOPE_OVERLAP','ids':[jid,pid],'time_interval':interval_wire(iv),'status':'INDETERMINATE'})
    for ja,jb in combinations(sorted(pins),2):
        a,b=pins[ja],pins[jb];pa,pb=a[0][0],b[0][0]
        if not affected(pa,pb):continue
        tested+=1;iv=window(a[-1],pa,b[-1],pb)
        if iv is not None:conflicts.append({'kind':'PIN_ENVELOPE_OVERLAP','ids':[ja,jb],'time_interval':interval_wire(iv),'status':'INDETERMINATE'})
    return {'status':aggregate([x['status'] for x in conflicts+receiving]),'pair_checks':tested,'conflicts':conflicts,'receiving_bore_checks':receiving}


def tool_trajectory(tool,current):
    _,_,pid,i,sign,target,size,approach=tool
    target=add(target,current[pid]);outward=mul(UNIT[i],sign)
    # Front face of the bounding box contains the working point at its center.
    low=tuple(target[k]-(size[k] if sign<0 else 0) if k==i else target[k]-size[k]/2 for k in range(3))
    end=box_at(low,size);travel=mul(outward,approach);start=shifted(end,travel)
    return target,start,end,mul(travel,-1)


def tool_check(tool,panels,pins,current):
    tid,checkpoint,pid=tool[:3]
    target,start,_,velocity=tool_trajectory(tool,current)
    conflicts=[]
    for part,box in sorted(panels.items()):
        iv=swept_overlap(start,shifted(box,current[part]),velocity)
        if iv is not None:conflicts.append({'kind':'TOOL_PANEL_ENVELOPE_OVERLAP','id':part,'time_interval':interval_wire(iv)})
    for jid,pin in sorted(pins.items()):
        iv=swept_overlap(start,shifted(pin[-1],current[pin[0][0]]),velocity)
        if iv is not None:conflicts.append({'kind':'TOOL_PIN_ENVELOPE_OVERLAP','id':jid,'time_interval':interval_wire(iv)})
    return {'id':tid,'checkpoint':checkpoint,'part_id':pid,'status':'INDETERMINATE' if conflicts else 'PASS',
            'target_mm':[rational(x) for x in target],'conflicts':conflicts,
            'scope':'DECLARED_TOOL_BOX_NORMAL_APPROACH_AND_REVERSE_ONLY'}


def solve(inputs):
    parts,joints,current,steps,tools=parse_inputs(inputs)
    panels,pins,preinstalled=geometry(parts,joints)
    initial=segment(panels,pins,current,None,ZERO);rows=[];tool_rows=[]
    def access(checkpoint):
        tool_rows.extend(tool_check(tool,panels,pins,current) for tool in tools if tool[1]==checkpoint)
    access(INITIAL)
    for sid,pid,end in steps:
        start=current[pid];row=segment(panels,pins,current,pid,sub(end,start))
        rows.append({'id':sid,'part_id':pid,'start_translation_mm':[rational(x) for x in start],
                     'end_translation_mm':[rational(x) for x in end],**row})
        current[pid]=end;access(sid)
    final=candidate(parts,joints,{p:(UNIT,t) for p,t in current.items()})
    motion=aggregate([*preinstalled.values(),initial['status'],*[x['status'] for x in rows]])
    access_status=aggregate([x['status'] for x in tool_rows]) if tools else 'NOT_RUN'
    return {'status':aggregate([motion,final['status'],access_status if tools else 'INDETERMINATE']),
            'motion_status':motion,'tool_access_status':access_status,'final_static_status':final['status'],
            'preinstalled_pin_checks':preinstalled,'initial':initial,'steps':rows,'tool_checks':tool_rows,
            'final_static_verification':final,'final_translations_mm':{p:[rational(x) for x in t] for p,t in sorted(current.items())},
            'search_scope':SCOPE,'alternative_paths_not_evaluated':True,'production_release':'NONE'}
