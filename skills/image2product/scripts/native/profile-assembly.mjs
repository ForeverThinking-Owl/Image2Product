// Orthogonal panels with arbitrary closed outlines. Positions and drills are world millimetres.
import {requireValue as check} from './dimensions.mjs'
import {insertionPlan} from './profile-plan.mjs'
import {compute} from './dispatch.mjs'
const axes=[[1,0,0],[0,1,0],[0,0,1]]
const key=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,9}$/.test(s)&&!Object.hasOwn(Object.prototype,s)
const pos=n=>Number.isFinite(n)&&n>0&&n<=10000
const mm=x=>Number.isFinite(x)&&Math.abs(x)<=10000&&x===+x.toFixed(3)
const round=x=>+x.toFixed(6)
const word=s=>typeof s==='string'&&s.length<=36&&s.trim().length>0&&!/[\x00-\x1f<>\\/:]|token=|\.\./i.test(s)
const same=(x,y)=>Math.abs(x-y)<1e-6
const only=(o,list)=>check(Object.keys(o).every(k=>list.includes(k)),'UNSUPPORTED_PROFILE_FIELD')
const contact=(a,b)=>a.map((x,i)=>x+b[i])
function panel(id,p,f){
  only(p,['normal','offset_mm','outline_mm','role'])
  const i='XYZ'.indexOf(p.normal),w=p.offset_mm,t=f.thickness_mm
  const [u,v]=[0,1,2].filter(k=>k!==i),pts=p.outline_mm
  check(key(id)&&key(p.role)&&i>=0&&p.normal.length===1&&mm(w)&&Array.isArray(pts)&&pts.length>=3&&pts.length<=1024&&
    pts.every(a=>Array.isArray(a)&&a.length===2&&a.every(mm)),'INVALID_PANEL '+id)
  const min=[0,1].map(j=>Math.min(...pts.map(a=>a[j])))
  const shape=pts.map(a=>a.map((x,j)=>round(x-min[j])))
  const size=[0,1].map(j=>Math.max(...shape.map(a=>a[j])))
  const origin=[0,0,0]
  origin[i]=w;origin[u]=min[0];origin[v]=min[1]
  let area=0
  const floor=[]
  for(const [j,[x,y]] of pts.entries()){
    const [a,b]=pts[(j+1)%pts.length]
    check(Math.hypot(x-a,y-b)>.01,'SHORT_SEGMENT '+id)
    area+=(x*b-y*a)/2
    if(v===2&&y===0&&b===0)floor.push([i,w,t,Math.min(x,a),Math.max(x,a)])
  }
  check(origin[2]>=0&&Math.abs(area)>1&&(f.scope==='PROFILE_PROPOSAL'||size.every((x,k)=>x+f.cut_tol_mm<=f.stock_mm[k])),'INVALID_BLANK '+id)
  const sign=i===1?-1:1,o=origin.slice()
  if(sign===-1)o[i]+=t
  const stock={id,role:p.role,material:f.material,process:f.process,origin_mm:o,axes:[axes[u],axes[v],axes[i].map(x=>sign*x)],
    size_mm:[...size,t],profile:{type:'polygon',points_mm:shape}}
  return {stock,board:{id,i,u,v,origin,shape,role:p.role,floor,area:Math.abs(area),size:[...size,t],bores:[]}}
}
function clearance(shape,x,y){
  let distance=Infinity,inside=false
  for(const [j,[a,b]] of shape.entries()){
    const [c,d]=shape[(j+1)%shape.length],dx=c-a,dy=d-b
    const s=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)))
    distance=Math.min(distance,Math.hypot(x-a-s*dx,y-b-s*dy))
    if((b>y)!==(d>y)&&x<a+dx*(y-b)/dy)inside=!inside
  }
  return inside?distance:-distance
}
const project=(b,p)=>[b.u,b.v].map(k=>round(p[k]-b.origin[k]))
function drill(b,id,mate,start,axis,diameter,depth,head,f){
  const [x,y]=project(b,start),k=axis.findIndex(Boolean)
  const edge=b.i!==k,r=(head??diameter)/2
  const margin=f.min_web_mm+f.cut_tol_mm+1.5*f.tol_mm
  if(edge){
    const d=k===b.u?0:1
    const s=[x,y]
    // The entry must sit on a flat edge. The whole blind bore must stay inside.
    check(b.shape.some((p,i)=>{
      const q=b.shape[(i+1)%b.shape.length]
      return same(p[d],s[d])&&same(q[d],s[d])&&(s[1-d]-p[1-d])*(s[1-d]-q[1-d])<0&&
        Math.min(Math.abs(p[1-d]-s[1-d]),Math.abs(q[1-d]-s[1-d]))>r+margin
    })&&b.size[2]/2>r+margin,'EDGE_DATUM '+id)
    const inside=s.slice()
    inside[d]+=axis[k]*(depth+f.tol_mm)
    check(clearance(b.shape,...inside)>r+margin,'EDGE_BREAKOUT '+id)
  }else check(clearance(b.shape,x,y)>r+margin,'FACE_BREAKOUT '+id)
  const end=contact(start,axis.map(a=>a*depth))
  for(const op of b.bores){
    const distance=start.map((a,j)=>{
      const x=op.start[j],y=x+op.axis[j]*op.depth
      return Math.max(0,Math.min(x,y)-Math.max(a,end[j]),Math.min(a,end[j])-Math.max(x,y))
    })
    check(Math.hypot(...distance)>r+(op.head??op.diameter)/2+f.min_web_mm+3*f.tol_mm,'BORE_CONFLICT '+op.id+' '+id)
  }
  const face=edge?'EDGE':axis[k]>0?'A':'B'
  b.bores.push({id,mate,start,axis,diameter,depth,head,face,x,y,clamp:face==='EDGE'?null:round((axis[k]>0)===(b.i===1)?x:b.size[0]-x),
    dir:(axis[k]>0?'+':'-')+'XYZ'[k]})
}
// Compute actual covered area, including re-entrant edges, not just a bounding box.
function covered(b,lo,hi){
  let points=b.shape
  for(const [i,k] of [b.u,b.v].entries())for(const sign of [1,-1]){
    const cut=(sign>0?lo:hi)[k]-b.origin[k],out=[]
    for(const [j,a] of points.entries()){
      const c=points[(j+1)%points.length],inside=p=>(p[i]-cut)*sign>=0
      if(inside(a))out.push(a)
      if(inside(a)!==inside(c))out.push(a.map((v,m)=>v+(c[m]-v)*(cut-a[i])/(c[i]-a[i])))
    }
    points=out
  }
  return Math.abs(points.reduce((s,[x,y],i)=>{
    const [u,v]=points[(i+1)%points.length]
    return s+x*v-y*u
  },0)/2)
}
function checkCell(boards,o,l,r,b,h,t){
  check(mm(o.front_mm)&&mm(o.depth_mm),'OPENING_DEPTH_DATUM')
  const lo=[l.origin[0]+t,o.front_mm,b.origin[2]+t]
  const hi=[r.origin[0],o.front_mm+o.depth_mm,h.origin[2]]
  for(const board of boards){
    const axis=board.i,x=board.origin[axis]
    if(board===b||board===h)
      check(Math.abs(covered(board,lo,hi)-(hi[0]-lo[0])*o.depth_mm)<1e-5,'MISSING_CELL_SURFACE '+o.id)
    else if(board===l||board===r)
      check(covered(board,lo,hi)>0,'MISSING_CELL_SIDE '+o.id)
    else if(x<hi[axis]-1e-6&&x+t>lo[axis]+1e-6)
      check(covered(board,lo,hi)<1e-6,'OBSTRUCTED_CELL '+o.id+' '+board.id)
  }
}
// A shelf cut free of its side ribs transfers load via the bearing and back.
// Screen the strip between those reaction lines. Joint capacity remains a separate check.
function strip(o,b,l,r,span,t,interfaces,byId){
  const attached=interfaces.filter(j=>j.parts.includes(b.id))
  if(attached.some(j=>j.parts.some(id=>byId(id).i===0)))return {axis:'X',length:span,width:o.depth_mm}
  const pins=attached.filter(j=>j.parts[0]===b.id&&j.method==='dowel'&&j.point_mm[2]===b.origin[2])
  const screws=attached.filter(j=>j.parts[1]===b.id&&j.method==='screw')
  const face=byId(pins[0]?.parts[1]),back=byId(screws[0]?.parts[0])
  check(face?.i===1&&back?.i===1&&pins.every(j=>j.parts[1]===face.id)&&
    screws.length>=2&&screws.every(j=>j.parts[0]===back.id),'BEARING_PAIR_REQUIRED '+o.id)
  const y=pins[0].point_mm[1],end=screws[0].point_mm[1],z=b.origin[2]
  const a=l.origin[0]+t,d=r.origin[0]
  check(y<=o.front_mm&&end>=o.front_mm+o.depth_mm&&
    Math.abs(covered(b,[a,y,z],[d,end,z])-span*(end-y))<1e-5&&
    Math.abs(covered(face,[a,y,z-t],[d,y,z])-span*t)<1e-5,'BEARING_COVERAGE '+o.id)
  return {axis:'Y',length:round(end-y),width:span,bearings:[face.id,back.id]}
}
function specifications(f){
  const t=f.thickness_mm,e=f.tol_mm
  check([f.code].every(key)&&/^\d{4}-\d{2}-\d{2}$/.test(f.date)&&new Date(f.date).toISOString().slice(0,10)===f.date&&
    ['material','grain','finish','process','tool','fixture','inspection','conditions','failure','restraint','basis'].every(k=>word(f[k]))&&
    [t,e,f.cut_tol_mm,f.min_web_mm].every(x=>mm(x)&&pos(x))&&t>=9&&t<=60&&e<1&&f.cut_tol_mm<1&&
    [f.push_N,f.friction,f.margin_mm].every(pos)&&f.friction<=1&&[f.density_kg_m3,f.elastic_modulus_MPa,f.deflection_limit_mm].every(x=>Number.isFinite(x)&&x>0)&&
    Array.isArray(f.stock_mm)&&f.stock_mm.length===2&&f.stock_mm.every(pos),'PROFILE_PLAN_REQUIRED')
  if(Object.values(f.hardware).some(s=>s.kind==='dowel'))check(word(f.bonding),'BONDING_REQUIRED')
  check(Object.keys(f.hardware).length<=2,'HARDWARE_LIMIT')
  for(const [id,s] of Object.entries(f.hardware)){
    const {kind,diameter:d,length:l,face_dia:a,edge_dia:b,edge_depth:h,exposure:g,head}=s
    check(key(id)&&[d,l,a,b,h].every(v=>mm(v)&&pos(v))&&h<=500&&Math.max(a,b)<t,'INVALID_HARDWARE')
    if(kind==='dowel'){
      check(mm(g)&&pos(g)&&g<l&&mm(s.face_depth)&&s.face_depth+e+f.min_web_mm<t-f.cut_tol_mm&&
        s.face_depth-g>2*e&&h-(l-g)>3*e&&Math.min(a,b)-d>=6*e,'DOWEL_FIT '+id)
    }else check(kind==='screw'&&mm(head)&&head>a&&head<t&&a-d>=6*e&&b<d&&
      h-(l-t)>2*e+f.cut_tol_mm&&l>t+f.cut_tol_mm+e,'SCREW_FIT '+id)
  }
}
export function profileAssembly(input,f,driver){
  specifications(f)
  only(input,['panels','joints','mounts','openings','sequence'])
  const boards=[],stock={},operations=[],bindings=[],connections={},interfaces=[],rings={}
  const {panels,joints,mounts={},openings,sequence}=input
  const {thickness_mm:t,tol_mm:e}=f
  const list=Object.entries(panels)
  check(list.length>=2&&list.length<=32&&Object.keys(joints).length<=160&&Object.keys(mounts).length<=8,'PANEL_LIMIT')
  for(const [id,p] of list){
    const made=panel(id,p,f)
    boards.push(made.board);stock[id]=made.stock
    operations.push({id:'CUT.'+id,part_ids:[id],kind:'CUT',values:{stock:made.stock,grain:f.grain}})
  }
  const byId=id=>boards.find(b=>b.id===id)
  const jointsUsed=new Set()
  for(const [id,j] of Object.entries(joints)){
    only(j,['face','edge','side','along_mm','hardware'])
    const a=byId(j.face),b=byId(j.edge),s=f.hardware[j.hardware]
    check(key(id)&&a&&b&&a.i!==b.i&&Object.hasOwn(f.hardware,j.hardware)&&mm(j.along_mm)&&[1,-1].includes(j.side),'JOINT_DATUM '+id)
    const pos=[0,0,0],n=a.i,sign=j.side,pin=s.kind==='dowel'
    pos[n]=round(a.origin[n]+(sign>0?t:0))
    pos[b.i]=round(b.origin[b.i]+t/2)
    pos[3-n-b.i]=j.along_mm
    const dir=axes[n].map(x=>x*sign)
    const start=pin?pos:contact(pos,dir.map(x=>-t*x)).map(round)
    drill(a,id,b.id,start,pin?dir.map(x=>-x):dir,s.face_dia,pin?s.face_depth:t,pin?undefined:s.head,f)
    drill(b,id,a.id,pos,dir,s.edge_dia,s.edge_depth,undefined,f)
    const fit={id,parts:[a.id,b.id],method:s.kind,hardware:j.hardware,point_mm:pos,
      axial_reserve_mm:round(pin?Math.min(s.face_depth-s.exposure-2*e,s.edge_depth-(s.length-s.exposure)-3*e):s.edge_depth-s.length+t-2*e-f.cut_tol_mm)}
    interfaces.push(fit)
    connections[id]=fit
    jointsUsed.add(j.hardware)
  }
  check(Object.keys(f.hardware).every(id=>jointsUsed.has(id)),'UNUSED_HARDWARE')
  for(const [id,m] of Object.entries(mounts)){
    only(m,['part','uv_mm','diameter'])
    const b=byId(m.part)
    check(key(id)&&!Object.hasOwn(joints,id)&&b&&m.uv_mm?.length===2&&m.uv_mm.every(mm)&&pos(m.diameter)&&m.diameter<t,'INVALID_MOUNT')
    const start=b.origin.slice()
    start[b.u]=m.uv_mm[0];start[b.v]=m.uv_mm[1]
    drill(b,id,'SITE',start,axes[b.i],m.diameter,t,undefined,f)
  }
  check(Array.isArray(sequence)&&sequence.length===boards.length&&new Set(sequence).size===boards.length&&sequence.every(byId),'ASSEMBLY_ORDER_REQUIRED')
  const path=insertionPlan(boards,input,driver,covered)
  const seen=new Set()
  for(const {id,direction,travel_mm} of path.steps){
    const related=interfaces.filter(j=>j.parts.includes(id)&&j.parts.some(k=>seen.has(k)))
    check(!seen.size||related.length,'DISCONNECTED_SEQUENCE '+id)
    seen.add(id)
    operations.push({id:'FIT.'+id,part_ids:[id,...related.flatMap(j=>j.parts.filter(k=>k!==id))],kind:'ASSEMBLE',values:{step:seen.size,direction,travel_mm,joints:related.map(j=>j.id)}})
  }
  const parts=structuredClone(stock)
  for(const b of boards){
    const drills=parts[b.id].drills=b.bores
    check(drills.length&&drills.length<=80,'UNCONNECTED_PANEL '+b.id)
    for(const op of drills){
      operations.push({id:'DRILL.'+op.id+'.'+b.id,kind:'DRILL',part_ids:[b.id],values:{joint:op.id,...op}})
      if(f.source_circle_segments&&op.face!=='EDGE'&&op.depth===t){
        const n=f.source_circle_segments
        check(Number.isInteger(n)&&n>=12&&n<=96,'INVALID_SOURCE_SAMPLING')
        const digits=f.source_circle_decimals??6
        check(Number.isInteger(digits)&&digits>=2&&digits<=6,'INVALID_SOURCE_SAMPLING')
        const loop=Array.from({length:n},(_,j)=>[op.x+op.diameter/2*Math.cos(j*2*Math.PI/n),op.y+op.diameter/2*Math.sin(j*2*Math.PI/n)])
        ;(rings[b.id]??=[]).push(loop.map(p=>p.map(x=>+x.toFixed(digits))))
      }
    }
  }
  const order={CUT:0,DRILL:1,ASSEMBLE:2}
  operations.sort((a,b)=>order[a.kind]-order[b.kind])
  check(Array.isArray(openings)&&openings.length&&openings.length<=32,'OPENINGS_REQUIRED')
  const cells=openings.map(o=>{
    only(o,['id','left','right','bottom','top','load_N','depth_mm','front_mm'])
    const [l,r,b,h]=[o.left,o.right,o.bottom,o.top].map(byId)
    check(l?.i===0&&r?.i===0&&b?.i===2&&h?.i===2&&key(o.id)&&pos(o.load_N)&&pos(o.depth_mm),'CELL_DATUM')
    const span=round(r.origin[0]-l.origin[0]-t),height=round(h.origin[2]-b.origin[2]-t)
    check(span>2*f.cut_tol_mm&&height>2*f.cut_tol_mm,'NO_CLEAR_SPACE')
    checkCell(boards,o,l,r,b,h,t)
    const support=strip(o,b,l,r,span,t,interfaces,byId)
    const args={span_mm:support.length,depth_mm:support.width,thickness_mm:t,
      total_load_N:o.load_N+support.length*t*support.width*f.density_kg_m3*9.80665/1e9,elastic_modulus_MPa:f.elastic_modulus_MPa}
    const result=compute('engineering.shelf_beam',args)
    bindings.push({target:o.id,algorithm:result.algorithm,input_sha256:result.input_sha256,result_sha256:result.result_sha256})
    return {...o,span,height,support,args,result:result.result}
  })
  check(new Set(cells.map(c=>c.id)).size===cells.length,'DUPLICATE_CELL')
  return {stock,rings,path,job:{parts},boards,bindings,operations,interfaces,cells,ir:{connections,loads:Object.fromEntries(cells.map(c=>[c.id,{inputs:c.args,result:c.result}]))}}
}
function balance(boards,f,cad,bindings){
  const bodies=[],support=new Map()
  let top=0,at
  for(const b of boards){
    const member=cad.result.report.members.find(m=>m.id===b.id)
    const c=member.center_mm.map(x=>String(round(x)))
    bodies.push({id:b.id,mass_kg:String(b.mass),center_of_mass_mm:c})
    const add=(x,y)=>support.set(x+'/'+y,{part_id:b.id,point_mm:[String(round(x)),String(round(y)),'0']})
    for(const [axis,w,t,l,r] of b.floor)
      for(const a of [w,w+t])for(const d of [l,r])axis===0?add(a,d):add(d,a)
    if(b.i===2&&!b.origin[2])for(const [x,y] of b.shape)add(x+b.origin[0],y+b.origin[1])
    const z=cad.result.measurements[b.id].bounds_mm[5]
    if(z>top){top=z;at={id:'Push',part_id:b.id,point_mm:[...c.slice(0,2),String(round(z))]}}
  }
  check(support.size>=3&&support.size<=64,'FLOOR_SUPPORT_SCOPE')
  const load_cases=[{id:'Empty',point_loads:[]}]
  for(const [i,k] of ['X','Y'].entries())for(const sign of [1,-1]){
    const force_N=['0','0','0']
    force_N[i]=String(sign*f.push_N)
    load_cases.push({id:k+(sign===1?'Pos':'Neg'),point_loads:[{...at,force_N}]})
  }
  const args={bodies,supports:[...support.values()].map((s,i)=>({...s,id:'P'+i})),load_cases,gravity_m_s2:'9.80665',
    friction_coefficient:String(f.friction),min_tipping_margin_mm:String(f.margin_mm)}
  const r=compute('engineering.floor_equilibrium',args)
  bindings.push({target:'floor',algorithm:r.algorithm,input_sha256:r.input_sha256,result_sha256:r.result_sha256})
  return {inputs:args,result:r.result}
}
export function evaluateProfiles(stage,input,f,cad){
  const {boards,interfaces,cells,ir}=stage
  const blockers=[]
  check(cad.result.report.step_solids===boards.length,'STEP_COUNT')
  for(const b of boards){
    let volume=b.area*f.thickness_mm
    for(const h of b.bores){
      const r=h.diameter/2,R=(h.head??h.diameter)/2
      volume-=Math.PI*(h.depth*r*r+(R-r)**2*(R+2*r)/3)
    }
    check(Math.abs(volume-cad.result.measurements[b.id].volume_mm3)<volume*1e-6,'DRILL_VOLUME '+b.id)
    b.mass=round(volume*f.density_kg_m3/1e9)
  }
  for(const c of cells)if(c.result.max_deflection_mm>f.deflection_limit_mm)
    blockers.push({target:c.id,metric:'DEFLECTION_MM',status:'FAIL',value:c.result.max_deflection_mm,limit:f.deflection_limit_mm})
  ir.floor=balance(boards,f,cad,stage.bindings)
  const floor=ir.floor.result.load_cases
  for(const [id,test] of Object.entries(floor))if(test.status!=='WITHIN_ASSUMPTIONS')
    blockers.push({metric:'FLOOR_EQUILIBRIUM',target:id,status:'FAIL',value:test.minimum_edge_distance_mm,limit:f.margin_mm})
  ir.engineering_status=blockers.length?'FAIL':'WITHIN_ASSUMPTIONS'
  cad.result.report.interfaces=interfaces
  cad.result.interfaces=interfaces
  return {drawing:{boards,interfaces,cells,floor,plan:f,sequence:stage.path.steps.map(s=>s.id),path:stage.path,supply:stage.supply,adaptation:stage.adaptation},blockers}
}

