import {inspectSolids} from './solid.mjs'
import {requireValue as check} from './dimensions.mjs'
import {machineAssembly} from './joints.mjs'
import {createHash} from 'node:crypto'
export const tessellation=Object.freeze({linear_mm:.05,angular_rad:.22,relative:false})
export const solidMethods=['profile.design','cad.panel','cad.profile']
export const hash=x=>createHash('sha256').update(x).digest('hex')
const xyz=({x,y,z})=>[x,y,z]
const axes=[[1,0,0],[0,1,0],[0,0,1]]
// Never infer finished dimensions from a tessellation, which can miss arc extrema.
export function brepBounds(oc,shape){
  const box=new oc.Bnd_Box()
  oc.BRepBndLib.AddOptimal(shape,box,false,false)
  const result=[box.CornerMin(),box.CornerMax()].flatMap(p=>[p.X(),p.Y(),p.Z()])
  check(result.every(Number.isFinite),'INVALID_SOLID_BOUNDS')
  return result
}
export function bounds(values){
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(v=>-v)
  check(values.length>0&&values.length%9===0,'INVALID_MESH')
  for(let i=0;i<values.length;i++){
    const k=i%3,n=values[i]
    check(Number.isFinite(n)&&Math.abs(n)<1e7,'INVALID_VERTEX')
    lo[k]=Math.min(lo[k],n);hi[k]=Math.max(hi[k],n)
  }
  return [...lo,...hi]
}
export function pbr(cmf){
  const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4
  check(/^#[\da-f]{6}$/i.test(cmf.color_hex),'INVALID_CMF_COLOR')
  const rgb=cmf.color_hex.slice(1).match(/../g).map(s=>linear(parseInt(s,16)/255))
  const coating=cmf.clearcoat!=null||cmf.clearcoat_roughness!=null
  const extras=Object.fromEntries(['surface_pattern','grain_angle_deg','grain_scale_mm','grain_seed','finish']
    .filter(k=>cmf[k]!=null).map(k=>[k,cmf[k]]))
  return {name:cmf.material_id,...(Object.keys(extras).length?{extras:{...extras,procedural_texture:'NOT_BAKED'}}:{}),
    ...(coating?{extensions:{KHR_materials_clearcoat:{clearcoatFactor:cmf.clearcoat??0,clearcoatRoughnessFactor:cmf.clearcoat_roughness??.2}}}:{}),
    pbrMetallicRoughness:{baseColorFactor:[...rgb,1],
    metallicFactor:cmf.metalness??0,roughnessFactor:cmf.roughness??1}}
}
export function glb(triangles,cmf){
  const doc={asset:{version:'2.0',generator:'Imagine2Product'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],accessors:[],bufferViews:[]}
  const blocks=[]
  let byteOffset=0
  for(const [name,coords] of Object.entries(triangles)){
    const vertices=Float32Array.from(coords,(_,i)=>[coords[i-i%3],coords[i-i%3+2],-coords[i-i%3+1]][i%3]/1000)
    const b=bounds(vertices),i=blocks.length
    doc.scenes[0].nodes.push(i)
    doc.nodes.push({name,mesh:i})
    const primitive={attributes:{POSITION:i}}
    if(cmf){
      doc.materials??=[]
      const material=pbr(cmf[name])
      if(material.extensions)doc.extensionsUsed=['KHR_materials_clearcoat']
      primitive.material=doc.materials.push(material)-1
    }
    doc.meshes.push({name,primitives:[primitive]})
    doc.accessors.push({bufferView:i,componentType:5126,type:'VEC3',count:vertices.length/3,min:b.slice(0,3),max:b.slice(3)})
    doc.bufferViews.push({buffer:0,byteOffset,byteLength:vertices.byteLength,target:34962})
    blocks.push(Buffer.from(vertices.buffer));byteOffset+=vertices.byteLength
  }
  doc.buffers=[{byteLength:byteOffset}]
  const json=Buffer.from(JSON.stringify(doc)),pad=Buffer.alloc((4-json.length%4)%4,32)
  const words=(...ns)=>{const b=Buffer.alloc(ns.length*4);ns.forEach((v,i)=>b.writeUInt32LE(v,i*4));return b}
  const length=json.length+pad.length
  return Buffer.concat([words(0x46546c67,2,28+length+byteOffset,length,0x4e4f534a),json,pad,words(byteOffset,0x004e4942),...blocks])
}
function panelRequest(input){
  const {members,features=[],contacts=[]}=input
  check(Array.isArray(members)&&members.length&&Array.isArray(features),'INVALID_MEMBERS')
  const parts={}
  for(const p of members){
    check(p.primitive==='cut_box'&&typeof p.id==='string'&&/^[A-Za-z][\w-]{0,63}$/.test(p.id)&&!Object.hasOwn(parts,p.id),'INVALID_MEMBER')
    parts[p.id]={id:p.id,origin_mm:xyz(p.origin_mm),size_mm:xyz(p.size_mm),axes,profile:{type:'box'},machining:[]}
  }
  for(const op of features){
    check(Object.hasOwn(parts,op.part),'INVALID_FEATURE_TARGET')
    parts[op.part].machining.push(op)
  }
  return {parts,contacts}
}
export async function artifacts(method,input,signal,bored=false){
  check(solidMethods.includes(method)&&input&&typeof input==='object','INVALID_CAD_METHOD')
  const job=method==='cad.panel'?panelRequest(input):input
  check(Object.keys(job).every(k=>['parts','connections','motions','contacts','sections','relations'].includes(k))&&job.parts&&
    !Array.isArray(job.parts)&&Object.keys(job.parts).every(k=>/^[A-Za-z][\w-]{0,63}$/.test(k)),'INVALID_CAD_JOB')
  if(method==='profile.design')for(const p of Object.values(job.parts))check(typeof p.material==='string'&&p.material.trim()&&typeof p.process==='string'&&p.process.trim(),'MATERIAL_AND_PROCESS_REQUIRED')
  if(!bored)check(!Object.values(job.parts).some(p=>p.drills),'USE_PROFILE_ASSEMBLY')
  const {parts}=machineAssembly(job)
  const {triangles,step,report:members,interference,contacts,fits,relations,collisions,motion_scope,sections}=await inspectSolids(job,{signal})
  const files={'assembly.step':Buffer.from(step),'model.glb':glb(triangles)}
  const measurements=Object.fromEntries(members.map(({id,bounds_mm,volume_mm3})=>[id,{bounds_mm,volume_mm3}]))
  const motions=(job.motions??[]).map(m=>{
    const first=collisions.find(r=>r.id===m.id)
    return {...m,status:first?'COLLISION':'NO_SAMPLED_COLLISION',...(first?{pair:[first.k,first.other],fraction:first.step/m.steps,volume_mm3:first.volume_mm3}:{})}
  })
  const failed_connections=fits.filter(f=>f.axial?.status==='FAIL').map(f=>({target:f.id,metric:'AXIAL_CLOSURE',...f.axial}))
  failed_connections.push(...relations.filter(r=>r.status==='FAIL'))
  const status=collisions.length?'MOTION_COLLISION':failed_connections.length?'FIT_CONFLICT':'CHECKED_WITHIN_SCOPE'
  const report={ok:true,engine:'OCCT_WASM',tessellation,step_solids:members.length,members,contacts,relations,interfaces:fits,
    interference:[],static_pairs:interference,motions,collisions,motion_scope,sections,status}
  const result={report,measurements,artifacts:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,{sha256:hash(v),bytes:v.length}]))}
  if(method==='profile.design')Object.assign(result,{status,parts:members.length,connections:job.connections??{},
    failed_connections,interfaces:fits,motions,design_sha256:hash(JSON.stringify(input)),production_release:'NONE',machine_execution:'NONE'})
  return {parts,result,files,triangles}
}
