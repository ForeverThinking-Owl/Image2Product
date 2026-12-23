import {exact,requireValue as check,mm} from './dimensions.mjs'

// Rational values stay exact through the decision. Decimal conversion is for display only.
export {Fraction,Q,input,vector,wire,sum,hull,beam,rows}
class Fraction {
  constructor(n,d=1n){
    check(d!==0n,'zero denominator')
    let x=n<0n?-n:n,y=d<0n?-d:d
    while(y)[x,y]=[y,x%y]
    this.n=n/(d<0n?-x:x)
    this.d=(d<0n?-d:d)/x
  }
  plus(b){return new Fraction(this.n*b.d+b.n*this.d,this.d*b.d)}
  minus(b){return this.plus(b.neg())}
  neg(){return new Fraction(-this.n,this.d)}
  times(b){return new Fraction(this.n*b.n,this.d*b.d)}
  over(b){return new Fraction(this.n*b.d,this.d*b.n)}
  sq(){return this.times(this)}
  cmp(b){const k=this.n*b.d-b.n*this.d;return k>0n?1:k<0n?-1:0}
  num(){return Number(this.n)/Number(this.d)}
  wire(){return this.d===1n?String(this.n):this.n+'/'+this.d}
}
const Q=n=>new Fraction(BigInt(n))
const input=(v,lo=0,hi=1e9,positive=false)=>{
  const a=new Fraction(mm(v),10n**24n)
  check(a.cmp(Q(lo))>=0&&a.cmp(Q(hi))<=0&&(!positive||a.n>0n),'structural scalar outside domain')
  return a
}
const pass=x=>x?'PASS':'FAIL'
function beam(data){
  const dim=k=>input(data[k],0,100000,true)
  const L=dim('span_mm'),b=dim('width_mm'),h=dim('thickness_mm'),W=data.total_load_N instanceof Fraction?data.total_load_N:input(data.total_load_N)
  const prop=k=>input(data[k],0,1e9,true)
  const E=prop('elastic_modulus_MPa'),G=prop('shear_modulus_MPa'),k=prop('shear_correction_factor')
  const min=prop('min_span_to_thickness'),max=prop('max_deflection_to_span')
  check(k.cmp(Q(1))<=0&&min.cmp(Q(10))>=0&&max.times(Q(50)).cmp(Q(1))<=0,'invalid beam model bounds')
  const Z=b.times(h.sq()).over(Q(6)),I=Z.times(h).over(Q(2)),V=W.over(Q(2)),M=W.times(L).over(Q(8))
  const bending=M.over(Z),shear=Q(3).times(V).over(Q(2).times(b).times(h))
  const db=Q(5).times(W).times(L.sq()).times(L).over(Q(384).times(E).times(I))
  const ds=W.times(L).over(Q(8).times(k).times(G).times(b).times(h)),delta=db.plus(ds)
  const applicable=L.over(h).cmp(min)>=0&&delta.over(L).cmp(max)<=0
  const checks={bending:pass(bending.cmp(prop('allowable_bending_MPa'))<=0),shear:pass(shear.cmp(prop('allowable_shear_MPa'))<=0),
    deflection:pass(delta.cmp(prop('max_deflection_mm'))<=0)}
  return {checks,status:applicable?pass(!Object.values(checks).includes('FAIL')):'INCOMPLETE',
    model_applicability_status:applicable?'PASS':'INCOMPLETE',total_vertical_load_N:W.wire(),reaction_each_N:V.wire(),
    second_moment_mm4:I.wire(),section_modulus_mm3:Z.wire(),max_moment_N_mm:M.wire(),max_shear_N:V.wire(),
    gross_bending_MPa:bending.wire(),gross_shear_MPa:shear.wire(),elastic_bending_deflection_mm:db.wire(),
    elastic_shear_deflection_mm:ds.wire(),elastic_total_deflection_mm:delta.wire(),span_to_thickness:L.over(h).wire(),
    deflection_to_span:delta.over(L).wire(),scope:'SIMPLY_SUPPORTED_FULL_SPAN_UDL_GROSS_SECTION_BENDING_AND_SHEAR_DEFLECTION'}
}
const wire=v=>v.map(x=>x.wire())
const sum=items=>items.reduce((s,x)=>s.plus(x),Q(0))
const vector=(v,limit=200000)=>{
  check(Array.isArray(v)&&v.length===3,'three coordinates required')
  return v.map(x=>input(x,-limit,limit))
}
function rows(list,fields,low,high){
  check(Array.isArray(list)&&list.length>=low&&list.length<=high,'invalid row count')
  const seen=new Set()
  for(const row of list){
    exact(row,['id',...fields])
    check(typeof row.id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_:.\-]{0,119}$/.test(row.id)&&!seen.has(row.id),'invalid identifier')
    seen.add(row.id)
  }
  return list
}
function hull(points){
  const cross=(a,b,c)=>b[0].minus(a[0]).times(c[1].minus(a[1])).minus(b[1].minus(a[1]).times(c[0].minus(a[0])))
  function half(items){
    const chain=[]
    for(const p of items){
      while(chain.length>1&&cross(chain.at(-2),chain.at(-1),p).n<=0n)chain.pop()
      chain.push(p)
    }
    return chain.slice(0,-1)
  }
  points.sort((a,b)=>a[0].cmp(b[0])||a[1].cmp(b[1]))
  const polygon=[...half(points),...half(points.reverse())]
  check(polygon.length>=3,'degenerate support polygon')
  return polygon
}
function equilibrium(p,slide){
  const g=input(p.gravity_m_s2,0,100,true),margin=input(p.min_tipping_margin_mm,0,100000,true)
  const mu=slide&&p.friction_coefficient!==null?input(p.friction_coefficient,0,10):null
  const masses=rows(p.bodies,['mass_kg','center_of_mass_mm'],1,64).map(b=>{
    const c=vector(b.center_of_mass_mm)
    check(c[2].n>=0n)
    return {m:input(b.mass_kg,0,1e6,true),c}
  })
  const total=sum(masses.map(r=>r.m)),coords=[0,1,2]
  const center=coords.map(i=>sum(masses.map(r=>r.m.times(r.c[i]))).over(total))
  const known=k=>p.bodies.some(b=>b.id===k)
  const seen=new Set()
  const polygon=hull(rows(p.supports,['part_id','point_mm'],3,64).map(s=>{
    const pt=vector(s.point_mm),key=wire(pt).join(',')
    check(known(s.part_id)&&pt[2].n===0n&&!seen.has(key),'distinct supports at Z zero required')
    seen.add(key)
    return pt.slice(0,2)
  }))
  const cases={}
  for(const load of rows(p.load_cases,['point_loads'],1,8)){
    const forces=[[center,[Q(0),Q(0),total.times(g).neg()]]]
    for(const r of rows(load.point_loads,['part_id','point_mm','force_N'],0,32)){
      const xyz=vector(r.point_mm)
      check(known(r.part_id)&&xyz[2].n>=0n)
      forces.push([xyz,vector(r.force_N,1e9)])
    }
    const F=coords.map(i=>sum(forces.map(([,f])=>f[i])))
    const M=coords.map(i=>{
      const j=(i+1)%3,k=(i+2)%3
      return sum(forces.map(([a,f])=>a[j].times(f[k]).minus(a[k].times(f[j]))))
    })
    const weight=F[2].neg()
    const cop=weight.n>0n?[M[1].over(weight),M[0].neg().over(weight)]:null
    let critical=null,distance=null,ok=!!cop,outside=false
    if(cop)for(const [i,a] of polygon.entries()){
      const b=polygon[(i+1)%polygon.length],dx=b[0].minus(a[0]),dy=b[1].minus(a[1])
      const signed=dx.times(cop[1].minus(a[1])).minus(dy.times(cop[0].minus(a[0])))
      const sq=signed.sq().over(dx.sq().plus(dy.sq()))
      const d=Math.sqrt(sq.num())*(signed.n<0n?-1:1)
      if(signed.n<0n)outside=true
      if(signed.n<=0n||sq.cmp(margin.sq())<0)ok=false
      if(distance===null||d<distance){distance=d;critical=[wire(a),wire(b)]}
    }
    const r={status:pass(ok),resultant_N:wire(F),moment_N_mm:wire(M),center_of_pressure_mm:cop&&wire(cop),
      minimum_edge_distance_mm:distance,critical_edge_mm:critical,
      reason:!cop?'NO_DOWNWARD_RESULTANT':outside?'OUTSIDE_SUPPORT':ok?'MARGIN_MET':'INSUFFICIENT_MARGIN'}
    if(slide){
      r.tipping=r.status
      r.sliding='INCOMPLETE'
      if(mu){
        const capacity=mu.times(cop?weight:Q(0))
        r.sliding=pass(cop&&F[0].sq().plus(F[1].sq()).cmp(capacity.sq())<=0)
        r.sliding_reserve_N=capacity.num()-Math.hypot(F[0].num(),F[1].num())
      }
      r.status=!ok||r.sliding==='FAIL'?'FAIL':mu?'WITHIN_ASSUMPTIONS':'INCOMPLETE'
    }
    cases[load.id]=r
  }
  return {status:Object.values(cases).some(r=>r.status==='FAIL')?'FAIL':slide?mu?'WITHIN_ASSUMPTIONS':'INCOMPLETE':'PASS',
    load_cases:cases,total_mass_kg:total.wire(),center_of_mass_mm:wire(center),support_polygon_mm:polygon.map(wire),
    min_tipping_margin_mm:p.min_tipping_margin_mm,scope:slide?'STATIC_TIPPING_AND_TRANSLATION':'STATIC_TIPPING_ONLY',
    ...(slide?{production_release:'NONE'}:{})}
}
function vertical(data){
  const origin=vector(data.origin_mm),size=vector(data.size_mm)
  check(size.every(v=>v.n>0n&&v.cmp(Q(100000))<=0))
  const [b,d,H]=size,A=b.times(d),cx=origin[0].plus(b.over(Q(2))),cy=origin[1].plus(d.over(Q(2)))
  const abs=x=>x.n<0n?x.neg():x,positive=x=>x.n<0n?Q(0):x
  const aggregate=values=>values.includes('FAIL')?'FAIL':values.includes('INCOMPLETE')?'INCOMPLETE':'PASS'
  let denominator=1n
  function force(x){
    const value=typeof x==='string'&&/^-?\d{1,192}\/[1-9]\d{0,190}$/.test(x)?
      new Fraction(...x.split('/').map(BigInt)):input(x,-1e9)
    denominator=new Fraction(denominator,value.d).n*value.d
    check(abs(value).cmp(Q(1e9))<=0&&denominator<=10n**160n,'force outside rational domain')
    return value
  }
  const W=force(data.uniform_self_weight_N)
  check(W.n>=0n&&Array.isArray(data.point_forces)&&data.point_forces.length<=704)
  exact(data.properties,['elastic_modulus_MPa','allowable_compression_MPa','allowable_tension_MPa',
    'elastic_compression_limit_MPa','elastic_tension_limit_MPa','effective_length_x_mm','effective_length_y_mm',
    'buckling_safety_factor','max_abs_axial_change_mm'])
  const p=Object.fromEntries(Object.entries(data.properties).map(([k,v])=>[k,input(v,0,k.startsWith('effective_length_')?2e5:1e9,true)]))
  check(p.buckling_safety_factor.cmp(Q(1))>=0&&p.allowable_compression_MPa.cmp(p.elastic_compression_limit_MPa)<=0&&
    p.allowable_tension_MPa.cmp(p.elastic_tension_limit_MPa)<=0,'invalid elastic basis')
  const events=new Map(),zero=()=>[Q(0),Q(0),Q(0)]
  const station=z=>{
    const k=z.wire()
    if(!events.has(k))events.set(k,{z,f:zero()})
    return events.get(k)
  }
  station(Q(0))
  station(H)
  let remaining=zero(),inclined=false
  for(const row of data.point_forces){
    exact(row,['point_mm','force_N'])
    const pos=vector(row.point_mm)
    check(pos.every((x,i)=>x.cmp(origin[i])>=0&&x.cmp(origin[i].plus(size[i]))<=0))
    check(Array.isArray(row.force_N)&&row.force_N.length===3)
    const [fx,fy,q]=row.force_N.map(force)
    if(fx.n||fy.n)inclined=true
    const e=station(pos[2].minus(origin[2]))
    const v=[q,pos[1].minus(cy).times(q),cx.minus(pos[0]).times(q)]
    e.f=e.f.map((x,i)=>x.plus(v[i]))
    remaining=remaining.map((x,i)=>x.plus(v[i]))
  }
  const out={status:'INCOMPLETE',scope:'GROSS_VERTICAL_MEMBER_SECTION_AND_IDEAL_EULER_SCREEN',
    normal_stress_status:'NOT_RUN',axial_change_status:'NOT_RUN',euler_reference_status:'NOT_RUN',
    combined_stability_status:'NOT_RUN',structural_qualification_status:'NOT_RUN'}
  if(inclined)return {...out,reason:'NONVERTICAL_FORCE_MODEL_NOT_SUPPORTED'}
  const residual=[remaining[0].minus(W),...remaining.slice(1)]
  out.vertical_equilibrium_residual={force_N:residual[0].wire(),moment_x_N_mm:residual[1].wire(),moment_y_N_mm:residual[2].wire()}
  if(residual.some(x=>x.n))return {...out,status:'FAIL',reason:'VERTICAL_FORCE_OR_MOMENT_IMBALANCE'}
  const Zx=A.times(d).over(Q(6)),Zy=A.times(b).over(Q(6)),peaks={}
  function section(z,side){
    const N=W.times(H.minus(z)).over(H).minus(remaining[0])
    const bend=abs(remaining[1]).over(Zx).plus(abs(remaining[2]).over(Zy))
    const values={compression_N:positive(N),tension_N:positive(N.neg()),compression_MPa:positive(N.over(A).plus(bend)),
      tension_MPa:positive(N.neg().over(A).plus(bend)),bending_MPa:bend}
    for(const [k,v] of Object.entries(values))if(!peaks[k]||v.cmp(peaks[k].v)>0)peaks[k]={v,z,side}
    return N
  }
  let integral=Q(0),previous
  for(const {z,f} of [...events.values()].sort((a,b)=>a.z.cmp(b.z))){
    const below=section(z,'BELOW_POINT_FORCES')
    if(previous)integral=integral.plus(previous.n.plus(below).times(z.minus(previous.z)).over(Q(2)))
    remaining=remaining.map((v,i)=>v.minus(f[i]))
    previous={z,n:section(z,'ABOVE_POINT_FORCES')}
  }
  const N=peaks.compression_N.v,E=p.elastic_modulus_MPa
  const stress=pass(peaks.compression_MPa.v.cmp(p.allowable_compression_MPa)<=0&&peaks.tension_MPa.v.cmp(p.allowable_tension_MPa)<=0)
  const shortening=integral.over(A.times(E))
  const change=stress!=='PASS'?'INCOMPLETE':pass(abs(shortening).cmp(p.max_abs_axial_change_mm)<=0)
  const axes={},demand=N.times(p.buckling_safety_factor)
  for(const [axis,I] of [['x',Zx.times(d).over(Q(2))],['y',Zy.times(b).over(Q(2))]]){
    const L=p['effective_length_'+axis+'_mm'],q=E.times(I).over(L.sq())
    const [lo,hi]=[3141592653589793238462643383279n,3141592653589793238462643383280n].map(n=>new Fraction(n,10n**30n).sq().times(q))
    const elastic=hi.over(A).cmp(p.elastic_compression_limit_MPa)<=0
    const status=!N.n?'NOT_APPLICABLE':!elastic?'INCOMPLETE':demand.cmp(lo)<=0?'PASS':demand.cmp(hi)>0?'FAIL':'INCOMPLETE'
    axes[axis]={status,second_moment_mm4:I.wire(),effective_length_mm:L.wire(),slenderness_squared:L.sq().times(A).over(I).wire(),
      critical_load_lower_N:lo.wire(),critical_load_upper_N:hi.wire(),elastic_reference_applicable:elastic,factored_peak_compression_N:demand.wire()}
  }
  const euler=N.n?aggregate(Object.values(axes).map(a=>a.status)):'NOT_APPLICABLE'
  const combined=N.n&&peaks.bending_MPa.v.n?'INCOMPLETE':euler
  return {...out,status:aggregate([stress,change,euler,combined]),normal_stress_status:stress,axial_change_status:change,
    euler_reference_status:euler,combined_stability_status:combined,area_mm2:A.wire(),section_moduli_mm3:{x:Zx.wire(),y:Zy.wire()},
    section_station_count:events.size,first_order_signed_end_shortening_mm:shortening.wire(),euler_axes:axes,
    peaks:Object.fromEntries(Object.entries(peaks).map(([k,{v,z,side}])=>[k,{value:v.wire(),station_mm_from_bottom:z.wire(),side}])),
    unassessed:['net-section and local bearing','plate/local buckling','second-order eccentric compression','racking and restraint stiffness','creep, fatigue and physical load tests']}
}
export const mechanics={'mechanics.vertical_strength':vertical,'mechanics.beam':beam,'mechanics.rigid_stability':p=>equilibrium(p,false),
  'engineering.floor_equilibrium':p=>equilibrium(p,true)}
