// Read local, static geometry only. Do not follow material, buffer or image URLs.
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {directory,read} from './store.mjs'
import {requireValue as check} from './dimensions.mjs'
import {bounds,glb,hash} from './cad.mjs'

const cap=900000
const key=i=>'M'+String(i+1).padStart(3,'0')
async function binary(b){
  const {Matrix4,Vector3,Quaternion}=await (existsSync(new URL('../offline/math.mjs',import.meta.url))?import('../offline/math.mjs'):import('three'))
  const u=i=>b.readUInt32LE(i),end=u(12)+20
  check(u(0)===0x46546c67&&u(4)===2&&u(8)===b.length&&u(16)===0x4e4f534a&&end+8+u(end)===b.length&&u(end+4)===0x004e4942,'INVALID_GLB')
  const d=JSON.parse(b.toString('utf8',20,end))
  const size=d.buffers[0].byteLength
  check(d.asset.version==='2.0'&&d.buffers.length===1&&size<=u(end)&&!d.buffers[0].uri&&!d.images?.some(i=>i.uri)&&
    !d.animations?.length&&!d.skins?.length&&!d.extensionsRequired?.length&&d.nodes.length<=512,'UNSUPPORTED_GLB')
  const nat=n=>Number.isSafeInteger(n)&&n>=0
  function accessor(i,xyz){
    const a=d.accessors[i],v=d.bufferViews[a.bufferView]
    const t=a.componentType,z=xyz?12:({5121:1,5123:2,5125:4})[t],stride=v.byteStride??z
    const off=v.byteOffset??0,start=a.byteOffset??0
    check(v.buffer===0&&!a.sparse&&!v.extensions&&!a.normalized&&z&&(xyz?t===5126&&a.type==='VEC3':a.type==='SCALAR')&&
      [stride,off,start,v.byteLength,a.count].every(nat)&&stride>=z&&a.count>0&&a.count<=cap&&
      off+v.byteLength<=size&&start+(a.count-1)*stride+z<=v.byteLength,'INVALID_ACCESSOR')
    return {count:a.count,at:k=>{
      check(nat(k)&&k<a.count,'INVALID_INDEX')
      const p=end+8+off+start+k*stride
      return xyz?new Vector3(b.readFloatLE(p),b.readFloatLE(p+4),b.readFloatLE(p+8)):b.readUIntLE(p,z)
    }}
  }
  const seen=new Set(),items=[]
  let total=0
  function visit(i,parent){
    check(nat(i)&&!seen.has(i)&&d.nodes[i],'INVALID_SCENE')
    seen.add(i)
    const n=d.nodes[i],m=new Matrix4()
    if(n.matrix)m.fromArray(n.matrix)
    else m.compose(new Vector3(...(n.translation??[0,0,0])),new Quaternion(...(n.rotation??[0,0,0,1])),new Vector3(...(n.scale??[1,1,1])))
    m.premultiply(parent)
    check(!n.extensions&&m.elements.every(Number.isFinite)&&m.determinant()>0&&m.elements[15]===1&&[3,7,11].every(j=>m.elements[j]===0),'INVALID_FRAME')
    if(n.mesh!=null){
      const tri=[]
      for(const p of d.meshes[n.mesh].primitives){
        check(!p.extensions&&!p.targets&&[undefined,4].includes(p.mode),'UNSUPPORTED_PRIMITIVE')
        const pos=accessor(p.attributes.POSITION,true),idx=p.indices==null?null:accessor(p.indices,false)
        const count=idx?.count??pos.count
        check(count%3===0&&(total+=count*3)<=cap,'MESH_LIMIT')
        for(let j=0;j<count;j++){
          const {x,y,z}=pos.at(idx?idx.at(j):j).applyMatrix4(m)
          tri.push(x*1000,-z*1000,y*1000)
        }
      }
      items.push(tri)
    }
    for(const child of n.children??[])visit(child,m)
  }
  for(const id of d.scenes[d.scene??0].nodes)visit(id,new Matrix4())
  return items
}
function triangleFile(b,format,unit){
  const s={mm:1,cm:10,m:1000,in:25.4}[unit]
  check(Number.isFinite(s)&&['stl','obj'].includes(format),'TRIANGULATED_MODEL_AND_UNIT_REQUIRED')
  const tri=[],points=[]
  if(format==='stl'&&b.length>=84&&84+50*b.readUInt32LE(80)===b.length){
    check(b.readUInt32LE(80)*9<=cap,'MESH_LIMIT')
    for(let i=96;i<b.length;i+=50)for(let j=0;j<9;j++)tri.push(b.readFloatLE(i+j*4)*s)
  }else for(const line of b.toString().split(/\r?\n/)){
    const [op,...fields]=line.split('#')[0].trim().split(/\s+/)
    if(!op)continue
    if(format==='obj'&&op==='v'||format==='stl'&&op==='vertex'){
      check(fields.length===3&&points.length<cap/3,'INVALID_VERTEX')
      const xyz=fields.map(f=>Number(f)*s)
      if(format==='obj')points.push(xyz)
      else tri.push(...xyz)
    }else if(format==='obj'&&op==='f'){
      check(fields.length===3,'TRIANGLES_REQUIRED')
      for(const f of fields){
        const i=Number(f.split('/')[0]),p=points[i<0?points.length+i:i-1]
        check(p,'INVALID_VERTEX_INDEX')
        tri.push(...p)
      }
    }else check((format==='obj'?['vn','vt','o','g','s','usemtl']:['solid','facet','outer','endloop','endfacet','endsolid']).includes(op),'UNSUPPORTED_MESH_CONTENT')
    check(tri.length<=cap,'MESH_LIMIT')
  }
  return [tri]
}
export async function captureModel(head,recipe,files,load){
  const {source,include=[],model,unit,parts:assignments={}}=recipe
  const taken=new Set()
  let budget=48*1024**2
  async function take(area,file){
    const name=area+'/'+file
    check(typeof file==='string'&&file.length<=90&&/^[\p{L}\p{N}_][\p{L}\p{N} _.-]*$/u.test(file)&&!/[. ]$/.test(file)&&
      !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(file)&&!taken.has(name.toLowerCase()),'UNSAFE_FILE_NAME')
    taken.add(name.toLowerCase())
    const key=area+'/host-'+taken.size+'.bin'
    const bytes=load?await load(key):await read(join(await directory(join(head.folder,area)),file),Math.min(budget,16*1024**2))
    check(bytes.length&&(budget-=bytes.length)>=0,'IMPORT_LIMIT')
    files[key]=bytes
    return bytes
  }
  check(Array.isArray(include)&&include.length<=64,'IMPORT_LIMIT')
  for(const f of [source,...include])await take('design',f)
  const bytes=await take('outputs',model),extension=model.split('.').at(-1).toLowerCase()
  if(extension==='glb')check(!unit||unit==='m','GLB_METRES_REQUIRED')
  const meshes=extension==='glb'?await binary(bytes):triangleFile(bytes,extension,unit)
  check(meshes.length&&meshes.length<=128,'MESH_LIMIT')
  const parts={},measurements={},geometry={},owners=new Map()
  for(const [id,spec] of Object.entries(assignments)){
    check(/^[A-Za-z][\w-]{0,63}$/.test(id)&&spec.meshes?.length&&[spec.material,spec.role,spec.process].every(x=>typeof x==='string'&&x.trim()),'INVALID_PART')
    for(const mesh of spec.meshes){
      check(meshes.some((_,i)=>key(i)===mesh)&&!owners.has(mesh),'INVALID_MESH_ASSIGNMENT')
      owners.set(mesh,id)
    }
  }
  for(const [i,m] of meshes.entries()){
    bounds(m)
    const id=owners.get(key(i))??key(i)
    check(owners.has(key(i))||!Object.hasOwn(assignments,id),'DUPLICATE_MESH_ID')
    const tri=geometry[id]??=[]
    for(const x of m)tri.push(x)
  }
  for(const [id,points] of Object.entries(geometry)){
    const b=bounds(points)
    measurements[id]={bounds_mm:b}
    parts[id]={...assignments[id],id,mesh_sha256:hash(JSON.stringify(points)),size_mm:b.slice(3).map((v,i)=>v-b[i])}
  }
  return {parts,triangles:geometry,result:{report:{collisions:[],status:'DISPLAY_ONLY'},measurements},files:{'model.glb':glb(geometry)}}
}
