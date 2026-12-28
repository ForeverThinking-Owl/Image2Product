// Only frozen world coordinates from a revision's STEP-derived GLB are accepted.
import {crc32} from 'node:zlib'
import {requireValue as check} from '../engineering/dimensions.mjs'
import {hash,pbr} from '../engineering/cad.mjs'
import {meshes} from '../engineering/mesh.mjs'
import {bytesAt,snapshot} from '../design/journal.mjs'

export const budget={bounds_mm:0.11,relative_volume:0.02,weld_mm:1e-6}
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d]
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export function inspect(tri,ref){
  const vertices=[],faces=[],ids=new Map(),edges=new Map()
  const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x)
  let volume=0
  check(tri.length>0&&tri.length%9===0&&tri.every(Number.isFinite),'INVALID_TRIANGLES')
  function vertex(offset){
    const v=tri.slice(offset,offset+3),key=v.map(x=>Math.round(x/budget.weld_mm)).join(',')
    if(ids.has(key))return ids.get(key)
    v.forEach((x,i)=>{min[i]=Math.min(min[i],x);max[i]=Math.max(max[i],x)})
    ids.set(key,vertices.length)
    return vertices.push(v)-1
  }
  for(let i=0;i<tri.length;i+=9){
    const f=[vertex(i),vertex(i+3),vertex(i+6)]
    const [a,b,c]=f.map(k=>vertices[k])
    const n=cross(sub(b,a),sub(c,a)),len=Math.hypot(...n)
    check(len>0,'DEGENERATE_TRIANGLE')
    volume+=dot(sub(a,vertices[0]),n)/6
    for(const [j,u] of f.entries()){
      const v=f[(j+1)%3],key=Math.min(u,v)*2**24+Math.max(u,v)
      const dir=u<v?1:-1
      if(edges.has(key)){
        check(edges.get(key)===-dir,'MESH_WINDING')
        edges.set(key,0)
      }else edges.set(key,dir)
    }
    faces.push(f)
  }
  for(const d of edges.values())check(d===0,'OPEN_MESH')
  const bounds_mm=[...min,...max],delta_mm=sub(bounds_mm,ref.bounds_mm)
  const delta_mm3=volume-ref.read_mm3
  check(delta_mm.every(v=>Math.abs(v)<=budget.bounds_mm)&&volume>0&&Math.abs(delta_mm3)<=ref.read_mm3*budget.relative_volume,'MESH_DEVIATION')
  return {vertices,faces,measurement:{id:ref.id,bounds_mm,delta_mm,volume_mm3:volume,delta_mm3,triangles:faces.length}}
}
function stl(tri,id,pin){
  const out=Buffer.alloc(84+50*tri.length/9)
  out.write(('I2P mm world '+pin.slice(0,16)+' '+id).slice(0,80))
  out.writeUInt32LE(tri.length/9,80)
  for(let i=0,pos=84;i<tri.length;i+=9,pos+=50){
    const a=tri.slice(i,i+3),n=cross(sub(tri.slice(i+3,i+6),a),sub(tri.slice(i+6,i+9),a))
    const len=Math.hypot(...n)
    ;[...n.map(x=>x/len),...tri.slice(i,i+9)].forEach((v,j)=>out.writeFloatLE(v,pos+j*4))
  }
  return out
}
export function readStl(data){
  check(data.length>=84&&data.length===84+50*data.readUInt32LE(80),'STL_LENGTH')
  const tri=[]
  for(let p=84;p<data.length;p+=50){
    const v=Array.from({length:12},(_,i)=>data.readFloatLE(p+4*i))
    const [n,a,b,c]=[0,3,6,9].map(j=>v.slice(j,j+3))
    check(v.every(Number.isFinite)&&dot(n,cross(sub(b,a),sub(c,a)))>0,'INVALID_STL_NORMAL')
    tri.push(...a,...b,...c)
  }
  return tri
}
// Single-disk ZIP32, STORED entries only. Fixed DOS date for reproducible historical downloads.
export function zip(files){
  const blocks=[],directory=[]
  let offset=0
  for(const [name,data] of Object.entries(files)){
    const key=Buffer.from(name),h=Buffer.alloc(30),central=Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(33,12)
    h.writeUInt32LE(crc32(data),14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(data.length,22)
    h.writeUInt16LE(key.length,26)
    central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);h.copy(central,6,4,30)
    central.writeUInt32LE(offset,42)
    directory.push(central,key);blocks.push(h,key,data)
    offset+=h.length+key.length+data.length
  }
  const end=Buffer.alloc(22),index=Buffer.concat(directory)
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(directory.length/2,8);end.writeUInt16LE(directory.length/2,10)
  end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...blocks,index,end])
}
const types='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'
const rels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function threeMF(parts,cmf,pin){
  const objects=[],build=[],base=[]
  for(const [i,{id,vertices,faces}] of parts.entries()){
    const mat=cmf[id]
    base.push(`<base name="${xml(mat.material_id)}" displaycolor="${mat.color_hex}"/>`)
    const v=vertices.map(([x,y,z])=>`<vertex x="${x}" y="${y}" z="${z}"/>`).join('')
    const t=faces.map(([a,b,c])=>`<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')
    objects.push(`<object id="${i+2}" name="${xml(id)}" type="model" pid="1" pindex="${i}"><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`)
    build.push(`<item objectid="${i+2}"/>`)
  }
  const model=`<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${pin}</metadata><resources><basematerials id="1">${base.join('')}</basematerials>${objects.join('')}</resources><build>${build.join('')}</build></model>`
  const data=zip({'[Content_Types].xml':Buffer.from(types),'_rels/.rels':Buffer.from(rels),'3D/3dmodel.model':Buffer.from(model)})
  verify3mf(data,parts,pin,cmf)
  return data
}
// Strict reader for our generated Core 1.3.0 subset. Never unpacks external paths.
export function verify3mf(data,parts,pin,cmf){
  const fail='INVALID_3MF',end=data.length-22
  check(end>=0&&data.readUInt32LE(end)===0x06054b50&&data.readUInt16LE(end+10)===3,fail)
  let offset=data.readUInt32LE(end+16)
  const files={}
  for(let i=0;i<3;i++){
    const h=data.readUInt32LE(offset+42),l=data.readUInt16LE(offset+28),size=data.readUInt32LE(offset+20)
    const name=data.toString('utf8',offset+46,offset+46+l)
    const bytes=data.subarray(h+30+l,h+30+l+size)
    check(data.readUInt32LE(offset)===0x02014b50&&data.readUInt32LE(h)===0x04034b50&&data.toString('utf8',h+30,h+30+l)===name&&
      bytes.length===size&&crc32(bytes)===data.readUInt32LE(offset+16)&&crc32(bytes)===data.readUInt32LE(h+14),fail)
    files[name]=bytes.toString()
    offset+=46+l
  }
  const model=files['3D/3dmodel.model']
  check(offset===end&&files['[Content_Types].xml']===types&&files['_rels/.rels']===rels&&model?.startsWith('<model unit="millimeter"')&&model.includes('>'+pin+'</metadata>'),fail)
  const items=[...model.matchAll(/<item objectid="(\d+)"\/>/g)]
  const objects=[...model.matchAll(/<object id="(\d+)" name="([^"]+)" type="model" pid="1" pindex="(\d+)"><mesh><vertices>(.*?)<\/vertices><triangles>(.*?)<\/triangles><\/mesh><\/object>/g)]
  check(parts.length===items.length&&objects.length===items.length,fail)
  const bases=parts.map(({id})=>{
    const m=cmf?.[id]
    check(m?.material_id&&m.color_hex,'INVALID_3MF_MATERIAL '+id)
    return '<base name="'+xml(m.material_id)+'" displaycolor="'+m.color_hex+'"/>'
  })
  const resources='<basematerials id="1">'+bases.join('')+'</basematerials>'+objects.map(o=>o[0]).join('')
  check(model.endsWith('<metadata name="Title">'+pin+'</metadata><resources>'+resources+'</resources><build>'+items.map(t=>t[0]).join('')+'</build></model>'),'INVALID_3MF_RESOURCES')
  objects.forEach(([,oid,id,k,v,t],i)=>{
    const p=parts[i]
    check(oid===items[i][1]&&+oid===i+2&&id===xml(p.id)&&+k===i,fail)
    for(const [raw,re,expected] of [[v,/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g,p.vertices],[t,/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g,p.faces]]){
      let j=0,n=0
      for(const m of raw.matchAll(re)){
        const row=expected[j++]
        check(row&&row.every((x,a)=>x===+m[a+1]),fail)
        n+=m[0].length
      }
      check(j===expected.length&&n===raw.length,fail)
    }
  })
}
export async function frozen(item){
  const model=await snapshot(item),step=await bytesAt(item,'outputs/assembly.step'),glb=await bytesAt(item,'outputs/model.glb')
  const {report,artifacts}=JSON.parse(await bytesAt(item,'outputs/geometry.json'))
  const {cmf}=JSON.parse(await bytesAt(item,'design/delivery.json'))
  check(hash(step)===artifacts['assembly.step'].sha256&&hash(glb)===artifacts['model.glb'].sha256,'REVISION_FILES_CHANGED')
  const tri=meshes(glb),ids=Object.keys(model.parts)
  check(report.ok&&report.step_solids===ids.length&&report.members.length===ids.length&&Object.keys(tri).length===ids.length&&
    ids.every(id=>Object.hasOwn(tri,id)&&cmf[id]?.material_id&&report.members.some(r=>r.id===id&&r.read_mm3>0)),'INCOMPLETE_PART_MAPPING')
  return {item,model,step,glb,report,cmf,tri,ids}
}
export function machine(src,kind){
  const {report,ids,tri,cmf,item,glb,step}=src
  if(kind==='step')return {files:{'assembly.step':step},unit:'mm',readback:report.members,static_pairs:report.static_pairs}
  const parts=ids.map(id=>{
    const ref=report.members.find(r=>r.id===id)
    return {id,ref,...inspect(tri[id],ref)}
  })
  const readback=parts.map(p=>p.measurement)
  if(kind==='glb'){
    const doc=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
    check(doc.nodes.length===ids.length&&doc.materials?.length===ids.length,'INCOMPLETE_PART_MAPPING')
    for(const node of doc.nodes){
      check(doc.meshes[node.mesh].primitives.length===1&&Object.hasOwn(cmf,node.name),'INCOMPLETE_PART_MAPPING')
      const idx=doc.meshes[node.mesh].primitives[0].material
      check(JSON.stringify(doc.materials[idx])===JSON.stringify(pbr(cmf[node.name])),'MATERIAL_MISMATCH '+node.name)
    }
    return {files:{'model.glb':glb},unit:'m',axis:'X,Z,-Y',material:'sRGB to linear PBR, opaque',readback}
  }
  if(kind==='3mf')return {files:{'assembly.3mf':threeMF(parts,cmf,item.pin)},unit:'mm',core:'1.3.0',readback}
  check(kind==='stl','UNKNOWN_FORMAT')
  const files={}
  for(const [i,p] of parts.entries()){
    const bytes=stl(tri[p.id],p.id,item.pin)
    p.measurement=inspect(readStl(bytes),p.ref).measurement
    files[(i+1)+'-'+p.id+'.stl']=bytes
  }
  return {files,unit:'mm (import setting)',readback:parts.map(p=>p.measurement)}
}
