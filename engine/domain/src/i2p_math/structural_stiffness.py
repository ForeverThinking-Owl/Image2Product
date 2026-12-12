"""Bounded exact 3D panel point-spring and uniform in-plane shear screen."""
from fractions import Fraction as F
from itertools import product
from math import gcd
from .contracts import exact, require
from .geometry.assembly_pose import UNIT, ZERO, ident, vec, add, sub, mul, cross, dot, norm2, rational
from . import structural_load as base

ALGORITHM = 'engineering.cabinet_stiffness_racking_check'
SCOPE = 'LINEAR_SMALL_MOTION_PANEL_SHEAR_AND_BILATERAL_POINT_SPRINGS'
MAX_PARTS, MAX_JOINTS, MAX_SUPPORTS, MAX_GAUGES = 10, 128, 32, 32
MAX_DOFS = 64
SHEAR_FIELDS = ('model','plane','shear_modulus_MPa','allowable_shear_MPa','max_abs_engineering_shear_strain')
PLANES = {'xy':(0,1),'xz':(0,2),'yz':(1,2)}
BASE_FIELDS = ('parts','joints','supports','gravity_m_s2','min_tipping_margin_mm','load_cases')
JOINT_FIELDS = ('axial_stiffness_N_per_mm','radial_stiffness_N_per_mm','max_slip_mm')
SUPPORT_FIELDS = ('stiffness_xyz_N_per_mm','max_displacement_mm')
LIMIT_FIELDS = ('max_corner_displacement_mm','max_rotation_rad')
GAUGE_FIELDS = ('id','kind','from_part_id','to_part_id','from_point_mm','to_point_mm','limit_mm')


def parse_inputs(inputs):
    exact(inputs,(*BASE_FIELDS,'panel_compliance','joint_stiffness','support_stiffness','limits','gauges'))
    for key,limit in (('parts',MAX_PARTS),('joints',MAX_JOINTS),('supports',MAX_SUPPORTS)):
        require(isinstance(inputs[key],list) and len(inputs[key])<=limit,'stiffness '+key+' limit')
    parsed=base.parse_inputs({k:inputs[k] for k in BASE_FIELDS})
    parts,joints,supports,g,margin,floor,polygon,cases=parsed
    for _,_,jf,sr,unknowns in cases.values():
        require(unknowns is None and all(v==ZERO for v in (*jf.values(),*sr.values())),
                'stiffness mode requires zero reaction placeholders and no separate vertical solve')
    exact(inputs['joint_stiffness'],joints,'joint stiffness inventory')
    exact(inputs['support_stiffness'],supports,'support stiffness inventory')
    exact(inputs['panel_compliance'],parts,'panel compliance inventory')
    pc={};js={};ss={}
    for pid,row in sorted(inputs['panel_compliance'].items()):
        if row is None:pc[pid]=None;continue
        require(isinstance(row,dict),'panel compliance declaration required')
        if row.get('model')=='RIGID_PANEL':
            exact(row,('model',),'rigid panel assumption');pc[pid]=('RIGID_PANEL',);continue
        exact(row,SHEAR_FIELDS,'uniform panel shear properties')
        require(row['model']=='UNIFORM_IN_PLANE_SHEAR' and row['plane'] in PLANES,'invalid panel shear model or plane')
        G=base.scalar(row['shear_modulus_MPa'],positive=True);allowable=base.scalar(row['allowable_shear_MPa'],positive=True)
        strain=base.scalar(row['max_abs_engineering_shear_strain'],positive=True,high=F(1,50))
        pc[pid]=('UNIFORM_IN_PLANE_SHEAR',PLANES[row['plane']],G,allowable,strain)
    require(6*len(parts)+sum(v is not None and len(v)>1 for v in pc.values())<=MAX_DOFS,'stiffness degree-of-freedom limit')
    for jid,row in sorted(inputs['joint_stiffness'].items()):
        if row is None:js[jid]=None;continue
        exact(row,JOINT_FIELDS,'point joint spring')
        axial=base.scalar(row['axial_stiffness_N_per_mm']);radial=base.scalar(row['radial_stiffness_N_per_mm'])
        axis=joints[jid][2]
        js[jid]=(tuple(axial if v else radial for v in axis),base.scalar(row['max_slip_mm'],positive=True,high=100000))
    for sid,row in sorted(inputs['support_stiffness'].items()):
        if row is None:ss[sid]=None;continue
        exact(row,SUPPORT_FIELDS,'point support spring')
        k=row['stiffness_xyz_N_per_mm'];require(isinstance(k,list) and len(k)==3,'three support stiffness components required')
        ss[sid]=(tuple(base.scalar(v) for v in k),base.scalar(row['max_displacement_mm'],positive=True,high=100000))
    exact(inputs['limits'],LIMIT_FIELDS,'small-motion limits')
    limits={k:base.scalar(inputs['limits'][k],positive=True,high=100000) for k in LIMIT_FIELDS}
    require(limits['max_rotation_rad']<=F(1,50),'small-motion rotation limit must be <=0.02 rad')
    gauges={};rows=inputs['gauges']
    require(isinstance(rows,list) and 1<=len(rows)<=MAX_GAUGES,'racking gauge count limit')
    for row in rows:
        exact(row,GAUGE_FIELDS,'racking gauge')
        gid=ident(row['id']);kind=row['kind'];a,b=row['from_part_id'],row['to_part_id']
        require(gid not in gauges and a in parts and b in parts and kind in ('VERTICAL_DRIFT','DIAGONAL_CHANGE'),'invalid racking gauge identity or kind')
        p,q=vec(row['from_point_mm']),vec(row['to_point_mm']);r=sub(q,p)
        require(base.within(p,*parts[a][:2]) and base.within(q,*parts[b][:2]) and r[2]!=0,'racking gauge must span distinct elevations in panel boxes')
        require((r[:2]==ZERO[:2])==(kind=='VERTICAL_DRIFT'),'gauge geometry differs from declared kind')
        gauges[gid]=(kind,a,b,p,q,base.scalar(row['limit_mm'],positive=True,high=100000))
    return parsed,pc,js,ss,limits,gauges


