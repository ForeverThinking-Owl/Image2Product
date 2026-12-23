// Scoped structural edits operate on the captured engineering recipe, never on host code.
import {requireValue as check} from './dimensions.mjs'
import {readFileSync} from 'node:fs'
import {hash} from './cad.mjs'
const round=x=>+x.toFixed(6)
const min=(a,i)=>Math.min(...a.map(p=>p[i]))
const max=(a,i)=>Math.max(...a.map(p=>p[i]))
function clip(poly,x,sign){
  const out=[]
  for(const [i,p] of poly.entries()){
    const q=poly[(i+1)%poly.length]
    if(sign*(p[0]-x)>=0)out.push(p)
    if((p[0]-x)*(q[0]-x)<0)out.push([x,+(p[1]+(q[1]-p[1])*(x-p[0])/(q[0]-p[0])).toFixed(3)])
  }
  check(out.length>=3&&out.filter(p=>p[0]===x).length===2,'NON_SIMPLE_SPLIT')
  return out
}
function lowerSeat(p,a,b,z,dz){
  const pts=p.outline_mm
  check(max(pts,1)===z,'SUPPORT_NOT_FLUSH')
  const edges=pts.flatMap(([x,y],i)=>{
    const [u,v]=pts[(i+1)%pts.length]
    if(y!==z||v!==z||Math.min(x,u)>=a||Math.max(x,u)<=b)return []
    const seat=[[a,z],[a,round(z-dz)],[b,round(z-dz)],[b,z]]
    return [{i,seat:x<u?seat:seat.reverse()}]
  })
  check(edges.length===1,'SUPPORT_REDESIGN_REQUIRED')
  pts.splice(edges[0].i+1,0,...edges[0].seat)
}
export function adaptOpening(prior,goal){
  check(prior?.assembly?.cells&&goal&&Object.keys(goal).every(k=>['opening','increase_mm'].includes(k)),'PROFILE_OPENING_REQUIRED')
  const {opening,increase_mm:dz}=goal
  const f=prior.fabrication,t=f.thickness_mm
  const src=prior.inputs
  const current=prior.assembly.cells.find(c=>c.id===opening)
  check(current&&Number.isFinite(dz)&&dz>0&&+dz.toFixed(3)===dz,'INVALID_OPENING_REQUEST')
  check(!prior.locks.includes('opening:'+opening),'PROTECTED_DESIGN_CHANGED')
  const inputs=structuredClone(src),{panels,joints,openings,sequence}=inputs
  const {left,right,bottom}=current,base=panels[bottom],z=base.offset_mm
  const a=round(panels[left].offset_mm+t),b=panels[right].offset_mm
  check(!prior.protected.includes(bottom)&&!prior.locks.includes('outline:'+bottom),'PROTECTED_DESIGN_CHANGED')
  check(z>dz+t&&openings.every(c=>c.top!==bottom)&&!Object.values(inputs.mounts??{}).some(m=>m.part===bottom),'BOTTOM_REDESIGN_REQUIRED')
  const ref=base.outline_mm
  check(min(ref,0)<a-t&&max(ref,0)>b+t&&sequence.includes(bottom),'INTERIOR_OPENING_ONLY')
  const names=['L','M','R'].map(s=>bottom+s)
  check(names.every(k=>k.length<=10&&!Object.hasOwn(panels,k)),'SPLIT_ID_CONFLICT')
  const [low,center,high]=names
  panels[low]={...base,outline_mm:clip(ref,a,-1)}
  panels[center]={...base,outline_mm:clip(clip(ref,a,1),b,-1),offset_mm:round(z-dz)}
  panels[high]={...base,outline_mm:clip(ref,b,1)}
  delete panels[bottom]
  sequence.splice(sequence.indexOf(bottom),1,...names)
  const member=x=>x<a?low:x>b?high:center
  for(const o of openings)if(o.bottom===bottom){
    const l=round(panels[o.left].offset_mm+t),r=panels[o.right].offset_mm
    check(o.id===opening||r<=a||l>=b,'SHARED_CELL_CONFLICT')
    o.bottom=member((l+r)/2)
  }
  const notch=new Set(),support=new Set(),fixed=new Set()
  for(const j of Object.values(joints)){
    if(j.face===bottom){
      const edge=panels[j.edge]
      const x=edge.normal==='X'?edge.offset_mm+t/2:j.along_mm
      j.face=member(x)
      if(j.face===center){
        check(j.side===-1&&edge.normal==='Y','SUPPORT_REDESIGN_REQUIRED')
        notch.add(j.edge);support.add(j.edge)
      }
    }else if(j.edge===bottom){
      check(panels[j.face].normal==='Y','SIDE_CONNECTION_REDESIGN')
      j.edge=member(j.along_mm)
      if(j.edge===center)fixed.add(j.face)
    }
  }
  check(support.size&&fixed.size,'MISSING_LOWERED_SUPPORT')
  for(const id of notch)lowerSeat(panels[id],a,b,z,dz)
  // Only retain the proposal if the lower panel has independent seating and restraint.
  const anchors=Object.values(joints).filter(j=>j.edge===center&&f.hardware[j.hardware].kind==='screw')
  const seats=Object.values(joints).filter(j=>j.face===center&&f.hardware[j.hardware].kind==='dowel')
  check(new Set(anchors.map(j=>j.along_mm)).size>=2&&seats.some(s=>anchors.every(j=>
    Math.abs(panels[s.edge].offset_mm-panels[j.face].offset_mm)>t)),'INSUFFICIENT_SEATING')
  return {inputs,record:{type:'LOWER_SHARED_BOTTOM',opening,increase_mm:dz,from_mm:current.height,
    target_mm:round(current.height+dz),parent:bottom,children:names,reseated:[...notch],cuts_mm:[a,b]}}
}

