// Fixed open casework. The host owns every material, load, fit and process decision.
import {requireValue as check} from './dimensions.mjs'
import {compute} from './dispatch.mjs'
import {analyze} from './panel.mjs'
const short=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=38&&!/[\x00-\x1f<>\\/:]|token=|\.\./i.test(x)
const pos=x=>Number.isFinite(x)&&x>0&&x<=1e8
const axes=[[0,1,0],[0,0,1],[1,0,0]]
function section(poly,w,h){
  const shape=poly??[[0,0],[w,0],[w,h],[0,h]]
  check(Array.isArray(shape)&&shape.length>=3&&shape.length<=16&&shape.every(p=>Array.isArray(p)&&p.length===2&&
    p.every((x,i)=>Number.isFinite(x)&&x>=0&&x<=[w,h][i]&&Number(x.toFixed(3))===x)),'INVALID_SIDE_PROFILE')
  for(const [i,d] of [w,h].entries())check(Math.min(...shape.map(p=>p[i]))===0&&Math.max(...shape.map(p=>p[i]))===d,'PROFILE_EXTENTS')
  let twice=0,moment=0,floor=false
  for(const [i,[x,y]] of shape.entries()){
    const [u,v]=shape[(i+1)%shape.length],c=x*v-y*u
    if(!y&&!v&&Math.abs(x-u)===w)floor=true
    twice+=c
    moment+=c*(x+u)
  }
  check(floor&&Math.abs(twice)>1,'FLOOR_CONTACT_REQUIRED')
  return {shape,area:Math.abs(twice/2),center:moment/(3*twice)}
}
function inside([x,y],poly,margin){
  let count=0
  for(const [i,[u,v]] of poly.entries()){
    const [a,b]=poly[(i+1)%poly.length],dx=a-u,dy=b-v
    const r=Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy)))
    check(Math.hypot(x-u-r*dx,y-v-r*dy)>margin,'BORE_EDGE_CLEARANCE')
    if((v>y)!==(b>y)&&x<u+(y-v)*dx/dy)count++
  }
  check(count%2===1,'BORE_OUTSIDE_PROFILE')
}