def point_rows(center,point,index,shear_axes=None):
    """Three sparse rows mapping a panel's translations/infinitesimal rotations to point displacement."""
    r=sub(point,center);rows=[]
    for i,axis in enumerate(UNIT):
        row={index+i:F(1)}
        for j,c in enumerate(cross(r,axis)):
            if c:row[index+3+j]=c
        if shear_axes is not None and i in shear_axes:
            other=shear_axes[1] if i==shear_axes[0] else shear_axes[0]
            if r[other]:row[index+6]=r[other]/2
        rows.append(row)
    return rows


def combine(a,b):
    out=dict(a)
    for i,v in b.items():out[i]=out.get(i,F(0))-v
    return {i:v for i,v in out.items() if v}


def evaluate(row,q):return sum((v*q[i] for i,v in row.items()),F(0))


def system(parts,joints,supports,pc,js,ss):
    ids=sorted(parts);indices={};n=0
    for p in ids:
        indices[p]=n;n+=6+(len(pc[p])>1)
    centers={p:add(parts[p][0],mul(parts[p][1],F(1,2))) for p in ids}
    def rows(p,point):return point_rows(centers[p],point,indices[p],pc[p][1] if len(pc[p])>1 else None)
    jr={j:[combine(a,b) for a,b in zip(rows(p[0],c),rows(p[1],c))] for j,(p,c,_,_) in sorted(joints.items())}
    sr={s:rows(p,c) for s,(p,c,_,_) in sorted(supports.items())}
    K=[[F(0) for _ in range(n)] for _ in range(n)]
    for inventory,stiffness in ((jr,js),(sr,ss)):
        for key,rr in inventory.items():
            for row,k in zip(rr,stiffness[key][0]):
                if not k:continue
                for i,a in row.items():
                    for j,b in row.items():K[i][j]+=k*a*b
    shear_stiffness={}
    for pid,p in pc.items():
        if len(p)>1:
            a,b,c=parts[pid][1];stiffness=p[2]*a*b*c;i=indices[pid]+6
            K[i][i]+=stiffness;shear_stiffness[pid]=stiffness
    require(all(K[i][j]==K[j][i] for i in range(n) for j in range(i)),'nonsymmetric spring stiffness')
    return indices,centers,jr,sr,K,shear_stiffness


