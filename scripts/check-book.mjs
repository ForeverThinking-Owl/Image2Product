import {book} from '../skills/image2project/scripts/native/book.mjs'
import {auditBook} from '../skills/image2project/scripts/native/read-book.mjs'
import {writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const out=process.argv[2]
if(out)await mkdir(out,{recursive:true})
const part={profile:{type:'box'},id:'P03',origin_mm:[0,0,0],size_mm:[100,80,18],thicknessTolerance:.2,
  holes:[20,80].map((x,i)=>({id:'H0'+(i+1),face:'A',x,y:20,diameter:6,depth:10,tolerance:.1,through:false,
    depthTolerance:.2,diameterTolerance:.1}))}
const plan={code:'TEST',date:'2026-12-23',conditions:'仅核对版面及孔位，禁止用于加工。',material:'试验板材 MDF，合成等级 T',
  grain:'无方向要求',edges:'none',quantity:1,allowance_mm:0,xyTolerance:.2,
  connection:'独立孔位试件，无配对件、五金或装配工序。',datum:'A 面左下角，向右为 X 正向，向上为 Y 正向。',
  steps:['复核毛坯、板厚及基准，核对第 3 页。','按第 4 页核对两孔位置，确认 A 面和深度。','检查第 5 页所列的孔底余厚和边距。'],
  finish:'本试件无涂装要求。',inspection:'全检，逐项核对闭区间，实测前保持记录栏空白。',
  tool:'外形、孔径和坐标用三坐标测量，孔深用深度规。',failure:'超出任一限值则隔离，并记录超差项目。'}
let previous
for(const revision of [3,4]){
  plan.change=revision===3?'初版，设置两个盲孔。':'H02 的 X 坐标由 80 改为 75 mm。'
  part.holes[1].x=revision===3?80:75
  const input={revision,part,plan}
  const {bytes,index,solid,sections}=await book(input)
  const base=out&&join(out,'COUPON-R'+revision)
  const result=await auditBook(bytes,input,out&&((n,png)=>writeFile(base+'-'+n+'.png',png)))
  if(out){
    await writeFile(base+'.pdf',bytes)
    await writeFile(base+'.json',JSON.stringify({input,index,solid,sections,result},null,2))
  }
  console.log(JSON.stringify({revision,sha256:result.sha256,pages:result.pages.length,sections}))
  if(previous){
    await assert.rejects(auditBook(previous,input),/MISSING_PAGE_CONTENT/)
    const mismatch=structuredClone(input)
    mismatch.part.holes[1].x=20
    await assert.rejects(auditBook(bytes,mismatch),/HOLE_POSITION/)
    mismatch.part.holes[1].x=75
    mismatch.part.holes[1].depth=18
    await assert.rejects(auditBook(bytes,mismatch),/MISSING_PAGE_CONTENT/)
    delete mismatch.plan.material
    await assert.rejects(book(mismatch),/INCOMPLETE_PLAN/)
  }
  previous=bytes
}