export function casework(input,f){
  const {width_mm:w,height_mm:h,depth_mm:d,thickness_mm:t,material,load_N:load,elastic_modulus_MPa:E,
    density_kg_m3:density,deflection_limit_mm:limit}=input
  const words=['process','grain','finish','tool','bonding','fixture','inspection','failure','conditions','pinMaterial']
  check(f.scope==='OPEN_CASEWORK'&&/^[A-Z0-9-]{1,16}$/.test(f.code)&&/^\d{4}-\d\d-\d\d$/.test(f.date)&&
    new Date(f.date).toISOString().slice(0,10)===f.date&&words.every(k=>short(f[k]))&&short(material)&&
    ['stock','strength','hardware','stability'].every(k=>short(f.basis?.[k])),'PROCESS_PLAN_REQUIRED')
  check(input.sides===2&&input.top===true&&input.bottom===true&&input.back_mm===0&&input.band_mm===0&&
    Number.isInteger(input.dividers)&&input.dividers>=1&&input.dividers<=3&&d>=130&&d<=450&&w<=2400&&h<=2400&&
    t>=10&&t<=50&&w>2*t+100&&Object.keys(f.outlines??{}).every(k=>['S01','S02'].includes(k)&&Array.isArray(f.outlines[k])),'UNSUPPORTED_CASEWORK')
  const sizes=f.measured_stock??{}
  check(sizes&&typeof sizes==='object'&&!Array.isArray(sizes),'INVALID_MEASUREMENT')
  for(const [id,m] of Object.entries(sizes)){
    check(['S01','S02'].includes(id)&&m&&m.nominal_mm===t&&pos(m.actual_mm)&&m.actual_mm>=10&&m.actual_mm<=50&&
      m.actual_mm===+m.actual_mm.toFixed(3)&&short(m.batch)&&short(m.source)&&m.unit==='mm','INVALID_MEASUREMENT '+id)
  }
  const left=sizes.S01?.actual_mm??t,right=sizes.S02?.actual_mm??t
  const {pin_mm:pin,side_depth_mm:side,end_depth_mm:end,radial_mm:radial,bottom_mm:bottom,tol_mm:e,
    cut_tol_mm:cut,min_web_mm:web,push_N:push,friction,margin,allow_MPa:allow,end_rating_N:rating,rack_N:rack}=f
  check([w,d,h,t,load,E,density,limit,pin,side,end,radial,bottom,e,cut,web,push,friction,margin,allow,rating,rack].every(pos)
    &&[w,d,h,t,pin,side,end,radial,bottom,e,cut,web].every(x=>Number(x.toFixed(3))===x)
    &&margin>=1&&friction<=1&&cut<1&&e<1&&radial>=3*e&&bottom>3*e&&side>2*e&&end>2*e&&
    side+bottom+e+web+cut<Math.min(left,right)&&2*(end+bottom+e)+web+cut<w-left-right&&Array.isArray(f.stock_mm)&&f.stock_mm.length===2&&f.stock_mm.every(pos),
    'CASEWORK_LIMITS')
  check(end+bottom<72,'SECTION_OVERFLOW')
  if(f.levels_mm!==undefined)check(Array.isArray(f.levels_mm)&&f.levels_mm.every(pos),'INVALID_DIVIDER_LEVELS')
  const {ir,bindings,checks}=analyze(input,compute,false,f.levels_mm,sizes)
  const parts={},connections={},contacts=[],boards=[],operations=[],tests=checks.filter(c=>c.status==='FAIL')
  // Only replace known provisional checks with the scoped evaluations below.
  const covered=new Set(['interface_variation','stock_match','features_exportable','installation_route',
    'inspection_plan','fit_limits','fitting_qualification','stability','stock_specification'])
  for(const c of checks)if(c.status==='INCOMPLETE')check(covered.has(c.metric),'UNRESOLVED_PANEL_CHECK')
  check(ir.clear_height_mm>2*cut&&ir.layouts.every(l=>l.report),'NO_CLEAR_SPACE')
  const span=w-left-right,diameter=pin+2*radial
  check((t-cut)/2>(diameter+e)/2+e+web,'BORE_EDGE_CLEARANCE')
  for(const p of Object.values(ir.parts)){
    const {id,role,finished_mm:[length,depth,thick]}=p
    const upright=role==='support',outline=f.outlines?.[id]
    const profile=section(outline,d,length)
    const size_mm=upright?[d,h,thick]:[d,t,span]
    const origin_mm=Object.values(p.origin_mm)
    parts[id]={id,role,material,process:f.process,origin_mm,axes,size_mm,profile:outline?
      {type:'polygon',points_mm:profile.shape}:{type:'box'}}
    check(length+cut<=f.stock_mm[0]&&depth+cut<=f.stock_mm[1],'STOCK_TOO_SMALL')
    boards.push({id,role,origin_mm,finish:[length,depth,thick],blank:p.blank_mm,...profile,bores:[]})
    operations.push({id:'CUT.'+id,part_ids:[id],kind:'CUT',values:{material,shape:profile.shape,thick,process:f.process,grain:f.grain,cut}})
  }
  const pins=[]
  for(const c of Object.values(ir.connections)){
    const s=c.parts.find(id=>id.startsWith('S')),b=c.parts.find(id=>id.startsWith('H'))
    check(s&&b&&c.normal_axis==='x'&&c.fittings.length===2,'UNSUPPORTED_CONTACT')
    const left=s==='S01'
    for(const [n,fit] of c.fittings.entries()){
      const id='J'+b.slice(1)+(left?'L':'R')+(n?'B':'A')
      const [,y,z]=fit.point_mm
      check(Math.abs(z-parts[b].origin_mm[2]-t/2)<1e-6,'MISALIGNED_BORE')
      inside([y,z],boards.find(q=>q.id===s).shape,(diameter+e)/2+e+web+cut)
      check(Math.min(y,d-y)>(diameter+e)/2+web+cut+e,'BORE_EDGE_CLEARANCE')
      const joint=connections[id]={id,method:'dowel',parts:[b,s],faces:left?['z_min','z_max']:['z_max','z_min'],anchor_mm:[y,t/2],diameter_mm:pin,
        material:f.pinMaterial,engagement_mm:[end,side],tolerance_mm:e,position_error_mm:[e,e],
        side_gap_mm:radial,bottom_gap_mm:bottom,preinstall:{part:b,exposed_mm:side,limit:{
          min_depth_mm:(side+bottom-e).toFixed(3),max_exposure_mm:(side+e).toFixed(3),allowed_mm:'0'}}}
      pins.push({id,b,s,y,z})
      operations.push({id:'FIT.'+id,kind:'DOWEL',part_ids:[b,s,'Pin_'+id],values:{joint:id,spec:joint,point:fit.point_mm}})
    }
    if(!f.outlines?.[s])contacts.push({a:b,b:s,area_mm2:d*t-2*Math.PI*(diameter/2)**2})
  }
  check(pins.length===4*(input.dividers+2),'MISSING_JOINT')
  return {job:{parts,connections,contacts},ir,bindings,operations,tests,boards,pins}
}