const records=JSON.parse(readFileSync(new URL('../i2p_domain/supply_catalog.json',import.meta.url))).records
const item=id=>records.find(v=>v.id===id)
export function selectSupply(inputs,source,selection,build){
  const {panel,dowels,screw,diametral_clearance_mm:gap,glue_reserve_mm:glue,driver_mm:driver}=selection
  check(Object.keys(selection).every(k=>['panel','dowels','screw','diametral_clearance_mm','glue_reserve_mm','driver_mm'].includes(k)),'UNSUPPORTED_SELECTION')
  const board=item(panel),fastener=item(screw)
  check(board?.family==='panel'&&board.properties.thickness_mm===source.thickness_mm&&board.properties.min_thickness_mm&&
    board.properties.density_kg_m3&&fastener?.family==='screw','STOCK_OR_SCREW_UNSUPPORTED')
  check(source.material===panel&&source.density_kg_m3===board.properties.density_kg_m3,'REFRESH_MATERIAL_BASIS')
  check(Array.isArray(dowels)&&dowels.length>0&&dowels.length<=8&&dowels.every(d=>item(d)?.family==='dowel')&&
    new Set(dowels).size===dowels.length,'DOWEL_CANDIDATES_REQUIRED')
  check(Number.isFinite(gap)&&gap>=6*source.tol_mm&&Number.isFinite(glue)&&glue>0&&
    Array.isArray(driver)&&driver.length===2&&driver.every(v=>Number.isFinite(v)&&v>0&&v<=2000)&&
    driver[0]>=fastener.properties.head_mm&&driver[1]>=fastener.properties.length_mm,'PROCESS_LIMITS_REQUIRED')
  const rejected=[]
  for(const id of dowels){
    const f=structuredClone(source),pin=item(id)
    f.material=board.id
    f.density_kg_m3=board.properties.density_kg_m3
    const links={}
    for(const [key,s] of Object.entries(f.hardware)){
      const product=s.kind==='dowel'?pin:fastener
      links[key]=product.id
      const p=product.properties
      s.diameter=p.diameter_mm
      s.length=p.length_mm
      if(s.kind==='dowel'){
        s.face_dia=s.edge_dia=round(s.diameter+gap)
        s.edge_depth=round(s.length+glue-s.face_depth)
      }else s.head=p.head_mm
    }
    check(new Set(Object.values(links)).size===2,'MIXED_HARDWARE_REQUIRED')
    let stage
    try{stage=build(inputs,f,driver)}catch(e){
      if(!/^(EDGE_BREAKOUT|FACE_BREAKOUT|EDGE_DATUM|BORE_CONFLICT|DOWEL_FIT|INVALID_HARDWARE) /.test(e.message))throw e
      rejected.push({id,reason:e.message})
      continue
    }
    const products=[board,pin,fastener]
    const selectionRecord={status:'CATALOG_CANDIDATE',panel,links,rejected,products,catalog_sha256:hash(JSON.stringify(products)),
      lot_thickness_mm:[Math.max(board.properties.min_thickness_mm,round(f.thickness_mm-f.cut_tol_mm)),
        Math.min(board.properties.max_thickness_mm,round(f.thickness_mm+f.cut_tol_mm))],
      required_checks:['LOT_THICKNESS','GRAIN_AND_MODULUS','DOWEL_TRIAL','PILOT_AND_HOLDING','SITE_RESTRAINT']}
    return {stage,fabrication:f,supply:selectionRecord}
  }
  throw Error('NO_COMPATIBLE_DOWEL '+rejected.at(-1).id+' '+rejected.at(-1).reason)
}

