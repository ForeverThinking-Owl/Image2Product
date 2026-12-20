"""Exact conditional beam, rigid-body load-path and floor-support screening."""
from fractions import Fraction as F
from math import gcd
import re
from .contracts import exact, require
from .tolerance import mm
from .assembly_pose import ident, vec, cardinal, add, sub, mul, dot, cross, norm2, rational, ZERO

BEAM = 'engineering.rectangular_beam_service_check'
ALGORITHM = 'engineering.cabinet_load_path_check'
MAX_PARTS, MAX_JOINTS, MAX_SUPPORTS, MAX_CASES, MAX_LOADS = 55, 512, 64, 8, 128
MAX_UNKNOWNS, MAX_SOLVE_BITS = 64, 2048
BEAM_FIELDS = ('elastic_modulus_MPa','shear_modulus_MPa','shear_correction_factor','allowable_bending_MPa','allowable_shear_MPa',
               'max_deflection_mm','min_span_to_thickness','max_deflection_to_span')
CAPACITY_FIELDS = ('tension_allowable_N','compression_allowable_N','shear_allowable_N')
SCOPE = 'IDEAL_NOMINAL_RIGID_BODY_EQUILIBRIUM_AND_DECLARED_CAPACITY_SCREEN'


def sizing_ratios(deflection_mm, limit_mm):
    """Dimensionless single-axis trial bounds for a previously screened shelf."""
    from .contracts import finite
    observed = finite(deflection_mm,"deflection_mm",1e-100,1e100)
    limit = finite(limit_mm,"limit_mm",1e-100,1e100)
    ratio = observed / limit
    return dict(thickness_factor=ratio**(1/3), depth_factor=ratio, span_factor=(limit/observed)**(1/3))


def scalar(value, low=0, high=10**9, positive=False):
    n=F(mm(value))
    require(low<=n<=high and (not positive or n>0),'structural scalar outside domain')
    return n


def force_scalar(value):
    # Exact force solutions may be rational rather than terminating decimals.
    if isinstance(value,str) and re.fullmatch(r'-?[0-9]{1,96}/[1-9][0-9]{0,95}',value):
        a,b=value.split('/');n=F(int(a),int(b))
        require(abs(n)<=10**9,'force outside domain');return n
    return scalar(value,-10**9,10**9)


def force_vec(value):
    require(isinstance(value,list) and len(value)==3,'three force components required')
    return tuple(force_scalar(x) for x in value)


def wire(v):return [rational(x) for x in v]
def passed(ok):return 'PASS' if ok else 'FAIL'
def aggregate(values):
    return 'FAIL' if 'FAIL' in values else 'INCOMPLETE' if 'INCOMPLETE' in values or not values else 'PASS'


def beam_values(props):
    exact(props,BEAM_FIELDS,'beam properties')
    q={k:scalar(props[k],positive=True) for k in BEAM_FIELDS}
    require(q['min_span_to_thickness']>=10 and q['max_deflection_to_span']<=F(1,50) and q['shear_correction_factor']<=1,'invalid beam model bounds')
    return q


def beam_calculation(L,b,h,W,p):
    I=b*h**3/12;Z=b*h**2/6;V=W/2;M=W*L/8
    bending=M/Z;shear=3*V/(2*b*h)
    delta_b=5*W*L**3/(384*p['elastic_modulus_MPa']*I)
    delta_s=W*L/(8*p['shear_correction_factor']*p['shear_modulus_MPa']*b*h);delta=delta_b+delta_s
    model_ok=L/h>=p['min_span_to_thickness'] and delta/L<=p['max_deflection_to_span']
    checks={'bending':passed(bending<=p['allowable_bending_MPa']),
            'shear':passed(shear<=p['allowable_shear_MPa']),
            'deflection':passed(delta<=p['max_deflection_mm'])}
    return {'status':aggregate(list(checks.values())) if model_ok else 'INCOMPLETE',
            'model_applicability_status':'PASS' if model_ok else 'INCOMPLETE','checks':checks,
            'total_vertical_load_N':rational(W),'reaction_each_N':rational(V),
            'second_moment_mm4':rational(I),'section_modulus_mm3':rational(Z),
            'max_moment_N_mm':rational(M),'max_shear_N':rational(V),'gross_bending_MPa':rational(bending),
            'gross_shear_MPa':rational(shear),'elastic_bending_deflection_mm':rational(delta_b),'elastic_shear_deflection_mm':rational(delta_s),
            'elastic_total_deflection_mm':rational(delta),
            'span_to_thickness':rational(L/h),'deflection_to_span':rational(delta/L),
            'scope':'SIMPLY_SUPPORTED_FULL_SPAN_UDL_GROSS_SECTION_BENDING_AND_SHEAR_DEFLECTION'}


