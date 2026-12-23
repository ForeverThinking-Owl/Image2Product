import {createHash,randomUUID} from 'node:crypto'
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
  // An unclassified message about an existing book needs clarification.
  // Never infer permission or scope from the language of the request.
  let delivery=a.selection.delivery
  if(delivery===undefined){
    const file=join(head.base,'drawings','current.json')
    const {lstat}=await import('node:fs/promises')
    const exists=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(exists&&JSON.parse(await read(file,4*1024**2)).revision===item.row.revision)delivery='review'
  }
  check(delivery===undefined||['pause','future','review'].includes(delivery),'INVALID_DELIVERY_SCOPE')
  check(Object.hasOwn(data.parts,mesh)&&typeof request==='string'&&request.trim()&&request.length<=1600,'INVALID_SELECTION')
  const file=join(head.base,'shared-'+item.pin+'.json')
  const previous=await shared(file)
  const requests=previous?.requests??(previous?[{mesh:previous.mesh,request:previous.request}]:[])
  check(requests.length<64,'SHARED_REQUEST_LIMIT')
  const id=randomUUID()
  requests.push({id,mesh,request,delivery,revision_sha256:item.pin})
  await atomic(file,JSON.stringify({revision_sha256:item.pin,mesh,request,requests,protected:data.protected,locks:data.locks}))
  return {ok:true,id,delivery}
}
export async function shared(file){
  const bytes=await read(file,1024*1024).catch(e=>{if(e.message==='INVALID_PROJECT_FILE')return null;throw e})
  return bytes?JSON.parse(bytes):null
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
    return {...base,selection:await shared(file)}
  }
  if(operation==='compare'){
    const past=await snapshot((await readHistory(head)).find(v=>v.row.revision===base_revision))
    check(past,'UNKNOWN_BASE_REVISION')
    return {...base,dimensions_delta_mm:data.dimensions_mm.map((x,i)=>x-past.dimensions_mm[i]),previous:past.measurements}
  }
  const values=meshes(await bytesAt(item,'outputs/model.glb'))
  const tris=mesh?{[mesh]:values[mesh]}:values
  if(operation==='view')return view(item,data,base,tris,a.observation)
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

// A bounded orthographic projection of the actual display triangles, without a browser.
async function projectImage(tris){
  const {canvas}=await import('./pdf-deps.mjs')
  const n=640,surface=canvas().createCanvas(n,n),ctx=surface.getContext('2d')
  const frame=ctx.createImageData(n,n),depth=new Float64Array(n*n).fill(-Infinity)
  const project=(v,i)=>[.8*v[i]+.6*v[i+1],.24*v[i]-.32*v[i+1]-.916515*v[i+2],.549909*v[i]-.733212*v[i+1]+.4*v[i+2]]
  let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity,budget=80000000
  for(const v of Object.values(tris))for(let i=0;i<v.length;i+=3){
    const [x,y]=project(v,i)
    l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y)
  }
  const k=(n-32)/Math.max(r-l,t-b)
  check(k>0&&Number.isFinite(k),'INVALID_VIEW')
  const pixel=([x,y,z])=>[n/2+(x-(r+l)/2)*k,n/2+(y-(b+t)/2)*k,z*k]
  frame.data.fill(255)
  let count=0
  for(const [id,v] of Object.entries(tris)){
    const shade=Array.from(id).reduce((s,ch)=>(s*31+ch.charCodeAt(0))%43,0)
    for(let i=0;i<v.length;i+=9){
      const [a,u,w]=[0,3,6].map(j=>pixel(project(v,i+j)))
      const e=sub(u,a),f=sub(w,a),normal=cross(e,f),d=normal[2]
      if(Math.abs(d)<1e-8)continue
      const tone=60+shade+95*Math.abs(d)/Math.hypot(...normal)
      const low=Math.floor(Math.min(a[0],u[0],w[0])),high=Math.ceil(Math.max(a[0],u[0],w[0]))
      for(let y=Math.floor(Math.min(a[1],u[1],w[1]));y<=Math.ceil(Math.max(a[1],u[1],w[1]));y++){
        budget-=high-low+1
        check(budget>=0,'VIEW_COMPLEXITY_LIMIT')
        for(let x=low;x<=high;x++){
          const s=((x-a[0])*f[1]-(y-a[1])*f[0])/d,h=((y-a[1])*e[0]-(x-a[0])*e[1])/d
          if(s<0||h<0||s+h>1)continue
          const z=a[2]+e[2]*s+f[2]*h,j=y*n+x
          if(z<=depth[j])continue
          depth[j]=z;count++
          frame.data.set([tone-17,tone+12,tone+28,255],4*j)
        }
      }
    }
  }
  check(count>0,'EMPTY_VIEW')
  ctx.putImageData(frame,0,0)
  return surface.toBuffer('image/png')
}
async function view(item,data,base,tris,request){
  const reference=data.reference_sha256?join(item.dir,'assets','reference.bin'):null
  const result={...base,model:join(item.dir,'outputs','model.glb'),reference,reference_sha256:data.reference_sha256,
    mesh:request.mesh,visual_review:'NOT_CONFIRMED',delivery:'PATHS_ONLY',images:[]}
  if(!request.render)return result
  const images=[]
  if(request.reference&&reference){
    const bytes=await bytesAt(item,'assets/reference.bin')
    if(bytes.length>6*1024**2)result.reference_issue='REFERENCE_VIEW_LIMIT'
    else images.push({kind:'REFERENCE',mimeType:bytes[0]===137?'image/png':'image/jpeg',bytes})
  }
  try{
    images.push({kind:request.mesh?'ISOLATED_MESH':'MODEL',mimeType:'image/png',bytes:await projectImage(tris)})
  }catch(e){result.render_issue=/^[A-Z_]+$/.test(e.message)?e.message:'RENDER_UNAVAILABLE'}
  result.images=images.map(({kind,mimeType,bytes})=>({kind,mimeType,sha256:createHash('sha256').update(bytes).digest('hex')}))
  if(images.length){
    result.delivery='IMAGE_BLOCKS'
    result.image_data=images.map(v=>v.bytes.toString('base64'))
  }
  return result
}