// Reverse peeling gives an insertion order. Each move is an axis translation from outside
// the complete envelope, including the engagement stroke. Never infer a rotatable joint.
const xyz='XYZ'
function box(b){
  return [b.origin,b.origin.map((v,k)=>v+b.size[[b.u,b.v,b.i].indexOf(k)])]
}
function overlaps([lo,hi],[a,b]){
  return lo.every((x,i)=>x<b[i]-1e-6&&a[i]<hi[i]-1e-6)
}
export function insertionPlan(boards,input,driver,covered){
  const map=new Map(boards.map(b=>[b.id,b]))
  const remaining=new Set([...input.sequence].reverse())
  const steps=[],tools=[]
  const ends=boards.map(box)
  const envelope=[0,1,2].map(i=>[Math.min(...ends.map(b=>b[0][i])),Math.max(...ends.map(b=>b[1][i]))])
  function inspect(id){
    const b=map.get(id),joints=[],access=[],required=new Set()
    for(const [joint,j] of Object.entries(input.joints)){
      if(j.face!==id&&j.edge!==id||!remaining.has(j.face)||!remaining.has(j.edge))continue
      const face=map.get(j.face),op=face.bores.find(h=>h.id===joint)
      const sign=j.face===id?-j.side:j.side,k=face.i
      if(op.head){
        // A screw must be backed out from its head before removing the face panel.
        if(j.face!==id)return {conflict:'SCREW_FIRST '+joint}
        if(driver){
          const [diameter,length]=driver
          const a=op.start.map((v,i)=>v-(i===k?0:diameter/2))
          const c=op.start.map((v,i)=>v+(i===k?0:diameter/2))
          ;(sign>0?c:a)[k]+=sign*length
          for(const other of remaining)if(other!==id&&overlaps([a,c],box(map.get(other))))
            return {conflict:'DRIVER_BLOCKED '+joint+' '+other}
          access.push({joint,part:id,approach:(sign>0?'-':'+')+xyz[k]})
        }
      }
      required.add(sign*(k+1))
      joints.push(joint)
    }
    if(required.size>1)return {conflict:'INCOMPATIBLE_AXES '+id}
    const directions=required.size?[...required]:[3,-3,2,-2,1,-1]
    let conflict
    for(const direction of directions){
      const k=Math.abs(direction)-1,sign=Math.sign(direction),moving=box(b).map(a=>a.slice())
      const distance=round((sign>0?envelope[k][1]-moving[0][k]:moving[1][k]-envelope[k][0])+1)
      moving[sign>0?1:0][k]+=sign*distance
      const blocked=[...remaining].find(other=>{
        if(other===id)return false
        const stationary=map.get(other),fixed=box(stationary)
        if(!overlaps(moving,fixed))return false
        // A clear rectangular sweep through a concave cutout is allowed only when
        // the entire projected swept box misses actual material.
        if(covered(stationary,...moving)<1e-7)return false
        if(k===b.i&&covered(b,...fixed)<1e-7)return false
        return true
      })
      if(!blocked)return {id,direction:(sign>0?'-':'+')+xyz[k],travel_mm:distance,joints,access}
      conflict='INSERTION_BLOCKED '+id+' '+blocked
    }
    return {conflict}
  }
  while(remaining.size>1){
    let found=false,conflicts=[]
    for(const id of remaining){
      const step=inspect(id)
      if(step.conflict){conflicts.push(step.conflict);continue}
      remaining.delete(id)
      steps.unshift(step)
      tools.push(...step.access)
      found=true
      break
    }
    if(!found)throw Error(conflicts.find(c=>c.startsWith('DRIVER'))??conflicts.find(c=>c.startsWith('INSERTION'))??conflicts[0])
  }
  steps.unshift({id:[...remaining][0],direction:'BASE',travel_mm:0,joints:[],access:[]})
  check(steps.flatMap(s=>s.joints).length===Object.keys(input.joints).length,'MISSED_ASSEMBLY_JOINT')
  return {scope:'AXIS_TRANSLATION_AND_TOOL_BOX',status:driver?'CHECKED_WITHIN_SCOPE':'DRIVER_NOT_CHECKED',steps,tools,driver_mm:driver}
}
