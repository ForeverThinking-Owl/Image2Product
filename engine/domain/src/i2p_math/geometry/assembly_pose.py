"""Exact finite candidate checks for static, ideal rigid boxes and seated dowels."""
from fractions import Fraction as F
from itertools import combinations
from math import isqrt
import re
from ..contracts import exact, require
from ..tolerance import mm

ALGORITHM = 'engineering.common_dowel_pose'
MAX_PARTS, MAX_JOINTS, MAX_CANDIDATES = 16, 64, 8
UNIT = tuple(tuple(F(i == j) for i in range(3)) for j in range(3))
ZERO = (F(0),)*3
SCALE = 10**12
JOINT_SIZES = ('pin_diameter_mm','pin_length_mm','from_embed_mm','from_bore_diameter_mm',
               'to_bore_diameter_mm','from_depth_mm','to_depth_mm')
JOINT_MINIMA = ('min_embed_mm','min_axial_clearance_mm','min_bottom_web_mm','min_edge_web_mm','min_between_holes_mm')


def val(x, lo=-100000, hi=200000):
    n=F(mm(x));require(lo<=n<=hi,'assembly scalar outside range');return n


def vec(x):
    require(isinstance(x,list) and len(x)==3,'three decimal coordinates required')
    return tuple(val(v,-200000,200000) for v in x)


