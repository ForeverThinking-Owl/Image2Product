import {lib,reader} from './pdf-deps.mjs'
import {createHash} from 'node:crypto'
const {PDFDocument,PDFName,PDFDict,PDFRawStream}=lib
import {requireValue as check} from './dimensions.mjs'

export const digest=data=>createHash('sha256').update(data).digest('hex')
const clean=s=>s.replace(/\s/g,'')
const number=n=>String(Number(n.toFixed(6)))
const close=(a,b)=>Math.abs(a-b)<.001
const scale=72/25.4
export async function auditBook(bytes,{revision,part,plan,pair,assembly,delta},render,proof=true){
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
    check(pdf.numPages===(assembly?assembly.boards.length+7:pair?10:7)&&!await pdf.getAttachments()&&!await pdf.getJSActions(),'INVALID_BOOK')
    const {holes,size_mm:[w,h,d]}=part??{size_mm:[]}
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
      if(assembly)await auditCasePage(page,n,assembly,delta,has,centers,OPS)
      else if(pair){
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

async function auditCasePage(page,n,assembly,delta,has,centers,OPS){
  const {boards,pins,input,plan:f,opening,tests}=assembly
  const {width_mm:w,height_mm:h,depth_mm:d,thickness_mm:t}=input
  const total=boards.length+7
  const refs=id=>boards.findIndex(b=>b.id===id)+4
  const sizes=a=>a.map(number).join('×')
  const limits=(x,e)=>number(x)+'±'+number(e)
  const operators=await page.getOperatorList()
  const paths=[]
  for(const [i,fn] of operators.fnArray.entries()){
    if(fn!==OPS.constructPath)continue
    const [,list,box]=operators.argsArray[i],path=list[0]
    const [x,y,u,v]=Array.from(box,z=>z/scale)
    if(path.length===31)centers.push([(x+u)/2,(y+v)/2,u-x,v-y])
    if(path.length===9)paths.push(Array.from(path.slice(3),z=>z/scale))
  }
  has(f.code+'-'+n)
  has(f.date)
  const b=boards[n-4]
  if(n===1){
    has(assembly.openings.map(number).join('/'));has(delta);has(sizes([w,d,h]));has(f.conditions)
    for(const k of ['stock','hardware','strength','stability'])has(f.basis[k])
    boards.forEach(p=>has(p.id))
  }else if(n===2){
    has(sizes([w,d,h]));has('净跨度'+number(w-2*t));has('净高'+number(opening))
    const ratio=[1,2,4,5,8,10,15,20,25,30,40].find(k=>(w+2*d)/k<=232&&(h+d)/k<=152)
    const x=26,y=61+d/ratio,u=x+w/ratio+28,top=y+h/ratio
    const vector=(a,b,c,d)=>check(paths.some(p=>[p[1],p[2],p[4],p[5]].every((z,j)=>close(z,[a,b,c,d][j]))),'CASE_PROJECTION')
    vector(x,top+6,x+w/ratio,top+6)
    vector(x-5,y,x-5,top)
    vector(u,top+6,u+d/ratio,top+6)
    vector(321,149,371,149)
    for(const p of boards.slice(2)){
      has(p.id+number(p.origin_mm[2])+'页'+refs(p.id))
      const level=y+p.origin_mm[2]/ratio
      vector(x+t/ratio,level,x+(w-t)/ratio,level)
      vector(x+t/ratio,level+t/ratio,x+(w-t)/ratio,level+t/ratio)
    }
    const shape=boards[1].shape
    for(const [i,[a,b]] of shape.entries()){
      const [c,z]=shape[(i+1)%shape.length]
      vector(u+a/ratio,y+b/ratio,u+c/ratio,y+z/ratio)
    }
    const left=boards[0].shape
    for(const [i,[a,b]] of left.entries()){
      const [c,z]=left[(i+1)%left.length]
      vector(u+16+(2*d-a)/ratio,y+b/ratio,u+16+(2*d-c)/ratio,y+z/ratio)
    }
    for(const word of ['左视','X'+number(w),'Y'+number(d),'Z'+number(h),'比例1:'+ratio])has(word)
    for(const offset of [t,w-t])vector(x+offset/ratio,36,x+offset/ratio,36+d/ratio)
    vector(321+(t-f.side_depth_mm)/2,75,321+(t+f.end_depth_mm)/2,75)
    for(const word of ['A-A','俯视','右视','正视','J02LA'])has(word)
  }else if(n===3){
    has(input.material);has(f.grain);has(f.pinMaterial);has('共'+pins.length+'件')
    for(const p of boards){has(p.id);has(sizes(p.finish)+sizes(p.blank)+number(p.mass_kg)+refs(p.id)+p.bores.length)}
  }else if(b){
    const side=b.role==='support',height=side?h:t
    const k=[1,2,4,5,8,10,15,20,25,30,40].find(r=>d/r<=107&&height/r<=128)
    has('比例1:'+k);has(b.id);has('成品'+sizes(b.finish));has('孔径、孔深±'+number(f.tol_mm));has('平底盲孔')
    check(centers.length===b.bores.length,'CASE_HOLE_COUNT')
    for(const [i,q] of b.bores.entries()){
      has(q.id+q.face+number(q.u)+number(q.v)+'Ø'+number(q.dia)+number(q.depth)+q.mate+refs(q.mate))
      const [x,y,a,c]=centers[i]
      check([(x-24)*k,(y-88)*k,a*k,c*k].every((v,j)=>Math.abs(v-[q.u,q.v,q.dia,q.dia][j])<.004),'CASE_HOLE_GEOMETRY')
    }
    if(side)for(const [i,[x,y]] of b.shape.entries()){
      const [u,v]=b.shape[(i+1)%b.shape.length]
      has(String(i+1)+number(x)+number(y))
      check(paths.some(p=>[p[1],p[2],p[4],p[5]].every((value,j)=>close(value,[24+x/k,88+y/k,24+u/k,88+v/k][j]))),'CASE_CONTOUR')
    }
  }else if(n===total-3){
    for(const p of pins)has(p.id+p.b+refs(p.b)+p.s+refs(p.s)+number(p.y)+number(p.z)+limits(f.side_depth_mm,f.tol_mm)+
      limits(f.side_depth_mm+f.bottom_mm,f.tol_mm)+p.axial.gap_mm+p.axial.allowed_mm)
  }else if(n===total-2){
    for(const v of [f.process,f.fixture,f.bonding,f.finish,'S01','S02'])has(v)
  }else if(n===total-1){
    for(const r of tests)has(number(r.value)+number(r.limit))
  }else{
    for(const word of [f.tool,f.inspection,f.failure,'签名','实测','判定'])has(word)
    for(const [id,val] of [['孔径',f.pin_mm+2*f.radial_mm],['横板孔深',f.end_depth_mm+f.bottom_mm],['侧板孔深',f.side_depth_mm+f.bottom_mm]])
      has(id+number(val)+number(val-f.tol_mm)+number(val+f.tol_mm))
  }
}
