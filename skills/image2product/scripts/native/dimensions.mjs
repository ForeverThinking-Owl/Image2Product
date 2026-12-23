export function requireValue(ok,detail='invalid input'){
  if(!ok)throw Error(detail)
}
export function exact(v,fields){
  requireValue(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===fields.length&&
    fields.every(k=>Object.hasOwn(v,k)),'fields must match contract')
}
export function range(x,lo=1e-6,hi=1e5){
  requireValue(Number.isFinite(x)&&x>=lo&&x<=hi,'outside numeric domain')
  return x
}
export const integer=(x,lo,hi)=>{requireValue(Number.isInteger(x),'integer required');return range(x,lo,hi)}
const scale=10n**24n
const limit=1000000000n*scale
export function mm(v){
  requireValue(typeof v==='string'&&/^-?\d{1,12}(?:\.\d{1,24})?$/.test(v),'bounded decimal millimetre string required')
  const [a,b='']=v.split('.')
  const n=BigInt(a+b.padEnd(24,'0'))
  requireValue(n>=-limit&&n<=limit,'dimension outside linear chain range')
  return n
}
function decimal(n){
  const s=(n<0n?-n:n).toString().padStart(25,'0')
  return (n<0n?'-':'')+s.slice(0,-24)+(s.slice(-24)==='0'.repeat(24)?'':'.'+s.slice(-24).replace(/0+$/,''))
}

// Exact integer arithmetic at the public 24-place limit. Equal labels are not evidence of shared error.
export function chain({terms}){
  requireValue(Array.isArray(terms)&&terms.length>=1&&terms.length<=128,'expected 1..128 terms')
  const groups=new Map()
  let unknown=false
  for(const term of terms){
    const {variable_id:id,correlation,coefficient}=term
    exact(term,['lower_mm','upper_mm','coefficient',...(id===undefined?[]:['variable_id']),
      ...(correlation===undefined?[]:['correlation'])])
    const lo=mm(term.lower_mm),hi=mm(term.upper_mm)
    requireValue(lo<=hi&&integer(coefficient,-100,100)!==0,'invalid interval or coefficient')
    requireValue(id===undefined||typeof id==='string'&&/^[\w.-]{1,64}$/.test(id),'invalid variable id')
    requireValue(correlation===undefined||['shared','independent','unknown'].includes(correlation),'invalid correlation')
    requireValue(correlation!=='shared'||id!==undefined,'shared variable id required')
    unknown ||= correlation==='unknown'
    const key=correlation==='shared'?id:Symbol()
    const row=groups.get(key)??{lo,hi,k:0n}
    requireValue(row.lo===lo&&row.hi===hi,'inconsistent shared bounds')
    row.k+=BigInt(coefficient)
    groups.set(key,row)
  }
  let low=0n,high=0n
  for(const {lo,hi,k} of groups.values()){
    low+=k*(k<0?hi:lo)
    high+=k*(k<0?lo:hi)
  }
  return {lower_mm:decimal(low),upper_mm:decimal(high),method:'EXACT_DECIMAL_WORST_CASE_LINEAR',units:'mm',
    ...(unknown?{status:'INCOMPLETE',reason:'UNKNOWN_CORRELATION'}:{})}
}
export function closure({exposure,depth,allowed_mm}){
  const [nominal,max]=exposure.map(mm),[hole,min]=depth.map(mm),allowed=mm(allowed_mm)
  requireValue(exposure.length===2&&depth.length===2&&max>=nominal&&nominal>0n&&hole>=min&&min>0n&&allowed>=0n)
  const gap=max>min?max-min:0n
  return {nominal_mm:decimal(hole-nominal),worst_mm:decimal(min-max),gap_mm:decimal(gap),
    excess_mm:decimal(gap>allowed?gap-allowed:0n),status:gap>allowed?'FAIL':'PASS'}
}