def beam(inputs):
    exact(inputs,('span_mm','width_mm','thickness_mm','total_load_N',*BEAM_FIELDS))
    L,b,h=(scalar(inputs[k],positive=True,high=100000) for k in ('span_mm','width_mm','thickness_mm'))
    W=scalar(inputs['total_load_N']);p=beam_values({k:inputs[k] for k in BEAM_FIELDS})
    return beam_calculation(L,b,h,W,p)


def within(p,o,s,guard=F(0)):
    return all(a-guard<=v<=a+b+guard for v,a,b in zip(p,o,s))


def hull(points):
    """Exact planar convex hull, without collinear edge interior points."""
    pts=sorted(set(points))
    def turn(a,b,c):return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    def half(seq):
        out=[]
        for p in seq:
            while len(out)>=2 and turn(out[-2],out[-1],p)<=0:out.pop()
            out.append(p)
        return out
    result=half(pts)[:-1]+half(reversed(pts))[:-1]
    require(len(result)>=3,'floor support polygon must have nonzero area')
    return result


def edge_margins(poly,center,margin):
    rows=[]
    for i,a in enumerate(poly):
        b=poly[(i+1)%len(poly)];dx,dy=b[0]-a[0],b[1]-a[1]
        signed=dx*(center[1]-a[1])-dy*(center[0]-a[0]);length2=dx*dx+dy*dy
        rows.append({'edge':[wire(a),wire(b)],'inside':signed>=0,'signed_cross_mm2':rational(signed),
                     'distance_squared_mm2':rational(signed*signed/length2),
                     'status':passed(signed>0 and signed*signed>=margin*margin*length2)})
    return rows


