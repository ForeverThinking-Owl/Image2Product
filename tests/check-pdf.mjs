// Verify real, versioned delivery bytes in an isolated automated fixture.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {inspect,readStl,verify3mf,zip} from '../src/delivery/machine.mjs'
import {meshes} from '../src/engineering/mesh.mjs'
import { createSession } from '../src/agent/session.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const dir=await mkdtemp(join(tmpdir(),'i2p-pdf-'))
const session=await createSession({env:{I2P_HOME:dir}})
try {
  const {project_id}=await session.call('start_product',{brief:'测量装配零件材料检验图纸'.repeat(15)})
  const candidate_id='pair'
  const parts_spec=['ABS','PP'].map((material_id,i)=>({id:'Part'+i,shape:'box',material_id,
    size_mm:[100,80,18],origin_mm:[0,0,i*18],holes:[{id:'H',x:20,y:20,diameter:6,depth:10}]}))
  await session.call('create_candidate',{project_id,candidate_id,request_id:'create',label:'PDF',parameters:{parts_spec}})
  const url=new URL((await session.call('open_living_workspace',{project_id})).workspace_url)
  const post=async(op,args={})=>{
    const res=await fetch(new URL(op,url),{method:'POST',headers:{origin:url.origin,'content-type':'application/json'},
      body:JSON.stringify({project_id,candidate_id,...args})})
    const result=await res.json()
    assert.ok(result.ok,JSON.stringify(result).slice(0,120))
    return result
  }
  const mesh=await post('mesh',{live_draft:true})
  const guard={expected_revision:mesh.revision,expected_revision_sha256:mesh.revision_sha256,
    expected_draft_seq:mesh.draft_seq,expected_draft_digest:mesh.draft_digest}
  const {preview_sha256,decision_id}=await post('preview-draft',guard)
  await post('commit-draft',{...guard,preview_sha256,decision_id,confirmed:true})
  const pkg=await session.call('export_pdf_package',{project_id})
  assert.ok(pkg.ok)
  const manifest=JSON.parse(await readFile(pkg.manifest_path))
  assert.deepEqual(Object.keys(manifest.formats).sort(),['3mf','glb','pdf','step','stl'])
  assert.equal(manifest.production_release,'NONE')
  const refs=manifest.formats.step.readback
  const glb=await readFile(pkg.glb_path)
  const g=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
  const tri=meshes(glb)
  assert.deepEqual(g.materials.map(m=>m.name),['ABS','PP'])
  const parts=refs.map(ref=>({id:ref.id,...inspect(tri[ref.id],ref)}))
  const pkg3=await readFile(pkg['3mf_path'])
  verify3mf(pkg3,parts,pkg.revision_sha256)
  for(const [source,ps,sha] of [[pkg3,parts.slice(1),pkg.revision_sha256],[pkg3,parts,'wrong'],[zip({'fake.model':Buffer.from('fake')}),parts,pkg.revision_sha256]])
    assert.throws(()=>verify3mf(source,ps,sha),/INVALID_3MF/)
  const broken=Buffer.from(pkg3)
  broken[broken.indexOf('Relationship Target')]=0
  assert.throws(()=>verify3mf(broken,parts,pkg.revision_sha256),/INVALID_3MF/)
  const stl=await readFile(pkg.stl_paths[0])
  assert.equal(stl.length,84+stl.readUInt32LE(80)*50)
  assert.throws(()=>readStl(stl.subarray(1)),/STL_LENGTH/)
  const faces=readStl(stl)
  inspect(faces,refs[0])
  assert.throws(()=>inspect(faces.slice(9),refs[0]),/OPEN_MESH/)
  assert.throws(()=>inspect([...faces.slice(3,6),...faces.slice(0,3),...faces.slice(6)],refs[0]),/MESH_WINDING/)
  assert.throws(()=>inspect(faces.map(x=>x*1000),refs[0]),/MESH_DEVIATION/)
  assert.throws(()=>inspect(faces.map((x,i)=>i%3?x:-x),refs[0]),/MESH_DEVIATION/)
  await assert.rejects(session.call('export_pdf_package',{project_id,export_revision_sha256:'0'.repeat(64)}),/REVISION_NOT_FOUND/)
  const bytes=await readFile(pkg.pdf_path)
  assert.equal(hash(bytes),manifest.deliverables.pdf_document.sha256)
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false,isEvalSupported:false,stopAtErrors:true})
  const pages=[]
  try {
    const pdf=await task.promise
    assert.equal(pdf.numPages,manifest.deliverables.pdf_document.pages)
    assert.ok(pdf.numPages>=4)
    assert.ok(!await pdf.getAttachments() && !await pdf.getJSActions())
    let text=''
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i)
      assert.deepEqual(await page.getAnnotations(),[])
      text+=(await page.getTextContent()).items.map(it=>it.str).join('')
      const viewport=page.getViewport({scale:1})
      const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
      const ctx=canvas.getContext('2d')
      await page.render({canvasContext:ctx,viewport}).promise
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
      let ink=0
      for(let n=0;n<pixels.length;n+=4)if(pixels[n]<180&&pixels[n+3])ink++
      assert.ok(ink>500,'empty page '+i)
      pages.push(hash(canvas.toBuffer('image/png')))
    }
    assert.equal(new Set(pages).size,pages.length)
    text=text.replace(/\s/g,'')
    assert.ok(text.includes('R1')&&text.includes(pkg.revision_sha256.slice(0,24)))
    assert.equal(text.match(/X20Y20DIA6DEPTH10BLINDA/g)?.length,2)
    assert.ok(text.includes('测量装配'))
    assert.ok(text.includes('NOTTOSCALE')&&text.includes('REVIEWONLY'))
    assert.deepEqual(text.match(/BOM\[[^\]]+\]/g)?.sort(),['BOM[Part0|ABS]','BOM[Part1|PP]'])
  } finally {await task.destroy()}
  const snapshot=join(dir,'Projects-v2',project_id,'.image2product','history',pkg.revision_sha256,'outputs','model.glb')
  await writeFile(snapshot,'tampered')
  await assert.rejects(session.call('export_pdf_package',{project_id}),/PROJECT_DIGEST_MISMATCH/)
  console.log(JSON.stringify({revision:pkg.revision_sha256,pdf:hash(bytes),pages,tamper_rejected:true}))
}finally{
  await session.close()
  await rm(dir,{recursive:true,force:true})
}
