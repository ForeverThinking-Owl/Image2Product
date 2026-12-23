import {lib,reader} from './pdf-deps.mjs'
import {createHash} from 'node:crypto'
const {PDFDocument,PDFName,PDFDict,PDFRawStream}=lib
import {requireValue as check} from './dimensions.mjs'

export const digest=data=>createHash('sha256').update(data).digest('hex')
const clean=s=>s.replace(/\s/g,'')
const number=n=>String(Number(n.toFixed(6)))
const close=(a,b)=>Math.abs(a-b)<.001
const scale=72/25.4
export async function auditBook(bytes,{revision,part,plan,pair},render,proof=true){
  const {createCanvas,getDocument,OPS}=await reader()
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
    check(pdf.numPages===(pair?10:7)&&!await pdf.getAttachments()&&!await pdf.getJSActions(),'INVALID_BOOK')
    const {holes,size_mm:[w,h,d]}=part
    for(let n=1;n<=pdf.numPages;n++){
      const page=await pdf.getPage(n)
      check(!(await page.getAnnotations()).length&&!await page.getJSActions(),'ACTIVE_CONTENT')
      const items=(await page.getTextContent()).items
      const text=clean(items.map(i=>i.str).join(''))
      check(!/[\u0000\ufffd]|https?:\/\/|[A-Z]:[\\/]|\/Users\/|token=/i.test(text),'PRIVATE_OR_MISSING_TEXT')
      const has=t=>check(text.includes(clean(t)),'MISSING_PAGE_CONTENT '+n+' '+t)
      has(proof?'测试样张禁止下料':'设计图纸未授权生产')
      has('R'+revision+'/'+n+'of'+pdf.numPages)
      const centers=[]
      if(pair){
        const [a,b]=pair.plates
        if(n!==4&&n!==5){has(plan.code);has(a.id);has(b.id)}
        if(n===1)for(const s of [plan.date,plan.change,plan.nonStructuralBasis,plan.conditions])has(s)
        if(n===2||n===4||n===5){
          const plate=n===5?b:a
          const [w,h,d]=plate.size_mm
          const ratio=[1,2,5,10,20,50,100].find(k=>n===2?(w+h)/k<=158&&w/k<=118&&h/k<=86&&(a.size_mm[2]+b.size_mm[2])/k<=32:w/k<=150&&h/k<=102)
          has('比例1:'+ratio)
          if(n!==2){has(plate.id);has(n===4?'A面正视':'B面正视');has('板厚'+number(d)+'±'+number(plate.thicknessTolerance))}
          const ops=await page.getOperatorList()
          for(const [i,fn] of ops.fnArray.entries()){
            if(fn!==OPS.constructPath)continue
            const [,paths,box]=ops.argsArray[i]
            if(paths[0].length!==31)continue
            const [x0,y0,x1,y1]=Array.from(box,v=>v/scale)
            centers.push([((x0+x1)/2-(n===2?20:32))*ratio,((y0+y1)/2-(n===2?130:146))*ratio,(x1-x0)*ratio])
          }
          check(centers.length===2,'PAIR_HOLE_COUNT')
          for(const [i,hole] of plate.holes.entries()){
            check(centers[i].every((v,j)=>close(v,[n===5?w-hole.x:hole.x,hole.y,hole.diameter][j])),'PAIR_HOLE_POSITION')
            if(n!==2)has(hole.id+number(hole.x)+number(hole.y)+'Ø'+number(hole.diameter)+'±'+number(hole.tolerance)+number(hole.depth)+'±'+number(hole.tolerance)+'盲孔±'+number(hole.tolerance))
          }
        }
        if(n===3){
          has(plan.material);has(plan.grain)
          for(const p of [a,b])has(p.id+p.size_mm.map(number).join('×'))
        }
        if(n===6)for(const f of pair.interfaces){has(f.id);has('最坏闭合间隙'+f.axial.gap_mm+'允许'+f.axial.allowed_mm)}
        if(n===7)for(const s of [plan.fixture,plan.bonding,plan.finish,...plan.steps])has(s)
        if(n>=8){
          for(const s of [plan.inspection,plan.tool,plan.failure,'实测','判定'])has(s)
          const mark=(k,v,t)=>has(k+[v,v-t,v+t].map(number).join(''))
          if(n===10)for(const j of pair.js){
            mark(j.id+'Ø',j.diameter_mm,j.tolerance_mm)
            mark(j.id+'L',j.engagement_mm[0]+j.engagement_mm[1],j.tolerance_mm)
            mark(j.id+'外露',j.preinstall.exposed_mm,j.tolerance_mm)
          }else{
            const plate=pair.plates[n-8]
            for(const [i,v] of plate.size_mm.entries())mark('XYZ'[i],v,i===2?plate.thicknessTolerance:plan.xyTolerance)
            for(const p of plate.holes)for(const [k,v] of [['X',p.x],['Y',p.y],['Ø',p.diameter],['深',p.depth]])mark(p.id+k,v,p.tolerance)
          }
        }
      }else{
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
      if([2,4].includes(n)){
        const ratio=[1,2,5,10,20,50,100].find(k=>n===2?w/k<=125&&h/k<=85&&d/k<=25&&(h+d)/k<=98:w/k<=150&&h/k<=102)
        has('比例1:'+ratio)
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
          check(centers[i].every((v,j)=>close(v*ratio,[p.x,p.y,p.diameter,p.diameter][j])),'HOLE_POSITION')
          if(n===4)has(p.id+number(p.x)+number(p.y)+'Ø'+number(p.diameter)+'±'+number(p.diameterTolerance)+number(p.depth)+'±'+number(p.depthTolerance)+'盲孔±'+number(p.tolerance))
        }
        if(n===4){has('A面正视');has('X向右Y向上');has('板厚'+number(d)+'±'+number(part.thicknessTolerance))}
      }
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