// Preserve an assembly concept without pretending that a machining plan exists.
export function proposal(input,f){
  only(input,['panels','joints'])
  only(f,['scope','support','thickness_mm','material','process'])
  check(['wall','floor','other'].includes(f.support)&&pos(f.thickness_mm)&&word(f.material)&&word(f.process),'INVALID_PROPOSAL')
  const parts={},operations=[],entries=Object.entries(input.panels??{})
  check(entries.length>=1&&entries.length<=32,'PANEL_LIMIT')
  for(const [id,p] of entries)parts[id]=panel(id,p,f).stock
  const connections=input.joints??{}
  check(Object.keys(connections).length<=160,'JOINT_LIMIT')
  for(const [id,j] of Object.entries(connections)){
    only(j,['parts','type'])
    check(key(id)&&word(j.type)&&Array.isArray(j.parts)&&j.parts.length===2&&j.parts[0]!==j.parts[1]&&
      j.parts.every(k=>Object.hasOwn(parts,k)),'PROPOSAL_JOINT')
    operations.push({id:'PROPOSE.'+id,part_ids:j.parts,kind:'PROPOSED_CONNECTION',values:j})
  }
  const blockers=['MACHINING_NOT_VERIFIED','CONNECTIONS_NOT_VERIFIED',f.support==='wall'?'WALL_CAPACITY_NOT_VERIFIED':'SUPPORT_NOT_VERIFIED']
  return {job:{parts},operations,ir:{connections,engineering_status:'INCOMPLETE'},blockers:blockers.map(metric=>({metric,status:'INCOMPLETE'}))}
}
