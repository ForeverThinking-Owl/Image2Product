import {createCanvas} from '@napi-rs/canvas'
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {createHash} from 'node:crypto'
import {PDFDocument,PDFName,PDFDict,PDFRawStream} from 'pdf-lib'
import {requireValue as check} from '../../skills/image2project/scripts/native/dimensions.mjs'

export const digest=data=>createHash('sha256').update(data).digest('hex')
const clean=s=>s.replace(/\s/g,'')
const number=n=>String(Number(n.toFixed(6)))
const close=(a,b)=>Math.abs(a-b)<.001
const scale=72/25.4
export async function auditBook(bytes,{revision,part,plan},render){
  const parsed=await PDFDocument.load(bytes,{updateMetadata:false})
  check(!parsed.context.trailerInfo.Info&&!parsed.isEncrypted,'PRIVATE_METADATA')
  for(const [,entry] of parsed.context.enumerateIndirectObjects()){
    const dict=entry instanceof PDFRawStream?entry.dict:entry
    if(!(dict instanceof PDFDict))continue
    for(const k of ['OpenAction','AA','JS','JavaScript','EmbeddedFiles','EF','Launch','URI','OCProperties','Metadata','AcroForm','Filespec','RichMedia','XFA','EmbeddedFile'])
      check(!dict.has(PDFName.of(k)),'UNSAFE_PDF_ENTRY')
    if(dict.get(PDFName.Type)?.toString()==='/FontDescriptor')
      check(['FontFile','FontFile2','FontFile3'].some(k=>dict.has(PDFName.of(k))),'UNEMBEDDED_FONT')
  }
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false,isEvalSupported:false,stopAtErrors:true})
  const pages=[]
  try{
    const pdf=await task.promise
    check(pdf.numPages===7&&!await pdf.getAttachments()&&!await pdf.getJSActions(),'INVALID_BOOK')
    const {holes,size_mm:[w,h,d]}=part
    for(let n=1;n<=pdf.numPages;n++){
      const page=await pdf.getPage(n)
      check(!(await page.getAnnotations()).length&&!await page.getJSActions(),'ACTIVE_CONTENT')
      const items=(await page.getTextContent()).items
      const text=clean(items.map(i=>i.str).join(''))
      check(!/[\u0000\ufffd]|https?:\/\/|[A-Z]:[\\/]|\/Users\/|token=/i.test(text),'PRIVATE_OR_MISSING_TEXT')
      const has=t=>check(text.includes(clean(t)),'MISSING_PAGE_CONTENT '+n+' '+t)
      has('测试样张禁止下料')
      has('R'+revision+'/'+n+'of7')
      has(part.id)
      has('mm')
      if(n!==4)has(plan.code)
      if(n===1)for(const word of [plan.date,plan.change,plan.conditions,'图纸目录','三视图与剖面','材料与下料','零件加工','孔位与连接','加工顺序','检验与签收'])has(word)
      if(n===3)for(const word of [plan.material,plan.grain,'毛坯'+[w,h,d].map(number).join('×'),'成品'+[w,h,d].map(number).join('×')])has(word)
      if(n===5){
        has(plan.connection)
        for(const p of holes)has(p.id+'A面平底盲孔最小余厚'+number(d-part.thicknessTolerance-p.depth-p.depthTolerance)+'mm')
      }
      if(n===6)for(const word of [...plan.steps,plan.finish])has(word)
      if(n===7){
        for(const word of [plan.failure,plan.tool,plan.inspection,'实测','判定'])has(word)
        const bounds=(key,value,tol)=>has(key+[value,value-tol,value+tol].map(number).join(''))
        bounds('X',w,plan.xyTolerance)
        bounds('Y',h,plan.xyTolerance)
        bounds('Z',d,part.thicknessTolerance)
        for(const p of holes){
          bounds(p.id+'X',p.x,p.tolerance)
          bounds(p.id+'Y',p.y,p.tolerance)
          bounds(p.id+'Ø',p.diameter,p.diameterTolerance)
          bounds(p.id+'深',p.depth,p.depthTolerance)
        }
      }
      if(n>=5)for(const p of holes)has(p.id)
      const centers=[]
      if([2,4].includes(n)){
        const ops=await page.getOperatorList()
        for(const [i,fn] of ops.fnArray.entries()){
          if(fn!==OPS.constructPath)continue
          const [,paths,box]=ops.argsArray[i]
          if(paths[0].length!==31)continue
          const [x0,y0,x1,y1]=Array.from(box,v=>v/scale)
          centers.push([(x0+x1)/2-(n===2?22:32),(y0+y1)/2-(n===2?122:146),x1-x0,y1-y0])
        }
        check(centers.length===holes.length,'HOLE_COUNT')
        for(const [i,p] of holes.entries()){
          check(centers[i].every((v,j)=>close(v,[p.x,p.y,p.diameter,p.diameter][j])),'HOLE_POSITION')
          if(n===4)has(p.id+number(p.x)+number(p.y)+'Ø'+number(p.diameter)+'±'+number(p.diameterTolerance)+number(p.depth)+'±'+number(p.depthTolerance)+'盲孔±'+number(p.tolerance))
        }
        if(n===4){has('A面正视');has('比例1:1');has('X向右Y向上');has('板厚'+number(d)+'±'+number(part.thicknessTolerance))}
      }
      const viewport=page.getViewport({scale:1.4})
      const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
      await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
      const png=canvas.toBuffer('image/png')
      check(png.length>10000,'BLANK_RENDER')
      if(render)await render(n,png)
      pages.push({page:n,text,centers,render_sha256:digest(png)})
    }
    return {sha256:digest(bytes),revision,pages}
  }finally{await task.destroy()}
}