export function evaluateCasework(stage,input,f,cad){
  const {boards,pins,tests,ir,operations,bindings}=stage
  const {thickness_mm:t,width_mm:w,height_mm:h,depth_mm:d,load_N:load,elastic_modulus_MPa:E,density_kg_m3:density,deflection_limit_mm:limit}=input
  const {tol_mm:e,cut_tol_mm:cut,margin,push_N:push}=f
  const test=(metric,target,value,bound)=>{
    check(Number.isFinite(value)&&Number.isFinite(bound),'INVALID_CASEWORK_CHECK')
    tests.push({metric,target,value,limit:bound,status:value<=bound?'WITHIN_ASSUMPTIONS':'FAIL'})
  }
  const {report,measurements}=cad.result
  check(report.members.length===boards.length+pins.length&&report.interfaces.length===pins.length&&
    report.interfaces.every(j=>j.axial?.status==='PASS'&&j.contact_mm2>0),'UNVERIFIED_INTERFACES')
  let weight=0,leverX=0,leverY=0
  for(const b of boards){
    const {id,finish:[length,depth,thick]}=b,side=b.role==='support',p=cad.parts[id]
    const [x,,z]=p.origin_mm
    const box=[x,0,z,x+(side?thick:length),d,z+(side?h:t)]
    check(measurements[id].bounds_mm.every((v,i)=>Math.abs(v-box[i])<.01),'GEOMETRY_ENVELOPE_MISMATCH')
    let removed=0
    for(const op of p.machining){
      const j=pins.find(k=>k.id===op.joint)
      const [u,v]=op.center_mm
      check(u===j.y&&Math.abs(v-(side?j.z:t/2))<1e-6&&op.kind==='hole','HOLE_ALIGNMENT')
      const b0={id:j.id,face:op.face==='z_min'?'X-':'X+',u,v,depth:op.depth_mm,dia:op.diameter_mm,mate:side?j.b:j.s}
      for(const a of b.bores)if(a.face===b0.face)
        check(Math.hypot(u-a.u,v-a.v)>b0.dia+3*e+f.min_web_mm,'OVERLAPPING_BORES')
      b.bores.push(b0)
      removed+=Math.PI*(b0.dia/2)**2*b0.depth
      operations.push({id:'DRILL.'+id+'.'+j.id,part_ids:[id],kind:'BORE',values:{joint:j.id,...b0,tolerance:e}})
    }
    const gross=b.area*thick
    const actual=measurements[id].volume_mm3
    check(Math.abs(gross-removed-actual)<=Math.max(1e-6,actual*1e-7),'BORE_VOLUME_MISMATCH')
    b.mass_kg=actual*density/1e9
    const factor=density*9.80665/1e9
    weight+=actual*factor
    // Ignore dowels and payload as restoring weight. Bound the loss from holes at the far edge.
    leverX+=(gross*Math.min(x+(side?thick:length)/2,w-x-(side?thick:length)/2)-removed*w)*factor
    leverY+=(gross*Math.min(b.center,d-b.center)-removed*d)*factor
    if(!side){
      const span=length+cut,depthNet=depth-cut,thickness=thick-cut
      const force=load+(length+cut)*(depth+cut)*(thick+cut)*factor
      const args={span_mm:span,depth_mm:depthNet,thickness_mm:thickness,total_load_N:force,elastic_modulus_MPa:E}
      const r=compute('engineering.shelf_beam',args)
      bindings.push({target:id,algorithm:r.algorithm,input_sha256:r.input_sha256,result_sha256:r.result_sha256})
      b.beam={...args,deflection:r.result.max_deflection_mm,stress:3*force*span/(4*depthNet*thickness**2)}
      test('DEFLECTION_MM',id,b.beam.deflection,limit)
      test('BENDING_MPA',id,b.beam.stress*margin,f.allow_MPa)
      test('END_REACTION_N',id,force*margin/2,f.end_rating_N)
      ir.loads[id]={inputs:args,nominal_span_mm:length,result:r.result}
    }
  }
  test('TIP_N_MM','project',push*(h+cut)*margin,Math.min(leverX,leverY))
  test('SLIDE_N','project',push*margin,f.friction*weight)
  test('RACK_N','project',push*margin,f.rack_N)
  const limits=tests.filter(t=>t.status==='FAIL')
  const hardware=stage.job.connections
  for(const p of pins){
    const fit=report.interfaces.find(v=>v.id===p.id)
    p.contact=fit.contact_mm2
    p.axial=fit.axial
  }
  operations.push({id:'ASSEMBLE',kind:'ASSEMBLE',part_ids:Object.keys(cad.parts),values:{fixture:f.fixture,bonding:f.bonding,finish:f.finish}},
    {id:'INSPECT',kind:'INSPECT',part_ids:Object.keys(cad.parts),values:{inspection:f.inspection,tool:f.tool,tests}})
  for(const b of boards)Object.assign(ir.parts[b.id],{profile:cad.parts[b.id].profile,bores:b.bores})
  ir.hardware=Object.fromEntries(pins.map(({id,b,s})=>[id,{part:'Pin_'+id,parts:[b,s],quantity:1,material:f.pinMaterial}]))
  ir.connections=hardware
  ir.operations=operations
  ir.criteria=tests
  ir.engineering_status=limits.length?'FAIL':'WITHIN_ASSUMPTIONS'
  const drawing={boards,pins,tests,weight,openings:ir.openings_mm??Array(input.dividers+1).fill(ir.clear_height_mm),opening:ir.clear_height_mm,plan:f,input}
  return {drawing,blockers:limits}
}
