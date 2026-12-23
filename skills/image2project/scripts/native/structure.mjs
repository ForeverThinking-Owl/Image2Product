import {exact,requireValue as check} from './dimensions.mjs'
import {Fraction,Q,input,vector,wire,sum,hull,beam,rows} from './mechanics.mjs'
import {zero,one,two,Z,axes,add,sub,mul,neg,dot,norm,cross,min,abs,same,state} from './assembly.mjs'

const pos=(x,hi=1e9)=>input(x,0,hi,true)
const entries=(o,fn)=>Object.fromEntries(Object.keys(o).sort().map(k=>[k,fn(o[k],k)]))
const indexed=(a,f)=>Object.fromEntries(a.map(r=>[r.id,f(r)]))
const aggregate=a=>a.includes('FAIL')?'FAIL':!a.length||a.includes('INCOMPLETE')?'INCOMPLETE':'PASS'
const status=(v,field='status')=>aggregate(Object.values(v).map(r=>r[field]))
const inside=(c,p,g=zero)=>c.every((x,i)=>x.cmp(p.o[i].minus(g))>=0&&x.cmp(p.o[i].plus(p.s[i]).plus(g))<=0)
const half=new Fraction(1n,2n)
function bounded(forces){
  let d=10n**48n
  for(const x of forces){
    d=new Fraction(d,x.d).n*x.d
    if(d>10n**160n||abs(x).cmp(Q(1e9))>0)return false
  }
  return true
}
function force(v){
  check(Array.isArray(v)&&v.length===3)
  return v.map(x=>typeof x==='string'&&/^-?\d{1,96}\/[1-9]\d{0,95}$/.test(x)?
    new Fraction(...x.split('/').map(BigInt)):input(x,-1e9))
}
function parse(data){
  const gravity=pos(data.gravity_m_s2,100),margin=pos(data.min_tipping_margin_mm,1e5)
  const parts=indexed(rows(data.parts,['origin_mm','size_mm','density_kg_m3','mass_kg','center_of_mass_mm','beam_required',
    'beam_mass_uniform','beam_properties'],2,55),r=>{
    const o=vector(r.origin_mm),s=vector(r.size_mm),c=vector(r.center_of_mass_mm)
    check(s.every(x=>x.n>0n&&x.cmp(Q(1e5))<=0)&&inside(c,{o,s}),'invalid member or mass center')
    const {beam_required:required,beam_mass_uniform:uniform,beam_properties:bp}=r
    check(typeof required==='boolean'&&typeof uniform==='boolean'&&(required||!uniform&&bp===null))
    if(bp!==null){
      exact(bp,['elastic_modulus_MPa','shear_modulus_MPa','shear_correction_factor','allowable_bending_MPa',
        'allowable_shear_MPa','max_deflection_mm','min_span_to_thickness','max_deflection_to_span'])
      beam({...bp,span_mm:r.size_mm[0],width_mm:r.size_mm[1],thickness_mm:r.size_mm[2],total_load_N:'0'})
    }
    return {o,s,c,center:add(o,mul(s,half)),mass:pos(r.mass_kg,1e6),density:pos(r.density_kg_m3,1e5),required,uniform,bp,raw:r.size_mm}
  })
  const floor=Object.values(parts).map(p=>p.o[2]).reduce(min)
  const guard=new Fraction(1n,10000000n)
  const joints=indexed(rows(data.joints,['part_ids','center_mm','from_to_direction','capacity'],1,512),r=>{
    const ids=r.part_ids,c=vector(r.center_mm),axis=vector(r.from_to_direction)
    check(Array.isArray(ids)&&ids.length===2&&ids[0]!==ids[1]&&ids.every(k=>typeof k==='string'&&Object.hasOwn(parts,k)))
    check(axes.some(u=>same(u,axis)||same(u,neg(axis))))
    const k=axis.findIndex(x=>x.n)
    for(const [i,id] of ids.entries()){
      const p=parts[id]
      const surface=(axis[k].n>0n)!==!!i?p.o[k].plus(p.s[k]):p.o[k]
      check(inside(c,p,guard)&&abs(c[k].minus(surface)).cmp(guard)<=0,'joint outside opposed faces')
    }
    if(r.capacity!==null)exact(r.capacity,['tension_allowable_N','compression_allowable_N','shear_allowable_N'])
    return {ids,c,axis,cap:r.capacity&&entries(r.capacity,x=>pos(x))}
  })
  const seen=new Set([Object.keys(parts)[0]])
  for(const key of seen)for(const {ids} of Object.values(joints))if(ids.includes(key))ids.forEach(x=>seen.add(x))
  check(seen.size===data.parts.length,'disconnected structural graph')
  const locations=new Set()
  const supports=indexed(rows(data.supports,['part_id','point_mm','friction_coefficient','normal_allowable_N'],3,64),r=>{
    const id=r.part_id,c=vector(r.point_mm),p=parts[id],key=wire(c).join(',')
    check(seen.has(id)&&!locations.has(key)&&!p.o[2].cmp(floor)&&!c[2].cmp(floor)&&inside(c,p),'invalid floor support')
    locations.add(key)
    return {id,c,mu:input(r.friction_coefficient,0,10),cap:pos(r.normal_allowable_N)}
  })
  const polygon=hull(Object.values(supports).map(p=>p.c.slice(0,2)))
  const fields=['uniform_vertical_load_N','point_loads','joint_forces_on_from_N','support_reactions_N']
  check(Array.isArray(data.load_cases)&&data.load_cases.length<=8)
  const cases=indexed(rows(data.load_cases.map(r=>({solve_vertical_reactions:undefined,...r})),[...fields,'solve_vertical_reactions'],1,8),r=>{
    exact(r.uniform_vertical_load_N,Object.keys(parts))
    exact(r.joint_forces_on_from_N,Object.keys(joints))
    exact(r.support_reactions_N,Object.keys(supports))
    const jf=entries(r.joint_forces_on_from_N,force),sr=entries(r.support_reactions_N,force)
    const udl=entries(r.uniform_vertical_load_N,(x,id)=>{
      const v=input(x)
      check(!v.n||parts[id].required)
      return v
    })
    const external=entries(parts,(p,k)=>{
      const a=[[p.c,[zero,zero,p.mass.times(gravity).neg()]]]
      if(udl[k].n)a.push([p.center,[zero,zero,udl[k].neg()]])
      return a
    })
    const point=new Set(),forces=[...Object.values(jf),...Object.values(sr)]
    for(const load of rows(r.point_loads,['part_id','point_mm','force_N'],0,128)){
      const id=load.part_id,c=vector(load.point_mm),f=force(load.force_N)
      check(seen.has(id)&&inside(c,parts[id]))
      if(!same(f,Z))point.add(id)
      forces.push(f)
      external[id].push([c,f])
    }
    check(bounded(forces.flat()),'force limit')
    const unknown=r.solve_vertical_reactions
    if(unknown!==undefined){
      exact(unknown,['joint_ids','support_ids'])
      const a=unknown.joint_ids,b=unknown.support_ids
      for(const [ids,map] of [[a,jf],[b,sr]])check(Array.isArray(ids)&&new Set(ids).size===ids.length&&
        ids.every(k=>typeof k==='string'&&Object.hasOwn(map,k)&&same(map[k],Z)))
      check(a.length+b.length>=1&&a.length+b.length<=64&&forces.every(f=>!f[0].n&&!f[1].n))
    }
    return {external,point,udl,jf,sr,unknown,forces}
  })
  return {parts,joints,supports,gravity,margin,polygon,floor,cases}
}
function solve(matrix,n){
  const m=matrix.map(r=>r.slice())
  const small=row=>row.every(x=>abs(x).n.toString(2).length<=2048&&x.d.toString(2).length<=2048)
  let rank=0
  const stop=status=>({rank,status})
  for(let j=0;j<n;j++){
    const pivot=m.findIndex((r,i)=>i>=rank&&r[j].n!==0n)
    if(pivot<0)continue
    const p=m[pivot]
    m[pivot]=m[rank]
    m[rank]=p.map(x=>x.over(p[j]))
    if(!small(m[rank]))return stop('NUMERICAL_DOMAIN_LIMIT')
    for(let i=rank+1;i<m.length;i++)if(m[i][j].n){
      m[i]=sub(m[i],mul(m[rank],m[i][j]))
      if(!small(m[i]))return stop('NUMERICAL_DOMAIN_LIMIT')
    }
    rank++
  }
  if(m.some(r=>!r.slice(0,n).some(x=>x.n)&&r[n].n))return stop('NO_EQUILIBRIUM_SOLUTION')
  if(rank<n)return stop('UNDERDETERMINED')
  const x=Array(n).fill(zero)
  for(let i=n-1;i>=0;i--){
    x[i]=m[i][n].minus(dot(x,m[i]))
    if(!small([x[i]])||abs(x[i]).cmp(Q(1e9))>0)return stop('NUMERICAL_DOMAIN_LIMIT')
  }
  check(matrix.every(r=>!dot(x,r).cmp(r[n])),'invalid exact solution')
  return {rank,status:'UNIQUE_EQUILIBRIUM_SOLUTION',x}
}
function sums(loads,o){
  return loads.reduce(([f,m],[c,v])=>[add(f,v),add(m,cross(sub(c,o),v))],[Z,Z])
}
function reactions(ctx,c){
  const {parts,joints,supports}=ctx
  const cols=[...c.unknown.joint_ids.slice().sort().map(k=>[c.jf,k,joints[k].ids,joints[k].c]),
    ...c.unknown.support_ids.slice().sort().map(k=>[c.sr,k,[supports[k].id],supports[k].c])]
  const matrix=[]
  for(const [id,p] of Object.entries(parts)){
    const loads=c.external[id].slice()
    for(const [k,j] of Object.entries(joints))if(j.ids.includes(id))loads.push([j.c,j.ids[0]===id?c.jf[k]:neg(c.jf[k])])
    for(const [k,r] of Object.entries(supports))if(r.id===id)loads.push([r.c,c.sr[k]])
    const [f,m]=sums(loads,p.o)
    const coeff=cols.map(([,,ids,pt])=>{
      const sign=Q(id===ids[0]?1:id===ids[1]?-1:0),r=sub(pt,p.o)
      return [sign,sign.times(r[1]),sign.neg().times(r[0])]
    })
    for(const [i,v] of [f[2],m[0],m[1]].entries())matrix.push([...coeff.map(r=>r[i]),v.neg()])
  }
  const {rank,status,x}=solve(matrix,cols.length)
  const info={rank,status,unknown_count:cols.length,equation_count:matrix.length,method:'EXACT_VERTICAL_FORCE_MOMENT_ECHELON'}
  if(!x)return info
  if(!bounded([...x,...c.forces.flat()]))return {...info,status:'NUMERICAL_DOMAIN_LIMIT'}
  cols.forEach(([map,k],i)=>{map[k]=[zero,zero,x[i]]})
  return {...info,joint_forces_on_from_N:entries(c.jf,wire),support_reactions_N:entries(c.sr,wire)}
}
function ledger(ctx,c){
  const {parts,joints,supports,gravity,margin,polygon,floor}=ctx
  const transfer=entries(parts,()=>[]),ground=entries(parts,()=>[])
  const jr=entries(joints,({ids,c:pt,axis,cap},k)=>{
    const f=c.jf[k],axial=dot(f,axis),shear=norm(sub(f,mul(axis,axial)))
    transfer[ids[0]].push([pt,f])
    transfer[ids[1]].push([pt,neg(f)])
    const row={force_on_from_N:wire(f),axial_N:axial.wire(),shear_squared_N2:shear.wire(),status:'INCOMPLETE'}
    if(!cap)return row
    const a=abs(axial).over(axial.n>=0n?cap.tension_allowable_N:cap.compression_allowable_N)
    const s=shear.over(cap.shear_allowable_N.sq())
    return {...row,axial_utilization:a.wire(),shear_utilization_squared:s.wire(),status:state(a.cmp(one)<=0&&s.cmp(one.minus(a).sq())<=0)}
  })
  const sr=entries(supports,({id,c:pt,mu,cap},k)=>{
    const f=c.sr[k],n=f[2]
    ground[id].push([pt,f])
    const checks={compression_only:state(n.n>=0n),normal_capacity:state(n.n>=0n&&n.cmp(cap)<=0),
      friction_cone:state(n.n>=0n&&norm(f.slice(0,2)).cmp(mu.times(n).sq())<=0)}
    return {checks,status:aggregate(Object.values(checks)),reaction_N:wire(f)}
  })
  const pr=entries(parts,(p,id)=>{
    const [f,m]=sums([...c.external[id],...transfer[id],...ground[id]],p.o)
    const eq=state(same(f,Z)&&same(m,Z))
    const row={equilibrium_status:eq,force_residual_N:wire(f),moment_residual_N_mm:wire(m),beam_status:'NOT_RUN'}
    if(!p.required)return row
    const W=p.mass.times(gravity).plus(c.udl[id]),ends=[zero,zero],moments=[zero,zero]
    let valid=p.uniform&&p.bp&&!c.point.has(id)&&!ground[id].length&&same(p.c,p.center)
    for(const [point,F] of transfer[id]){
      if(same(F,Z))continue
      const i=point[0].cmp(p.o[0])?1:0
      if(F[0].n||F[1].n||F[2].n<0n||i&&point[0].cmp(p.o[0].plus(p.s[0]))){valid=false;continue}
      ends[i]=ends[i].plus(F[2])
      moments[i]=moments[i].plus(point[1].minus(p.c[1]).times(F[2]))
    }
    row.beam_end_reactions_N=wire(ends)
    row.beam_end_eccentric_moments_N_mm=wire(moments)
    if(valid&&ends.every(x=>!x.times(two).cmp(W))&&!moments.some(x=>x.n)&&eq==='PASS'){
      row.beam=beam({...p.bp,span_mm:p.raw[0],width_mm:p.raw[1],thickness_mm:p.raw[2],total_load_N:W})
      row.beam_status=row.beam.status
    }else{row.beam_status='INCOMPLETE';row.beam_reason='UNRESOLVED_PROPERTIES_OR_UNSUPPORTED_UDL_SUPPORT_MODEL'}
    return row
  })
  const origin=[zero,zero,floor]
  const [f,m]=sums(Object.values(c.external).flat(),origin),[r,l]=sums(Object.values(ground).flat(),origin)
  const cop=f[2].n<0n?[m[1].neg().over(f[2]),m[0].over(f[2])]:null
  const edges=cop?polygon.map((a,i)=>{
    const b=polygon[(i+1)%polygon.length],v=sub(b,a),w=sub(cop,a)
    const signed=v[0].times(w[1]).minus(v[1].times(w[0])),d=signed.sq().over(norm(v))
    return {edge:[wire(a),wire(b)],inside:signed.n>=0n,signed_cross_mm2:signed.wire(),distance_squared_mm2:d.wire(),
      status:state(signed.n>0n&&d.cmp(margin.sq())>=0)}
  }):[]
  const eq=aggregate([status(pr,'equilibrium_status'),state(same(add(f,r),Z)&&same(add(m,l),Z))])
  const tip=cop?status(edges):'FAIL',beams=Object.values(pr).map(p=>p.beam_status).filter(v=>v!=='NOT_RUN')
  return {status:aggregate([eq,status(jr),status(sr),tip,...beams]),equilibrium_status:eq,joint_capacity_status:status(jr),
    floor_support_status:status(sr),tipping_margin_status:tip,beam_status:beams.length?aggregate(beams):'NOT_RUN',
    parts:pr,joints:jr,supports:sr,external_resultant_N:wire(f),external_moment_about_floor_origin_N_mm:wire(m),
    global_force_residual_N:wire(add(f,r)),global_moment_residual_N_mm:wire(add(m,l)),
    required_floor_center_of_pressure_mm:cop&&wire(cop),support_polygon_edges:edges,structural_qualification_status:'NOT_RUN'}
}
function load(data){
  const ctx=parse(data)
  const cases=entries(ctx.cases,c=>{
    const info=c.unknown?reactions(ctx,c):{status:'DECLARED_LEDGER'}
    if(c.unknown&&!info.support_reactions_N){
      const s=info.status==='NO_EQUILIBRIUM_SOLUTION'?'FAIL':'INCOMPLETE'
      return {status:s,equilibrium_status:s,joint_capacity_status:'NOT_RUN',floor_support_status:'NOT_RUN',tipping_margin_status:'NOT_RUN',
        beam_status:'NOT_RUN',reaction_solution:info,structural_qualification_status:'NOT_RUN'}
    }
    return {...ledger(ctx,c),reaction_solution:info}
  })
  const ps=Object.values(ctx.parts),mass=sum(ps.map(p=>p.mass))
  return {status:status(cases),scope:'IDEAL_NOMINAL_RIGID_BODY_EQUILIBRIUM_AND_DECLARED_CAPACITY_SCREEN',
    mass_summary:entries(ctx.parts,p=>({declared_mass_kg:p.mass.wire(),gross_box_mass_estimate_kg:p.s.reduce((v,x)=>v.times(x),p.density).over(Q(1e9)).wire(),
      self_weight_N:p.mass.times(ctx.gravity).wire()})),total_declared_mass_kg:mass.wire(),
    declared_center_of_mass_mm:wire(Z.map((_,i)=>sum(ps.map(p=>p.mass.times(p.c[i]))).over(mass))),
    support_polygon_mm:ctx.polygon.map(wire),load_cases:cases,structural_qualification_status:'NOT_RUN',
    unassessed:['panel local bearing and net sections','side/back buckling and racking stiffness','joint stiffness and actual load sharing (a unique vertical static solution is not a stiffness model)','creep, impact, fatigue, moisture and deformation','physical load tests and standard conformity']}
}
function stiffness(data){
  check(data.parts.length<=10&&data.joints.length<=128&&data.supports.length<=32)
  const ctx=parse(data)
  for(const c of Object.values(ctx.cases))check(!c.unknown&&[...Object.values(c.jf),...Object.values(c.sr)].every(f=>same(f,Z)))
  const missing={panels:[],joints:[],supports:[]}
  let n=0
  function inventory(map,source,kind,build){
    exact(source,Object.keys(map))
    return entries(map,(v,id)=>{
      if(source[id]===null){missing[kind].push(id);return null}
      return build(v,source[id])
    })
  }
  const pc=inventory(ctx.parts,data.panel_compliance,'panels',(p,r)=>{
    const i=n
    n+=6
    if(r.model==='RIGID_PANEL'){exact(r,['model']);return {i}}
    exact(r,['model','plane','shear_modulus_MPa','allowable_shear_MPa','max_abs_engineering_shear_strain'])
    check(r.model==='UNIFORM_IN_PLANE_SHEAR'&&['xy','xz','yz'].includes(r.plane))
    const limit=pos(r.max_abs_engineering_shear_strain)
    check(limit.times(Q(50)).cmp(one)<=0)
    const G=pos(r.shear_modulus_MPa)
    n++
    return {i,plane:[...r.plane].map(x=>'xyz'.indexOf(x)),limit,G,allow:pos(r.allowable_shear_MPa),stiff:p.s.reduce((a,x)=>a.times(x),G)}
  })
  check(n<=64)
  const js=inventory(ctx.joints,data.joint_stiffness,'joints',(j,r)=>{
    exact(r,['axial_stiffness_N_per_mm','radial_stiffness_N_per_mm','max_slip_mm'])
    return {k:j.axis.map(x=>input(x.n?r.axial_stiffness_N_per_mm:r.radial_stiffness_N_per_mm)),limit:pos(r.max_slip_mm,1e5)}
  })
  const ss=inventory(ctx.supports,data.support_stiffness,'supports',(s,r)=>{
    exact(r,['stiffness_xyz_N_per_mm','max_displacement_mm'])
    check(Array.isArray(r.stiffness_xyz_N_per_mm)&&r.stiffness_xyz_N_per_mm.length===3)
    return {k:r.stiffness_xyz_N_per_mm.map(x=>input(x)),limit:pos(r.max_displacement_mm,1e5)}
  })
  exact(data.limits,['max_corner_displacement_mm','max_rotation_rad'])
  const corner=pos(data.limits.max_corner_displacement_mm,1e5),rotation=pos(data.limits.max_rotation_rad,1e5)
  check(rotation.times(Q(50)).cmp(one)<=0)
  const gauges=indexed(rows(data.gauges,['kind','from_part_id','to_part_id','from_point_mm','to_point_mm','limit_mm'],1,32),r=>{
    const {kind,from_part_id:a,to_part_id:b}=r
    const p=vector(r.from_point_mm),q=vector(r.to_point_mm),span=sub(q,p)
    check(typeof a==='string'&&typeof b==='string'&&Object.hasOwn(pc,a)&&Object.hasOwn(pc,b)&&inside(p,ctx.parts[a])&&inside(q,ctx.parts[b]))
    check(['VERTICAL_DRIFT','DIAGONAL_CHANGE'].includes(kind)&&span[2].n&&(!span[0].n&&!span[1].n)===(kind==='VERTICAL_DRIFT'))
    return {kind,a,b,p,q,span,limit:pos(r.limit_mm,1e5)}
  })
  function unresolved(solution_status,info={}){
    return {status:solution_status==='NO_LINEAR_EQUILIBRIUM'?'FAIL':'INCOMPLETE',solution_status,compatibility_status:'NOT_RUN',
      racking_status:'NOT_RUN',contact_model_status:'NOT_RUN',load_path_status:'NOT_RUN',...info}
  }
  const empty=()=>Array(n).fill(zero)
  function basis(id,point){
    const {i,plane}=pc[id],r=sub(point,ctx.parts[id].center)
    return axes.map((axis,j)=>{
      const row=empty()
      row[i+j]=one
      cross(r,axis).forEach((v,l)=>row[i+3+l]=v)
      if(plane?.includes(j))row[i+6]=r[plane.find(k=>k!==j)].over(two)
      return row
    })
  }
  function response(c){
    if(Object.values(missing).some(a=>a.length))return unresolved('MISSING_SOURCED_STIFFNESS')
    const K=Array.from({length:n},empty),rhs=empty()
    for(const [key,{c:point,ids}] of Object.entries(ctx.joints)){
      const left=basis(ids[0],point),right=basis(ids[1],point)
      js[key].basis=left.map((v,i)=>sub(v,right[i]))
    }
    for(const [key,{c:point,id}] of Object.entries(ctx.supports))ss[key].basis=basis(id,point)
    for(const {basis:rows,k} of [...Object.values(js),...Object.values(ss)])rows.forEach((row,d)=>{
      if(!k[d].n)return
      row.forEach((a,i)=>{if(a.n)row.forEach((b,j)=>{if(b.n)K[i][j]=K[i][j].plus(k[d].times(a).times(b))})})
    })
    for(const {i,stiff} of Object.values(pc))if(stiff)K[i+6][i+6]=K[i+6][i+6].plus(stiff)
    for(const [id,loads] of Object.entries(c.external))for(const [pt,f] of loads)
      basis(id,pt).forEach((row,j)=>row.forEach((a,k)=>{if(a.n)rhs[k]=rhs[k].plus(a.times(f[j]))}))
    const {rank,status:solution,x}=solve(K.map((row,i)=>[...row,rhs[i]]),n)
    const info={rank,degrees_of_freedom:n,linear_solver_status:solution}
    if(!x)return unresolved(({UNDERDETERMINED:'UNRESTRAINED_LINEAR_MECHANISM',NO_EQUILIBRIUM_SOLUTION:'NO_LINEAR_EQUILIBRIUM'})[solution]??solution,info)
    let energy=zero
    function reactions(springs,map){
      return entries(springs,({k,limit,basis},key)=>{
        const d=basis.map(row=>dot(row,x))
        map[key]=k.map((v,i)=>v.times(d[i]).neg())
        energy=energy.minus(dot(d,map[key]))
        return {status:state(norm(d).cmp(limit.sq())<=0),relative_displacement_mm:wire(d),
          displacement_squared_mm2:norm(d).wire(),linear_range_limit_mm:limit.wire()}
      })
    }
    const slips=reactions(js,c.jf),supports=reactions(ss,c.sr)
    if(!bounded([...c.forces,...Object.values(c.jf),...Object.values(c.sr)].flat()))return unresolved('NUMERICAL_DOMAIN_LIMIT',info)
    for(const {i,stiff} of Object.values(pc))if(stiff)energy=energy.plus(stiff.times(x[i+6].sq()))
    const work=dot(rhs,x)
    check(!energy.cmp(work)&&energy.n>=0n,'energy identity mismatch')
    const path=ledger(ctx,c)
    check(path.equilibrium_status==='PASS','redistribution failed exact equilibrium')
    const displacement=(id,p)=>basis(id,p).map(row=>dot(row,x))
    const panels=entries(ctx.parts,(p,id)=>{
      const {i,stiff,G,limit,allow}=pc[id],t=x.slice(i,i+3),rot=x.slice(i+3,i+6),r2=norm(rot)
      let witness,d2
      for(let b=0;b<8;b++){
        const pt=p.o.map((a,j)=>b&(4>>j)?a.plus(p.s[j]):a)
        const value=norm(displacement(id,pt))
        if(!d2||value.cmp(d2)>=0){witness=pt;d2=value}
      }
      let shear={model:'RIGID_PANEL',status:'NOT_RUN'}
      if(stiff){
        const strain=x[i+6],stress=G.times(strain)
        shear={model:'UNIFORM_IN_PLANE_SHEAR',status:state(abs(strain).cmp(limit)<=0&&abs(stress).cmp(allow)<=0),
          engineering_shear_strain:strain.wire(),shear_stress_MPa:stress.wire(),strain_limit:limit.wire(),allowable_shear_MPa:allow.wire()}
      }
      return {status:state(shear.status!=='FAIL'&&r2.cmp(rotation.sq())<=0&&d2.cmp(corner.sq())<=0),shear,
        reference_center_mm:wire(p.center),translation_mm:wire(t),rotation_rad:wire(rot),rotation_squared_rad2:r2.wire(),
        max_corner_displacement_squared_mm2:d2.wire(),corner_witness_mm:wire(witness)}
    })
    const racking=entries(gauges,({kind,a,b,p,q,span,limit})=>{
      const d=sub(displacement(b,q),displacement(a,p)),projection=dot(span,d),drift=kind==='VERTICAL_DRIFT'
      const value=drift?norm(d.slice(0,2)):projection.sq().over(norm(span))
      return {kind,status:state(value.cmp(limit.sq())<=0),squared_change_mm2:value.wire(),limit_mm:limit.wire(),
        sign:drift?null:projection.n>0n?'EXTENSION':projection.n<0n?'CONTRACTION':'ZERO',relative_displacement_mm:wire(d)}
    })
    const small=aggregate([...Object.values(panels),...Object.values(slips),...Object.values(supports)].map(r=>r.status))
    const contact=state(Object.values(path.supports).every(r=>r.checks.compression_only==='PASS'&&r.checks.friction_cone==='PASS'))
    const applicable=state(small==='PASS'&&contact==='PASS')
    return {status:aggregate([small,status(racking),contact,path.status]),solution_status:'UNIQUE_LINEAR_SOLUTION',
      compatibility_status:'PASS',...info,small_motion_and_linear_range_status:small,racking_status:status(racking),contact_model_status:contact,
      linear_model_applicability_status:applicable,load_path_status:path.status,trial_response_only:applicable!=='PASS',
      strain_energy_N_mm:energy.over(two).wire(),external_work_at_final_displacement_N_mm:work.wire(),energy_identity_status:'PASS',
      panels,joint_slips:slips,support_displacements:supports,racking_gauges:racking,redistributed_load_path:path}
  }
  const cases=entries(ctx.cases,response)
  return {status:status(cases),scope:'LINEAR_SMALL_MOTION_PANEL_SHEAR_AND_BILATERAL_POINT_SPRINGS',missing_stiffness:missing,load_cases:cases,
    structural_qualification_status:'NOT_RUN',unassessed:['panel bending, normal strain, nonuniform shear and local/net-section failure',
      'rotational joint springs and nonlinear slip/contact','active-set floor uplift or sliding redistribution',
      'geometric stiffness, buckling and second-order response','time-dependent response, real restraints and physical load tests']}
}
export const structure={'mechanics.structural_load':load,'mechanics.structural_stiffness':stiffness}