def parse_inputs(inputs):
    exact(inputs,('parts','joints','supports','gravity_m_s2','min_tipping_margin_mm','load_cases'))
    g=scalar(inputs['gravity_m_s2'],positive=True,high=100)
    margin=scalar(inputs['min_tipping_margin_mm'],positive=True,high=100000)
    parts={};rows=inputs['parts']
    require(isinstance(rows,list) and 2<=len(rows)<=MAX_PARTS,'structural part limit')
    for row in rows:
        exact(row,('id','origin_mm','size_mm','density_kg_m3','mass_kg','center_of_mass_mm','beam_required','beam_mass_uniform','beam_properties'))
        pid=ident(row['id']);o,s=vec(row['origin_mm']),vec(row['size_mm']);c=vec(row['center_of_mass_mm'])
        require(pid not in parts and all(0<x<=100000 for x in s) and within(c,o,s),'invalid structural part geometry or mass center')
        require(type(row['beam_required']) is bool and type(row['beam_mass_uniform']) is bool and
                (row['beam_required'] or not row['beam_mass_uniform']),'explicit beam and mass-distribution applicability required')
        density=scalar(row['density_kg_m3'],positive=True,high=100000);mass=scalar(row['mass_kg'],positive=True,high=1000000)
        bp=None if row['beam_properties'] is None else beam_values(row['beam_properties'])
        require(row['beam_required'] or bp is None,'unexpected beam properties')
        parts[pid]=(o,s,c,mass,density,row['beam_required'],bp,row['beam_mass_uniform'])
    floor=min(p[0][2] for p in parts.values())
    joints={};rows=inputs['joints'];guard=F(1,10**7)
    require(isinstance(rows,list) and 1<=len(rows)<=MAX_JOINTS,'structural connector limit')
    for row in rows:
        exact(row,('id','part_ids','center_mm','from_to_direction','capacity'))
        jid=ident(row['id']);pids=row['part_ids'];c=vec(row['center_mm']);axis=cardinal(row['from_to_direction'])
        require(jid not in joints and isinstance(pids,list) and len(pids)==2 and pids[0]!=pids[1] and all(p in parts for p in pids),'invalid structural joint identity')
        k=next(i for i,x in enumerate(axis) if x)
        for pid,sign in zip(pids,(axis[k],-axis[k])):
            o,s,*_=parts[pid]
            require(within(c,o,s,guard) and abs(c[k]-(o[k]+(s[k] if sign>0 else 0)))<=guard,'joint center not on opposed panel faces')
        cap=row['capacity']
        if cap is not None:
            exact(cap,CAPACITY_FIELDS,'joint allowable capacities');cap={k:scalar(cap[k],positive=True) for k in CAPACITY_FIELDS}
        joints[jid]=(pids,c,axis,cap)
    connected={next(iter(parts))}
    while True:
        more=connected|{p for pids,*_ in joints.values() if connected.intersection(pids) for p in pids}
        if more==connected:break
        connected=more
    require(connected==set(parts),'structural joint graph must connect all parts')
    supports={};locations=set();rows=inputs['supports']
    require(isinstance(rows,list) and 3<=len(rows)<=MAX_SUPPORTS,'floor support count limit')
    for row in rows:
        exact(row,('id','part_id','point_mm','friction_coefficient','normal_allowable_N'))
        sid,pid=ident(row['id']),ident(row['part_id']);point=vec(row['point_mm'])
        require(sid not in supports and pid in parts and point not in locations,'duplicate or unknown floor support')
        o,s,*_=parts[pid]
        require(o[2]==point[2]==floor and within(point,o,s),'support must lie on a lowest panel face')
        mu=scalar(row['friction_coefficient'],high=10);cap=scalar(row['normal_allowable_N'],positive=True)
        supports[sid]=(pid,point,mu,cap);locations.add(point)
    polygon=hull([p[:2] for p in locations])
    cases={};rows=inputs['load_cases'];require(isinstance(rows,list) and 1<=len(rows)<=MAX_CASES,'load case limit')
    for row in rows:
        fields=('id','uniform_vertical_load_N','point_loads','joint_forces_on_from_N','support_reactions_N')
        exact(row,(*fields,'solve_vertical_reactions') if 'solve_vertical_reactions' in row else fields)
        cid=ident(row['id']);require(cid not in cases,'duplicate load case')
        exact(row['uniform_vertical_load_N'],parts,'one distributed load declaration per panel')
        udl={p:scalar(x) for p,x in row['uniform_vertical_load_N'].items()}
        require(all(not x or parts[p][5] for p,x in udl.items()),'distributed beam loads only on declared beam panels')
        loads=[];seen=set();ls=row['point_loads'];require(isinstance(ls,list) and len(ls)<=MAX_LOADS,'point load limit')
        for l in ls:
            exact(l,('id','part_id','point_mm','force_N'));lid,pid=ident(l['id']),ident(l['part_id']);c=vec(l['point_mm']);f=force_vec(l['force_N'])
            require(lid not in seen and pid in parts and within(c,*parts[pid][:2]),'invalid point load identity or location');seen.add(lid);loads.append((pid,c,f))
        exact(row['joint_forces_on_from_N'],joints,'one force per joint')
        exact(row['support_reactions_N'],supports,'one reaction per support')
        jf={j:force_vec(f) for j,f in row['joint_forces_on_from_N'].items()}
        sr={s:force_vec(f) for s,f in row['support_reactions_N'].items()}
        # Bound rational arithmetic growth across the entire case, including decimal self-weight.
        denominator=10**48
        for f in [q for _,_,q in loads]+list(jf.values())+list(sr.values()):
            for x in f:
                denominator=denominator//gcd(denominator,x.denominator)*x.denominator
                require(denominator<=10**160,'combined force denominator exceeds limit')
        unknowns=None
        if 'solve_vertical_reactions' in row:
            unknowns=row['solve_vertical_reactions'];exact(unknowns,('joint_ids','support_ids'),'unknown vertical reactions')
            for key,values in (('joint_ids',jf),('support_ids',sr)):
                ids=unknowns[key]
                require(isinstance(ids,list) and len(ids)<=MAX_UNKNOWNS and all(isinstance(i,str) and i in values for i in ids) and
                        len(set(ids))==len(ids) and all(values[i]==ZERO for i in ids),'invalid unknown reaction identities or nonzero placeholders')
            require(1<=len(unknowns['joint_ids'])+len(unknowns['support_ids'])<=MAX_UNKNOWNS,'vertical unknown count limit')
            require(all(q[:2]==ZERO[:2] for _,_,q in loads) and all(q[:2]==ZERO[:2] for q in [*jf.values(),*sr.values()]),'vertical reaction solve requires vertical-only forces')
        cases[cid]=(udl,loads,jf,sr,unknowns)
    return parts,joints,supports,g,margin,floor,polygon,cases