def displacement(pid,point,q,indices,centers,pc):
    return tuple(evaluate(row,q) for row in point_rows(centers[pid],point,indices[pid],pc[pid][1] if len(pc[pid])>1 else None))


def response_checks(parts,pc,gauges,limits,q,indices,centers):
    panels={};checks={}
    for pid,(o,s,*_) in sorted(parts.items()):
        i=indices[pid];t=q[i:i+3];rotation=q[i+3:i+6];r2=norm2(rotation)
        corners=[add(o,tuple(a*b for a,b in zip(s,bits))) for bits in product((0,1),repeat=3)]
        d2,point=max((norm2(displacement(pid,p,q,indices,centers,pc)),p) for p in corners)
        status=base.passed(r2<=limits['max_rotation_rad']**2 and d2<=limits['max_corner_displacement_mm']**2)
        shear={'model':pc[pid][0],'status':'NOT_RUN'}
        if len(pc[pid])>1:
            _,axes,G,allowable,strain_limit=pc[pid];strain=q[i+6];stress=G*strain
            shear={'model':pc[pid][0],'status':base.passed(abs(strain)<=strain_limit and abs(stress)<=allowable),
                   'engineering_shear_strain':rational(strain),'shear_stress_MPa':rational(stress),
                   'strain_limit':rational(strain_limit),'allowable_shear_MPa':rational(allowable)}
            status=base.aggregate([status,shear['status']])
        panels[pid]={'status':status,'shear':shear,'reference_center_mm':base.wire(centers[pid]),'translation_mm':base.wire(t),
                     'rotation_rad':base.wire(rotation),'rotation_squared_rad2':rational(r2),
                     'max_corner_displacement_squared_mm2':rational(d2),'corner_witness_mm':base.wire(point)}
    for gid,(kind,a,b,p,r,limit) in sorted(gauges.items()):
        delta=sub(displacement(b,r,q,indices,centers,pc),displacement(a,p,q,indices,centers,pc));span=sub(r,p)
        if kind=='VERTICAL_DRIFT':
            value=norm2(delta[:2]);sign=None
        else:
            projection=dot(span,delta);value=projection**2/norm2(span);sign='EXTENSION' if projection>0 else 'CONTRACTION' if projection<0 else 'ZERO'
        checks[gid]={'kind':kind,'status':base.passed(value<=limit**2),'squared_change_mm2':rational(value),
                     'sign':sign,'limit_mm':rational(limit),'relative_displacement_mm':base.wire(delta)}
    return panels,checks


def unresolved(reason,state='INCOMPLETE',**fields):
    return {'status':state,'solution_status':reason,'compatibility_status':'NOT_RUN','racking_status':'NOT_RUN',
            'contact_model_status':'NOT_RUN','load_path_status':'NOT_RUN',**fields}


