import {join} from 'node:path'
import {readHistory,read} from './store.mjs'
import {snapshot,pinned,bytesAt,atomic} from './journal.mjs'
import {requireValue as check} from './dimensions.mjs'

const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)
const dot=(a,b)=>a.reduce((v,n,i)=>v+n*b[i],0)
const sub=(a,b)=>a.map((n,i)=>n-b[i])
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
function ray(tris,o,d){
  check(vector(o)&&vector(d)&&Math.abs(Math.hypot(...d)-1)<1e-6,'INVALID_RAY')
  let best=null
  for(const [mesh,v] of Object.entries(tris))for(let i=0;i<v.length;i+=9){
    const a=v.slice(i,i+3),ab=sub(v.slice(i+3,i+6),a),ac=sub(v.slice(i+6,i+9),a)
    const h=cross(d,ac),det=dot(ab,h)
    if(Math.abs(det)<1e-10)continue
    const s=sub(o,a),u=dot(s,h)/det,q=cross(s,ab),w=dot(d,q)/det,t=dot(ac,q)/det
    if(u>=0&&w>=0&&u+w<=1&&t>=0&&(!best||t<best.distance_mm))
      best={mesh,distance_mm:t,point_mm:o.map((x,j)=>x+d[j]*t)}
  }
  check(best,'NO_HIT')
  return best
}
// Read only indexed ranges of the internal triangle stream. Never resolve URIs.
export function meshes(bytes){
  check(bytes.toString('ascii',0,4)==='glTF'&&bytes.readUInt32LE(8)===bytes.length,'INVALID_GLB')
  const end=20+bytes.readUInt32LE(12)
  const doc=JSON.parse(bytes.toString('utf8',20,end))
  const tris={}
  for(const node of doc.nodes){
    const p=doc.meshes[node.mesh].primitives[0],acc=doc.accessors[p.attributes.POSITION],v=doc.bufferViews[acc.bufferView]
    check(v.byteLength===12*acc.count&&acc.componentType===5126&&acc.type==='VEC3'&&acc.count%3===0&&
      v.byteOffset>=0&&end+8+v.byteOffset+v.byteLength<=bytes.length,'INVALID_MESH')
    const points=[]
    for(let i=0;i<acc.count;i++){
      const at=end+8+v.byteOffset+12*i
      points.push(bytes.readFloatLE(at)*1000,-bytes.readFloatLE(at+8)*1000,bytes.readFloatLE(at+4)*1000)
    }
    tris[node.name]=points
  }
  return tris
}
export async function share(head,a){
  const {item,data}=await pinned(head,a)
  const {mesh,request}=a.selection
  check(Object.hasOwn(data.parts,mesh)&&typeof request==='string'&&request.trim()&&request.length<=1600,'INVALID_SELECTION')
  await atomic(join(head.base,'shared-'+item.pin+'.json'),JSON.stringify({revision_sha256:item.pin,mesh,request,protected:data.protected,locks:data.locks}))
  return {ok:true}
}
export async function observe(head,a){
  const {item,data}=await pinned(head,a)
  const {operation,mesh,base_revision,picks,normal,offset_mm,origin_mm,direction}=a.observation
  const base={ok:true,revision:item.row.revision,revision_sha256:item.pin,measurements:data.measurements,
    scope:'TESSELLATED_MODEL_MM',uncertainty:'Display mesh only. Use STEP checks for exact geometry.'}
  if(mesh)check(Object.hasOwn(data.parts,mesh),'UNKNOWN_MESH')
  if(operation==='summary')return {...base,parts:data.parts,changes:item.row.changes}
  if(operation==='selection'||operation==='appearance'){
    const file=join(head.base,'shared-'+item.pin+'.json')
    const shared=await read(file,8192).catch(e=>{if(e.message==='INVALID_PROJECT_FILE')return null;throw e})
    return {...base,selection:shared?JSON.parse(shared):null}
  }
  if(operation==='compare'){
    const past=await snapshot((await readHistory(head)).find(v=>v.row.revision===base_revision))
    check(past,'UNKNOWN_BASE_REVISION')
    return {...base,dimensions_delta_mm:data.dimensions_mm.map((x,i)=>x-past.dimensions_mm[i]),previous:past.measurements}
  }
  const values=meshes(await bytesAt(item,'outputs/model.glb'))
  const tris=mesh?{[mesh]:values[mesh]}:values
  if(operation==='view')return {...base,model:join(item.dir,'outputs','model.glb'),reference:data.reference_sha256?join(item.dir,'assets','reference.bin'):null}
  if(operation==='ray')return {...base,pick:{...ray(tris,origin_mm,direction),origin_mm,direction,revision_sha256:item.pin}}
  if(operation==='measure'){
    check(picks?.length===2&&picks.every(p=>p.revision_sha256===item.pin),'STALE_PICK')
    const [u,v]=picks.map(p=>ray(tris,p.origin_mm,p.direction))
    return {...base,picks:[u,v],distance_mm:Math.hypot(...sub(u.point_mm,v.point_mm))}
  }
  check(operation==='section'&&vector(normal)&&Math.abs(Math.hypot(...normal)-1)<1e-6&&Number.isFinite(offset_mm),'INVALID_OBSERVATION')
  const segments=[]
  for(const [id,t] of Object.entries(tris))for(let i=0;i<t.length;i+=9){
    const points=[]
    for(let j=0;j<3;j++){
      const k=i+3*j,l=i+3*((j+1)%3),a=t.slice(k,k+3),b=t.slice(l,l+3)
      const first=dot(a,normal)-offset_mm,last=dot(b,normal)-offset_mm
      if((first<0)!==(last<0))points.push(a.map((v,d)=>v+first/(first-last)*(b[d]-v)))
    }
    if(points.length===2)segments.push({id,points})
    check(segments.length<=8192,'SECTION_LIMIT')
  }
  return {...base,segments}
}