def joint_capacity(force,axis,cap):
    axial=dot(force,axis);shear2=norm2(sub(force,mul(axis,axial)))
    row={'axial_N':rational(axial),'shear_squared_N2':rational(shear2),'status':'INCOMPLETE'}
    if cap is None:return row
    ratio=abs(axial)/cap['tension_allowable_N' if axial>=0 else 'compression_allowable_N']
    shear_ratio2=shear2/cap['shear_allowable_N']**2
    row.update(axial_utilization=rational(ratio),shear_utilization_squared=rational(shear_ratio2),
               status=passed(ratio<=1 and shear_ratio2<=(1-ratio)**2))
    return row


def external_loads(parts,udl,loads,g):
    external={p:[] for p in parts}
    for pid,(o,s,c,mass,*_) in parts.items():
        external[pid].append((c,(F(0),F(0),-mass*g)))
        if udl[pid]:external[pid].append((add(o,mul(s,F(1,2))),(F(0),F(0),-udl[pid])))
    for pid,c,f in loads:external[pid].append((c,f))
    return external


def sums(rows,origin):
    f=ZERO;m=ZERO
    for p,q in rows:f=add(f,q);m=add(m,cross(sub(p,origin),q))
    return f,m


def unique_linear_solution(matrix,n):
    """Exact bounded echelon elimination; never choose an arbitrary free variable."""
    rows=[list(map(F,row)) for row in matrix];pivots=[];rank=0
    def bounded(row):return all(max(abs(x.numerator).bit_length(),x.denominator.bit_length())<=MAX_SOLVE_BITS for x in row)
    for col in range(n):
        pivot=next((i for i in range(rank,len(rows)) if rows[i][col]),None)
        if pivot is None:continue
        rows[rank],rows[pivot]=rows[pivot],rows[rank];a=rows[rank][col]
        rows[rank]=[x/a for x in rows[rank]]
        if not bounded(rows[rank]):return 'NUMERICAL_DOMAIN_LIMIT',rank,None
        for i in range(rank+1,len(rows)):
            factor=rows[i][col]
            if factor:
                rows[i]=[x-factor*y for x,y in zip(rows[i],rows[rank])]
                if not bounded(rows[i]):return 'NUMERICAL_DOMAIN_LIMIT',rank,None
        pivots.append(col);rank+=1
    if any(not any(row[:n]) and row[n] for row in rows):return 'NO_EQUILIBRIUM_SOLUTION',rank,None
    if rank<n:return 'UNDERDETERMINED',rank,None
    x=[F(0)]*n
    for i,col in reversed(list(enumerate(pivots))):
        x[col]=rows[i][n]-sum(rows[i][j]*x[j] for j in range(col+1,n))
        if not bounded([x[col]]) or abs(x[col])>10**9:return 'NUMERICAL_DOMAIN_LIMIT',rank,None
    require(all(sum(a*b for a,b in zip(row[:n],x))==row[n] for row in matrix),'invalid exact reaction solution')
    return 'UNIQUE_EQUILIBRIUM_SOLUTION',rank,x