def ident(x):
    require(isinstance(x,str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_:.\-]{0,119}',x),'invalid assembly identifier');return x


def add(a,b):return tuple(x+y for x,y in zip(a,b))
def sub(a,b):return tuple(x-y for x,y in zip(a,b))
def mul(a,k):return tuple(x*k for x in a)
def dot(a,b):return sum(x*y for x,y in zip(a,b))
def cross(a,b):return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def norm2(a):return dot(a,a)
def rotate(r,a):return tuple(dot(row,a) for row in r)


def rational(x):
    return str(x.numerator) if x.denominator==1 else str(x.numerator)+'/'+str(x.denominator)


def sqrt_upper(x):
    """Outward 1e-12 grid enclosure; no floating-point decision."""
    t=x*SCALE*SCALE;k=isqrt(t.numerator//t.denominator)
    return F(k+(k*k!=t),SCALE)


def rotation(q):
    require(isinstance(q,list) and len(q)==4 and all(isinstance(x,str) and re.fullmatch(r'-?[0-9]{1,7}',x) for x in q),'four bounded integer quaternion strings required')
    w,x,y,z=map(int,q);d=w*w+x*x+y*y+z*z
    require(d>0 and max(map(abs,(w,x,y,z)))<=1000000,'invalid quaternion')
    return tuple(tuple(F(a,d) for a in row) for row in ((w*w+x*x-y*y-z*z,2*(x*y-w*z),2*(x*z+w*y)),
        (2*(x*y+w*z),w*w-x*x+y*y-z*z,2*(y*z-w*x)),(2*(x*z-w*y),2*(y*z+w*x),w*w-x*x-y*y+z*z)))


def cardinal(x):
    v=vec(x);require(v in UNIT or mul(v,-1) in UNIT,'nominal bore must have a signed cardinal axis');return v


def band(x):
    require(isinstance(x,list) and len(x)==2,'closed interval required')
    a,b=(val(v,-200000,200000) for v in x);require(a<=b,'reversed assembly interval');return a,b


def inside(x,limits):return limits[0]<=x<=limits[1]
def check(ok):return 'PASS' if ok else 'FAIL'
def aggregate(states):return 'FAIL' if 'FAIL' in states else 'INDETERMINATE' if 'INDETERMINATE' in states else 'PASS'


def box(center,axes,half):
    # Precompute world axis bounds for broad phase.
    ext=tuple(sum(abs(a[i])*h for a,h in zip(axes,half)) for i in range(3))
    return center,axes,half,sub(center,ext),add(center,ext)


def separated(a,b):
    """SAT, exact rational, closed contact allowed (disjoint interiors)."""
    ac,au,ah,al,ar=a;bc,bu,bh,bl,br=b
    if any(x<=y or z<=w for x,y,z,w in zip(ar,bl,br,al)):return True
    t=sub(bc,ac)
    for v in (*au,*bu,*(cross(u,w) for u in au for w in bu)):
        if not any(v):continue
        if abs(dot(t,v))>=sum(h*abs(dot(u,v)) for u,h in zip(au,ah))+sum(h*abs(dot(u,v)) for u,h in zip(bu,bh)):
            return True
    return False


def parse(inputs, *, partial_joints=False):
    exact(inputs,('parts','joints','anchor_part_id','candidates'))
    parts={}
    require(isinstance(inputs['parts'],list) and 2<=len(inputs['parts'])<=MAX_PARTS,'assembly panel limit')
    for p in inputs['parts']:
        exact(p,('id','origin_mm','size_mm'));pid=ident(p['id']);o=vec(p['origin_mm']);s=vec(p['size_mm'])
        require(pid not in parts and all(0<x<=100000 for x in s),'invalid or duplicate panel')
        parts[pid]=(o,s)
    anchor=ident(inputs['anchor_part_id']);require(anchor in parts,'unknown anchor panel')
    joints={};bores={pid:[] for pid in parts}
    require(isinstance(inputs['joints'],list) and (0 if partial_joints else 1)<=len(inputs['joints'])<=MAX_JOINTS,'assembly connector limit')
    for j in inputs['joints']:
        exact(j,('id','part_ids','from_entry_mm','to_entry_mm','from_direction','to_direction',*JOINT_SIZES,*JOINT_MINIMA,
                 'gap_limits_mm','from_clearance_limits_mm','to_clearance_limits_mm','max_entry_offset_mm','max_axis_sine_squared'))
        jid=ident(j['id']);pids=j['part_ids'];require(jid not in joints and isinstance(pids,list) and len(pids)==2 and pids[0]!=pids[1] and all(p in parts for p in pids),'invalid joint identity')
        a,b=vec(j['from_entry_mm']),vec(j['to_entry_mm']);u,v=cardinal(j['from_direction']),cardinal(j['to_direction'])
        require(u==mul(v,-1),'nominal bore axes must be opposed')
        d={k:val(j[k],0,200000) for k in (*JOINT_SIZES,*JOINT_MINIMA)}
        require(all(x>0 for x in d.values()),'positive joint dimensions and declared minima required')
        for k in ('gap_limits_mm','from_clearance_limits_mm','to_clearance_limits_mm'):d[k]=band(j[k])
        require(d['gap_limits_mm'][0]>=0,'negative allowed gap')
        d.update(max_entry_offset_mm=val(j['max_entry_offset_mm'],0,100000),max_axis_sine_squared=val(j['max_axis_sine_squared'],0,1))
        require(d['max_axis_sine_squared']<1,'axis sine squared limit must be below one')
        for pid,p,axis,side in zip(pids,(a,b),(u,v),('from','to')):
            o,s=parts[pid];k=next(i for i,x in enumerate(axis) if x);r=d[side+'_bore_diameter_mm']/2;depth=d[side+'_depth_mm'];edge=d['min_edge_web_mm']
            require(p[k]==o[k]+(s[k] if axis[k]<0 else 0),'bore entry not on exact inward face')
            require(s[k]-depth>=d['min_bottom_web_mm'] and all(o[i]+r+edge<=p[i]<=o[i]+s[i]-r-edge for i in range(3) if i!=k),'scenario bore lacks edge or bottom web')
            end=add(p,mul(axis,depth));lo=tuple(min(x,y)-(r if i!=k else 0) for i,(x,y) in enumerate(zip(p,end)));hi=tuple(max(x,y)+(r if i!=k else 0) for i,(x,y) in enumerate(zip(p,end)))
            for oldlo,oldhi,web in bores[pid]:
                gap=max(web,d['min_between_holes_mm'])
                require(any(l-h>=gap or ol-oh>=gap for l,h,ol,oh in zip(lo,oldhi,oldlo,hi)),'scenario bore envelopes lack declared separation')
            bores[pid].append((lo,hi,d['min_between_holes_mm']))
        joints[jid]=(pids,a,b,u,v,d)
    connected={anchor}
    while True:
        expanded=connected|{p for pids,*_ in joints.values() if connected.intersection(pids) for p in pids}
        if expanded==connected:break
        connected=expanded
    if not partial_joints:
        require(connected==set(parts),'joint graph must connect every panel')
    candidates=inputs['candidates'];require(isinstance(candidates,list) and 1<=len(candidates)<=MAX_CANDIDATES,'candidate count limit')
    parsed={}
    for c in candidates:
        exact(c,('id','poses'));cid=ident(c['id']);require(cid not in parsed,'duplicate pose candidate')
        exact(c['poses'],parts,'one shared pose for each panel');poses={}
        for pid,row in c['poses'].items():
            exact(row,('quaternion_wxyz','translation_mm'));r=rotation(row['quaternion_wxyz']);t=vec(row['translation_mm']);poses[pid]=(r,t)
        require(poses[anchor]==(UNIT,ZERO),'anchor panel pose must be identity');parsed[cid]=poses
    return parts,joints,parsed


def joint_check(a,b,u,v,d):
    """Pin centered and fixed in the from bore, w points into the opposite bore."""
    e,L,r=d['from_embed_mm'],d['pin_length_mm'],d['pin_diameter_mm']/2
    ra,rb=d['from_bore_diameter_mm']/2,d['to_bore_diameter_mm']/2
    w=mul(u,-1);p=add(a,mul(u,e));tip=add(p,mul(w,L));k=dot(v,w)
    checks={'from_embedding':check(d['min_embed_mm']<=e<L),
            'from_bottom_clearance':check(d['from_depth_mm']-e>=d['min_axial_clearance_mm']),
            'from_radial':check(ra>=r),'from_clearance_range':check(inside(2*(ra-r),d['from_clearance_limits_mm'])),
            'to_clearance_range':check(inside(2*(rb-r),d['to_clearance_limits_mm'])),
            'opposed_axis':check(k>0),'angular_limit':check(k>0 and 1-k*k<=d['max_axis_sine_squared'])}
    result={'axis_cosine':rational(k),'axis_sine_squared':rational(1-k*k),
            'from_embed_mm':rational(e),'from_bottom_clearance_mm':rational(d['from_depth_mm']-e)}
    if k<=0:
        result.update(status='FAIL',checks=checks);return result,p,w,L,r
    z0=dot(v,sub(p,b));z1=z0+k*L;h2=r*r*(1-k*k)
    def cap_fits(margin):return margin>=0 and margin*margin>=h2
    # Axial projection of each circular end cap is exactly +/-r*sqrt(1-k^2).
    checks.update(to_base_outside=check(cap_fits(-z0)),to_embedding=check(cap_fits(z1-d['min_embed_mm'])),
                  to_bottom_clearance=check(cap_fits(d['to_depth_mm']-d['min_axial_clearance_mm']-z1)))
    enter=-z0/k;gap=enter-e
    checks['centerline_gap']=check(inside(gap,d['gap_limits_mm']))
    offset2=norm2(sub(add(p,mul(w,enter)),b))
    checks['entry_offset']=check(offset2<=d['max_entry_offset_mm']**2)
    def radial2(s):
        delta=sub(add(p,mul(w,s)),b);return norm2(sub(delta,mul(v,dot(v,delta))))
    # Every point in the bore half-space belongs to a disk whose center station lies in [lower,L].
    h=sqrt_upper(h2);lower=max(F(0),(-h-z0)/k);limit=rb-r
    radial='INDETERMINATE';upper2=None
    if lower<=L:
        upper2=max(radial2(lower),radial2(L))
        if limit>=0 and upper2<=limit*limit:radial='PASS'
    # Necessary point/cap witnesses, not the negation of the sufficient radial bound.
    cl=max(F(0),enter);ch=min(L,(d['to_depth_mm']-z0)/k)
    if cl<=ch and max(radial2(cl),radial2(ch))>rb*rb:radial='FAIL'
    if rb<r and cap_fits(z1) and cap_fits(d['to_depth_mm']-z1):radial='FAIL'
    checks['to_radial']=radial
    result.update(status=aggregate(list(checks.values())),checks=checks,centerline_gap_mm=rational(gap),
                  to_tip_center_depth_mm=rational(z1),cap_axial_half_extent_upper_mm=rational(h),
                  to_min_embed_lower_mm=rational(z1-h),to_min_bottom_clearance_lower_mm=rational(d['to_depth_mm']-z1-h),
                  entry_offset_squared_mm2=rational(offset2),
                  radial_center_bound_squared_mm2=None if upper2 is None else rational(upper2))
    return result,p,w,L,r


def candidate(parts,joints,poses):
    panels={};pins={};rows={}
    def transform(pid,x):
        o,_=parts[pid];r,t=poses[pid];return add(add(o,t),rotate(r,sub(x,o)))
    for pid,(o,s) in parts.items():
        axes=tuple(rotate(poses[pid][0],a) for a in UNIT);half=mul(s,F(1,2));panels[pid]=box(transform(pid,add(o,half)),axes,half)
    for jid,(pids,a,b,u,v,d) in joints.items():
        pa,pb=pids;ra,rb=poses[pa][0],poses[pb][0]
        res,p,w,L,r=joint_check(transform(pa,a),transform(pb,b),rotate(ra,u),rotate(rb,v),d)
        rows[jid]=res;axis=next(i for i,x in enumerate(u) if x)
        pins[jid]=(pids,box(add(p,mul(w,L/2)),panels[pa][1],tuple(L/2 if i==axis else r for i in range(3))))
    panel_conflicts=[[a,b] for a,b in combinations(sorted(panels),2) if not separated(panels[a],panels[b])]
    pin_panel_uncertain=[[j,p] for j,(owners,b) in sorted(pins.items()) for p,a in sorted(panels.items()) if p not in owners and not separated(a,b)]
    pin_pin_uncertain=[[a,b] for a,b in combinations(sorted(pins),2) if not separated(pins[a][1],pins[b][1])]
    states=[r['status'] for r in rows.values()]+[check(not panel_conflicts),'INDETERMINATE' if pin_panel_uncertain or pin_pin_uncertain else 'PASS']
    return {'status':aggregate(states),'joints':rows,'panel_box_overlaps':panel_conflicts,'unrelated_pin_panel_box_overlaps':pin_panel_uncertain,
            'pin_pin_box_overlaps':pin_pin_uncertain,'motion_status':'NOT_RUN'}


def solve(inputs):
    parts,joints,candidates=parse(inputs)
    results={cid:candidate(parts,joints,pose) for cid,pose in sorted(candidates.items())}
    witness=next((cid for cid,row in results.items() if row['status']=='PASS'),None)
    return {'status':'PASS' if witness is not None else 'INDETERMINATE','witness_candidate_id':witness,'candidates':results,
            'search_scope':'EXPLICIT_FINITE_SHARED_POSE_CANDIDATES_ONLY','no_witness_does_not_prove_continuous_infeasibility':True,
            'production_release':'NONE'}