// Convert finite decimal inputs to a common integer scale before comparing fit limits.
export function scaled(values){
  const pairs=values.map(x=>{
    range(x,-1e14,1e14)
    const [s,exp='0']=String(x).split('e'),[whole,fraction='']=s.split('.')
    return [BigInt(whole+fraction),Number(exp)-fraction.length]
  })
  const e=Math.min(0,...pairs.map(p=>p[1]))
  return {ticks:pairs.map(([n,p])=>n*10n**BigInt(p-e)),number:n=>Number(n.toString()+'e'+e)}
}
function envelope({first,second,limits_mm,forces_N:f,capacity_N:c}){
  const fit={fit:'INCOMPLETE',fit_margin_mm:null,difference_mm:null}
  if([first,second,limits_mm].some(x=>x!==null)){
    const inputs=[]
    for(const x of [first,second]){
      exact(x,['nominal_mm','plus_minus_mm'])
      inputs.push(range(x.nominal_mm,1e-9,1e9),range(x.plus_minus_mm,0,1e9))
      requireValue(x.nominal_mm>x.plus_minus_mm)
    }
    requireValue(Array.isArray(limits_mm)&&limits_mm.length===2&&limits_mm[0]<=limits_mm[1])
    const {ticks:[a,b,d,e,l,h],number}=scaled([...inputs,...limits_mm.map(x=>range(x,-1e9,1e9))])
    const min=a-b-d-e,max=a+b-d+e
    fit.difference_mm=[number(min),number(max)]
    fit.fit_margin_mm=number(min-l<h-max?min-l:h-max)
    fit.fit=min>=l&&max<=h?'PASS':'FAIL'
  }
  requireValue(Array.isArray(f)&&f.length<=64)
  const {ticks:[capacity,...forces],number}=scaled([c===null?0:range(c,1e-9,1e9),...f.map(x=>range(x,1e-9,1e9))])
  const demand=forces.reduce((a,b)=>a+b,0n)
  return {...fit,demand_N:f.length?number(demand):null,reserve_N:c!==null&&f.length?number(capacity-demand):null,
    load:!f.length||c===null?'INCOMPLETE':capacity>=demand?'PASS':'FAIL'}
}
export const dimensions={
  'tolerance.linear_chain':chain,
  'engineering.interface_envelope':envelope,
  'geometry.even_openings':p=>{
    const span=range(p.span_mm),used=range(p.thickness_mm)*integer(p.divider_count,0,50)
    requireValue(span>used,'dividers consume available span')
    return {value_mm:(span-used)/(1+p.divider_count)}
  },
  'geometry.centered_row':p=>{
    const pitch=range(p.pitch_mm),n=integer(p.count,1,1000),first=(range(p.span_mm)-(n-1)*pitch)/2
    requireValue(first>=0,'hole row does not fit span')
    return {positions_mm:Array.from({length:n},(_,i)=>first+i*pitch)}
  },
  'geometry.rounded_sweep':p=>{
    const x=range(p.x_mm,0),y=range(p.y_mm,0),r=range(p.radius_mm,0),end=range(p.end_deg,0,90)*Math.PI/180
    const peak=Math.atan2(x,y),endpoint=(p.end_deg===90?x:x*Math.sin(end)+y*Math.cos(end))+r
    return {endpoint_mm:endpoint,maximum_mm:peak<end?Math.hypot(x,y)+r:endpoint,peak_deg:peak<end?peak*180/Math.PI:p.end_deg}
  },
  'manufacturing.panel_blank':p=>{
    const b=p.bands
    exact(b,['uMin','uMax','vMin','vMax'])
    for(const n of Object.values(b))range(n,0,20)
    const u=range(p.finished_u_mm)-(b.uMin+b.uMax),v=range(p.finished_v_mm)-(b.vMin+b.vMax)
    requireValue(u>0&&v>0,'edge bands consume panel')
    return {blank_u_mm:u,blank_v_mm:v,authority:'CALCULATED',
      assumption:'finished size includes additive bands, no trimming allowance; actual process profile required'}
  },
  'manufacturing.panel_metrics':p=>{
    const u=range(p.u_mm),v=range(p.v_mm),volume=u*v*range(p.thickness_mm)
    return {authority:'CALCULATED',face_area_mm2:u*v,perimeter_mm:2*(u+v),volume_mm3:volume,
      mass_kg:volume*range(p.density_kg_m3)*1e-9,
      note:'Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging.'}
  },
  'engineering.beam_sizing_ratios':p=>{
    const r=range(p.deflection_mm,1e-100,1e100)/range(p.limit_mm,1e-100,1e100)
    return {depth_factor:r,thickness_factor:Math.cbrt(r),span_factor:Math.cbrt(1/r)}
  },
  'engineering.shelf_beam':p=>{
    const s=range(p.span_mm),h=range(p.thickness_mm),I=range(p.depth_mm)*h**3/12
    const q=range(p.total_load_N,0,Infinity)/s,E=range(p.elastic_modulus_MPa,Number.MIN_VALUE,Infinity)
    return {second_moment_mm4:I,uniform_load_N_per_mm:q,max_deflection_mm:5*q*s**4/(384*E*I),
      max_bending_stress_MPa:(q*s**2/8)*(h/2)/I,authority:'ENGINEERING_ESTIMATE',release:'NONE',
      assumptions:['simply supported','uniform total load including relevant self-weight','linear elastic beam bending',
        'effective modulus along span','no creep/shear/joint failure']}
  }
}