def vertical_reactions(parts,joints,supports,g,case):
    udl,loads,jf,sr,unknowns=case
    columns=[('JOINT',i) for i in sorted(unknowns['joint_ids'])]+[('SUPPORT',i) for i in sorted(unknowns['support_ids'])]
    fixed=external_loads(parts,udl,loads,g)
    for jid,(pids,c,_,_) in joints.items():
        f=jf[jid];fixed[pids[0]].append((c,f));fixed[pids[1]].append((c,mul(f,-1)))
    for sid,(pid,c,_,_) in supports.items():fixed[pid].append((c,sr[sid]))
    matrix=[]
    for pid in sorted(parts):
        o=parts[pid][0];force,moment=sums(fixed[pid],o);coeff=[]
        for kind,ident_ in columns:
            if kind=='JOINT':
                pids,c,_,_=joints[ident_];sign=1 if pid==pids[0] else -1 if pid==pids[1] else 0
            else:
                owner,c,_,_=supports[ident_];sign=int(pid==owner)
            r=sub(c,o);coeff.append((F(sign),sign*r[1],-sign*r[0]))
        for i,rhs in enumerate((-force[2],-moment[0],-moment[1])):matrix.append([c[i] for c in coeff]+[rhs])
    status,rank,x=unique_linear_solution(matrix,len(columns))
    info={'status':status,'rank':rank,'unknown_count':len(columns),'equation_count':len(matrix),'method':'EXACT_VERTICAL_FORCE_MOMENT_ECHELON'}
    if x is None:return info,None
    denominator=10**48
    for v in x+[q[2] for q in [*jf.values(),*sr.values()]]+[q[2] for _,_,q in loads]:
        denominator=denominator//gcd(denominator,v.denominator)*v.denominator
        if denominator>10**160:
            info['status']='NUMERICAL_DOMAIN_LIMIT';return info,None
    jf=dict(jf);sr=dict(sr)
    for (kind,ident_),v in zip(columns,x):
        (jf if kind=='JOINT' else sr)[ident_]=(F(0),F(0),v)
    info['joint_forces_on_from_N']={k:wire(v) for k,v in sorted(jf.items())};info['support_reactions_N']={k:wire(v) for k,v in sorted(sr.items())}
    return info,(udl,loads,jf,sr,None)


def tipping(ext,em,polygon,margin):
    weight=-ext[2];center=None;edges=[];tip='FAIL'
    if weight>0:
        center=(em[1]/weight,-em[0]/weight);edges=edge_margins(polygon,center,margin);tip=aggregate([r['status'] for r in edges])
    return tip,center,edges