def solve_case(parsed,pc,js,ss,limits,gauges,assembled,case):
    parts,joints,supports,g,margin,floor,polygon,_=parsed
    indices,centers,jr,sr,K,shear_stiffness=assembled;n=len(K);udl,loads,*_=case
    external=base.external_loads(parts,udl,loads,g)
    rhs=[F(0) for _ in range(n)]
    for pid in sorted(parts):
        for p,f in external[pid]:
            rr=point_rows(centers[pid],p,indices[pid],pc[pid][1] if len(pc[pid])>1 else None)
            for row,value in zip(rr,f):
                for i,coefficient in row.items():rhs[i]+=coefficient*value
    solution,rank,q=base.unique_linear_solution([row+[v] for row,v in zip(K,rhs)],n)
    info={'rank':rank,'degrees_of_freedom':n,'linear_solver_status':solution}
    if q is None:
        reason={'UNDERDETERMINED':'UNRESTRAINED_LINEAR_MECHANISM','NO_EQUILIBRIUM_SOLUTION':'NO_LINEAR_EQUILIBRIUM'}.get(solution,solution)
        return unresolved(reason,'FAIL' if solution=='NO_EQUILIBRIUM_SOLUTION' else 'INCOMPLETE',**info)
    jf={};sr_forces={};slips={};support_rows={};energy2=F(0);denominator=10**48
    # Include all input and resolved force denominators before reusing the original case checker.
    for _,_,f in loads:
        for x in f:denominator=denominator//gcd(denominator,x.denominator)*x.denominator
    for inventory,stiffness,forces,checks in ((jr,js,jf,slips),(sr,ss,sr_forces,support_rows)):
        for key,rows in inventory.items():
            k,limit=stiffness[key];d=tuple(evaluate(row,q) for row in rows);f=tuple(-a*b for a,b in zip(k,d))
            for x in f:
                denominator=denominator//gcd(denominator,x.denominator)*x.denominator
                if denominator>10**160 or abs(x)>10**9:return unresolved('NUMERICAL_DOMAIN_LIMIT',**info)
            energy2+=sum(a*b*b for a,b in zip(k,d));forces[key]=f
            checks[key]={'status':base.passed(norm2(d)<=limit**2),'relative_displacement_mm':base.wire(d),
                         'displacement_squared_mm2':rational(norm2(d)),'linear_range_limit_mm':rational(limit)}
    energy2+=sum(k*q[indices[p]+6]**2 for p,k in shear_stiffness.items())
    work=dot(q,rhs)
    require(energy2==work and energy2>=0,'spring energy/equilibrium certificate mismatch')
    ledger=base.case_check(parts,joints,supports,g,margin,floor,polygon,(udl,loads,jf,sr_forces,None))
    require(ledger['equilibrium_status']=='PASS','redistributed ledger fails exact equilibrium')
    panels,racking=response_checks(parts,pc,gauges,limits,q,indices,centers)
    small=base.aggregate([v['status'] for v in panels.values()]+[v['status'] for v in slips.values()]+[v['status'] for v in support_rows.values()])
    rack=base.aggregate([v['status'] for v in racking.values()])
    # Linear springs are bilateral trial elements. Uplift or sliding invalidates the assumed contact state;
    # never clamp negative reactions or redistribute by an unreviewed active-set rule.
    contact=base.passed(all(v['checks']['compression_only']=='PASS' and v['checks']['friction_cone']=='PASS' for v in ledger['supports'].values()))
    valid=base.passed(small=='PASS' and contact=='PASS')
    status=base.aggregate([small,rack,contact,ledger['status']])
    return {'status':status,'solution_status':'UNIQUE_LINEAR_SOLUTION','compatibility_status':'PASS',**info,
            'small_motion_and_linear_range_status':small,'racking_status':rack,'contact_model_status':contact,
            'linear_model_applicability_status':valid,'load_path_status':ledger['status'],'trial_response_only':valid!='PASS',
            'strain_energy_N_mm':rational(energy2/2),'external_work_at_final_displacement_N_mm':rational(work),
            'energy_identity_status':'PASS','panels':panels,'joint_slips':slips,'support_displacements':support_rows,
            'racking_gauges':racking,'redistributed_load_path':ledger}


def solve(inputs):
    parsed,pc,js,ss,limits,gauges=parse_inputs(inputs);parts,joints,supports,_,_,_,_,cases=parsed
    missing={'panels':[p for p,v in pc.items() if v is None],'joints':[j for j,v in js.items() if v is None],'supports':[s for s,v in ss.items() if v is None]}
    if any(missing.values()):results={cid:unresolved('MISSING_SOURCED_STIFFNESS') for cid in sorted(cases)}
    else:
        assembled=system(parts,joints,supports,pc,js,ss)
        results={cid:solve_case(parsed,pc,js,ss,limits,gauges,assembled,c) for cid,c in sorted(cases.items())}
    return {'status':base.aggregate([v['status'] for v in results.values()]),'scope':SCOPE,'missing_stiffness':missing,
            'load_cases':results,'structural_qualification_status':'NOT_RUN','production_release':'NONE',
            'unassessed':['panel bending, normal strain, nonuniform shear and local/net-section failure','rotational joint springs and nonlinear slip/contact','active-set floor uplift or sliding redistribution','geometric stiffness, buckling and second-order response','time-dependent response, real restraints and physical load tests']}
