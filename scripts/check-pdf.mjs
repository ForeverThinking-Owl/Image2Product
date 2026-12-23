import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createCanvas} from '@napi-rs/canvas'
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {proofSheets} from '../skills/image2product/scripts/native/sheet.mjs'
import {inspectSolids} from '../skills/image2product/scripts/native/solid.mjs'

const part={profile:{type:'box'},id:'P03',origin_mm:[0,0,0],size_mm:[100,80,18],thicknessTolerance:.2,
  holes:[20,80].map((x,i)=>({id:'H0'+(i+1),face:'A',x,y:20,diameter:6,depth:10,tolerance:.1,through:false,
    depthTolerance:.2,diameterTolerance:.1}))}
const out=process.argv[2]
if(out)await mkdir(out,{recursive:true})
const digest=data=>createHash('sha256').update(data).digest('hex')
const scale=72/25.4
async function read(bytes,revision,expected){
  const task=getDocument({data:bytes.slice(),useSystemFonts:false,isEvalSupported:false,stopAtErrors:true})
  try{
    const pdf=await task.promise
    assert.equal(pdf.numPages,1)
    assert.ok(!await pdf.getAttachments())
    assert.ok(!await pdf.getJSActions())
    const page=await pdf.getPage(1)
    assert.deepEqual(await page.getAnnotations(),[])
    const text=(await page.getTextContent()).items.map(i=>i.str).join('').replace(/\s/g,'')
    for(const token of ['测试样张禁止下料','A面正视','板厚18±0.2mm','比例1:1','R'+revision+'/1of1'])
      assert.ok(text.includes(token),token)
    const ops=await page.getOperatorList()
    const centers=[]
    for(const [i,fn] of ops.fnArray.entries()){
      if(fn!==OPS.constructPath)continue
      const [,paths,box]=ops.argsArray[i]
      if(paths[0].length!==31)continue
      const [x0,y0,x1,y1]=Array.from(box,x=>x/scale)
      centers.push([(x0+x1)/2-32,(y0+y1)/2-146,x1-x0,y1-y0])
    }
    assert.equal(centers.length,2)
    for(const [i,x] of [20,expected].entries()){
      assert.ok(centers[i].every((v,j)=>Math.abs(v-[x,20,6,6][j])<.001),'HOLE_POSITION')
      assert.ok(text.includes('H0'+(i+1)+x+'20Ø6±0.110±0.2盲孔±0.1'),'HOLE_TYPE_OR_DEPTH')
    }
    const viewport=page.getViewport({scale:1.4})
    const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
    const png=canvas.toBuffer('image/png')
    assert.ok(png.length>10000)
    if(out){
      await writeFile(join(out,'TEST-R'+revision+'.pdf'),bytes)
      await writeFile(join(out,'TEST-R'+revision+'.png'),png)
    }
    return {revision,sha256:digest(bytes),text,centers,render_sha256:digest(png)}
  }finally{await task.destroy()}
}
for(const revision of [3,4]){
  const x=revision===3?80:75
  part.holes[1].x=x
  const {report}=await inspectSolids({parts:{P03:part}})
  assert.ok(Math.abs(report[0].read_mm3-(144000-180*Math.PI))<1e-6)
  const bytes=await proofSheets({revision,parts:[part]})
  console.log(JSON.stringify(await read(bytes,revision,x)))
}
const changed=await proofSheets({revision:3,parts:[part]})
await assert.rejects(read(changed,3,80),/HOLE_POSITION/)
Object.assign(part.holes[1],{through:true,depth:18,x:80})
await assert.rejects(read(await proofSheets({revision:3,parts:[part]}),3,80),/HOLE_TYPE_OR_DEPTH/)
part.holes[1].x=20
await assert.rejects(proofSheets({revision:3,parts:[part]}),/NEEDS_DETAIL_VIEW/)
console.log(JSON.stringify({rejected:['misplaced hole','through instead of blind','overlapping holes']}))