def case_check(parts,joints,supports,g,margin,floor,polygon,case):
    udl,loads,jforces,reactions,_=case
    external=external_loads(parts,udl,loads,g);transfers={p:[] for p in parts};ground={p:[] for p in parts}
    jrows={}
    for jid,(pids,c,axis,cap) in sorted(joints.items()):
        f=jforces[jid];transfers[pids[0]].append((c,f));transfers[pids[1]].append((c,mul(f,-1)))
        jrows[jid]={**joint_capacity(f,axis,cap),'force_on_from_N':wire(f)}
    srows={}
    for sid,(pid,c,mu,cap) in sorted(supports.items()):
        f=reactions[sid];ground[pid].append((c,f));n=f[2];t2=f[0]**2+f[1]**2
        checks={'compression_only':passed(n>=0),'normal_capacity':passed(0<=n<=cap),
                'friction_cone':passed(n>=0 and t2<=(mu*n)**2)}
        srows[sid]={'status':aggregate(list(checks.values())),'reaction_N':wire(f),'checks':checks}
    prows={};point_loaded={p for p,c,f in loads if any(f)}
    for pid,(o,s,c,mass,density,required,bp,uniform) in sorted(parts.items()):
        fr,mr=sums(external[pid]+transfers[pid]+ground[pid],o)
        eq=passed(fr==ZERO and mr==ZERO);row={'equilibrium_status':eq,'force_residual_N':wire(fr),'moment_residual_N_mm':wire(mr),'beam_status':'NOT_RUN'}
        if required:
            W=mass*g+udl[pid];ends=[F(0),F(0)];end_moments=[F(0),F(0)]
            valid=uniform and bp is not None and pid not in point_loaded and not ground[pid] and c==add(o,mul(s,F(1,2)))
            for pos,f in transfers[pid]:
                if not any(f):continue
                if f[0] or f[1] or f[2]<0 or pos[0] not in (o[0],o[0]+s[0]):valid=False;continue
                i=int(pos[0]!=o[0]);ends[i]+=f[2];end_moments[i]+=(pos[1]-c[1])*f[2]
            valid=valid and ends==[W/2,W/2] and end_moments==[0,0] and eq=='PASS'
            row['beam_end_reactions_N']=wire(ends);row['beam_end_eccentric_moments_N_mm']=wire(end_moments)
            if valid:
                b=beam_calculation(*s,W,bp);row.update(beam=b,beam_status=b['status'])
            else:row.update(beam_status='INCOMPLETE',beam_reason='UNRESOLVED_PROPERTIES_OR_UNSUPPORTED_UDL_SUPPORT_MODEL')
        prows[pid]=row
    origin=(F(0),F(0),floor);ext,em=sums([r for v in external.values() for r in v],origin)
    reaction,rm=sums([r for v in ground.values() for r in v],origin)
    tip,center,edges=tipping(ext,em,polygon,margin)
    eq=aggregate([r['equilibrium_status'] for r in prows.values()]+[passed(add(ext,reaction)==ZERO and add(em,rm)==ZERO)])
    joint=aggregate([r['status'] for r in jrows.values()]);floor_status=aggregate([r['status'] for r in srows.values()])
    beams=[r['beam_status'] for r in prows.values() if r['beam_status']!='NOT_RUN'];beam_status=aggregate(beams) if beams else 'NOT_RUN'
    status=aggregate([eq,joint,floor_status,tip,*([beam_status] if beams else [])])
    return {'status':status,'equilibrium_status':eq,'joint_capacity_status':joint,'floor_support_status':floor_status,
            'tipping_margin_status':tip,'beam_status':beam_status,'parts':prows,'joints':jrows,'supports':srows,
            'external_resultant_N':wire(ext),'external_moment_about_floor_origin_N_mm':wire(em),
            'global_force_residual_N':wire(add(ext,reaction)),'global_moment_residual_N_mm':wire(add(em,rm)),
            'required_floor_center_of_pressure_mm':None if center is None else wire(center),'support_polygon_edges':edges,
            'structural_qualification_status':'NOT_RUN'}


def solve(inputs):
    parts,joints,supports,g,margin,floor,polygon,cases=parse_inputs(inputs)
    results={}
    for cid,c in sorted(cases.items()):
        info={'status':'DECLARED_LEDGER'};resolved=c
        if c[4] is not None:info,resolved=vertical_reactions(parts,joints,supports,g,c)
        if resolved is None:
            state='FAIL' if info['status']=='NO_EQUILIBRIUM_SOLUTION' else 'INCOMPLETE'
            results[cid]={'status':state,'equilibrium_status':state,'joint_capacity_status':'NOT_RUN','floor_support_status':'NOT_RUN',
                          'tipping_margin_status':'NOT_RUN','beam_status':'NOT_RUN','reaction_solution':info,'structural_qualification_status':'NOT_RUN'}
        else:
            row=case_check(parts,joints,supports,g,margin,floor,polygon,resolved)
            results[cid]={**row,'reaction_solution':info}
    masses={p:{'declared_mass_kg':rational(row[3]),'gross_box_mass_estimate_kg':rational(row[4]*row[1][0]*row[1][1]*row[1][2]/10**9),
               'self_weight_N':rational(row[3]*g)} for p,row in sorted(parts.items())}
    total_mass=sum(row[3] for row in parts.values())
    center=tuple(sum(row[2][i]*row[3] for row in parts.values())/total_mass for i in range(3))
    return {'status':aggregate([r['status'] for r in results.values()]),'scope':SCOPE,'mass_summary':masses,
            'total_declared_mass_kg':rational(total_mass),'declared_center_of_mass_mm':wire(center),
            'support_polygon_mm':[wire(p) for p in polygon],'load_cases':results,
            'structural_qualification_status':'NOT_RUN','unassessed':['panel local bearing and net sections','side/back buckling and racking stiffness','joint stiffness and actual load sharing (a unique vertical static solution is not a stiffness model)','creep, impact, fatigue, moisture and deformation','physical load tests and standard conformity']}
