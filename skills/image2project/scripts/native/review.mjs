// Incomplete assemblies get an internal, revision-bound review. Never issue a download ticket here.
import {lib,reader} from './pdf-deps.mjs'
import {lettering} from './sheet.mjs'
import {requireValue as check} from './dimensions.mjs'
import {meshes} from './observe.mjs'
import {bounds,hash} from './cad.mjs'
import {bytesAt,pinned,guard} from './journal.mjs'
import {readHead} from './store.mjs'

const pt=72/25.4
const num=n=>Number(n.toFixed(6)).toString()
const vec=v=>v.map(num).join(' × ')
const headings=['版本与图页','总装投影与剖面','用料与下料','零件轮廓','连接与孔位','加工与装配','检验与待核对项']
const point=(p,i,j)=>[p[i],p[j]]
function projection(page,values,base,i,j,x,y,width,height,cut=false){
  const factor=Math.min(width/(base[i+3]-base[i]),height/(base[j+3]-base[j]))
  const map=p=>[(x+(p[0]-base[i])*factor)*pt,(y+(p[1]-base[j])*factor)*pt]
  const edges=new Map()
  const section=(base[1]+base[4])/2
  for(const v of Object.values(values))for(let n=0;n<v.length;n+=9){
    const points=[0,3,6].map(k=>v.slice(n+k,n+k+3))
    const cross=[]
    for(let k=0;k<3;k++){
      const a=points[k],b=points[(k+1)%3]
      if(cut){
        if((a[1]<section)!==(b[1]<section))cross.push(a.map((t,m)=>t+(section-a[1])/(b[1]-a[1])*(b[m]-t)))
        continue
      }
      const p=point(a,i,j),q=point(b,i,j),r=point(points[(k+2)%3],i,j)
      const side=Math.sign((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]))
      if(!side)continue
      const key=[a.join(),b.join()].sort().join('|')
      const prev=edges.get(key)
      if(prev&&prev.side===side)edges.delete(key)
      else edges.set(key,{p,q,side})
    }
    if(cross.length===2)edges.set(edges.size,{p:point(cross[0],i,j),q:point(cross[1],i,j)})
  }
  check(edges.size<12000,'REVIEW_DETAIL_LIMIT')
  for(const {p,q} of edges.values()){
    const [x,y]=map(p),[a,b]=map(q)
    page.drawLine({start:{x,y},end:{x:a,y:b},thickness:.28*pt})
  }
}
function chapterRows(d){
  const rows=Array.from({length:7},()=>[])
  const links=d.ir?.connections??d.inputs.connections??{}
  for(const [id,p] of Object.entries(d.parts)){
    const panel=d.ir?.parts[id]
    rows[2].push([id,1,p.material,vec(panel?.finished_mm??p.size_mm),panel?'毛坯 '+vec(panel.blank_mm):'毛坯待核对'])
    if(panel)rows[2].push([id,'局部轴',panel.axes,'封边',...Object.entries(panel.bands).map(([k,v])=>k+'='+v)])
    rows[3].push([id,p.profile.type,'原点',vec(p.origin_mm),'尺寸',vec(p.size_mm)])
    for(const [i,a] of (p.axes??[]).entries())rows[3].push([id,'XYZ'[i],vec(a)])
    const curve=p.profile.path?.map(([x,y])=>[x*p.size_mm[0],y*p.size_mm[1]])??p.profile.points_mm??[]
    for(const [i,pos] of curve.entries())rows[3].push([id,p.profile.path?'三次贝塞尔':'多边形','P'+i,vec(pos)])
    if(p.profile.type==='cylinder')rows[3].push([id,'Ø'+num(p.size_mm[0]),'L'+num(p.size_mm[2])])
    for(const op of [...(p.holes??[]),...(p.machining??[])])rows[4].push([id,op.joint??op.id,op.kind??'hole',op.face,
      vec(op.center_mm??[op.x,op.y]),op.size_mm?vec(op.size_mm):'Ø'+num(op.diameter_mm??op.diameter),'深度 '+num(op.depth_mm??op.depth)])
    if(p.process)rows[5].push([id,p.process])
  }
  for(const [id,j] of Object.entries(links)){
    rows[4].push([id,...j.parts,j.joint_type??j.method,j.status??''])
    if(j.anchor_mm)rows[4].push([id,'基准',vec(j.anchor_mm),'侧隙',j.side_gap_mm,'底隙',j.bottom_gap_mm,'公差',j.tolerance_mm])
    for(const f of j.fittings??[])rows[4].push([f.id,'候选坐标',vec(f.point_mm)])
  }
  for(const op of d.operations){
    rows[5].push([op.id,op.kind??op.values.kind??'hole',...op.part_ids,op.values.fitting??op.values.joint??''])
    if(op.predecessors?.length)rows[5].push([op.id,'前置',...op.predecessors])
  }
  for(const r of d.interfaces??[])if(r.axial)rows[6].push([r.id,r.axial.receiver,'最坏间隙',r.axial.gap_mm,'允许',r.axial.allowed_mm,'超限',r.axial.excess_mm])
  for(const r of d.blockers)rows[6].push([r.target??r.id??'project',r.metric??r.code,r.status??'FAIL',typeof r.value==='number'?num(r.value):''])
  rows[6].push(['未经实测。需复核材料、连接配合、工艺、检验方法与允许范围。'])
  return rows
}
export async function review(root,head,a){
  const {item,data}=await pinned(head,a)
  check(['panel.analyze','profile.design'].includes(data.method),'NO_ENGINEERING_GEOMETRY')
  const values=meshes(await bytesAt(item,'outputs/model.glb'))
  const base=bounds(Object.values(values).flat())
  const rows=chapterRows(data)
  const doc=await lib.PDFDocument.create({updateMetadata:false})
  const label=await lettering(doc),index=[]
  const pages=[]
  for(const [k,chapter] of rows.entries()){
    const lines=[]
    for(const row of chapter){
      let text=row.filter(v=>v!=null).join('   ')
      check(!/[\r\n]|https?:|[a-z]:[\\/]|token=|\/Users\//i.test(text),'PRIVATE_LABEL')
      while(text){lines.push(text.slice(0,42));text=text.slice(42)}
    }
    if(!lines.length&&k>1)lines.push('尚无已核实的工程记录')
    index.push({title:headings[k],page:pages.length+1})
    do{pages.push({k,lines:lines.splice(0,22)})}while(lines.length)
  }
  check(pages.length<=48,'REVIEW_LIMIT')
  const rev='R'+item.row.revision
  for(const [i,{k,lines}] of pages.entries()){
    const p=doc.addPage([210*pt,297*pt])
    const text=(s,x,y,size=10)=>label(p,s,x,y,size,193-x)
    await text('Image2Project    /    '+rev+'    /    mm',17,277,12)
    await text('内部复核    禁止下料',145,277,11)
    await text('0'+(k+1)+'    '+headings[k],17,257,16)
    if(k===0){
      await text(data.method+'    '+data.status+'    '+vec(data.dimensions_mm)+' mm',17,238)
      await text('当前版本摘要    '+item.pin.slice(0,20),17,224)
      for(const [j,row] of index.entries())await text(row.title+'    /    '+row.page,17,196-j*17,12)
      await text('仅供核对。缺项不得用默认值补齐，禁止按图量取加工尺寸。',17,54)
    }
    if(k===1){
      for(const [m,[name,x,y,u,v]] of [['正视 XZ',17,150,0,2],['右视 YZ',111,150,1,2],['俯视 XY',17,48,0,1],['中剖 XZ',111,48,0,2]].entries()){
        await text(name,x,y+80)
        projection(p,values,base,u,v,x,y,79,72,m===3)
      }
      await text(vec(data.dimensions_mm)+' mm    显示网格投影，各视图独立缩放',17,31)
    }
    for(const [j,s] of lines.entries())await text(s,17,238-j*9,10)
    await text(rev+'    /    '+(i+1)+' of '+pages.length,149,15)
  }
  const bytes=await doc.save({useObjectStreams:false})
  const {getDocument,createCanvas}=await reader()
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false,isEvalSupported:false})
  const images=[]
  try{
    const pdf=await task.promise
    check(pdf.numPages===pages.length&&!await pdf.getAttachments(),'REVIEW_PAGE_MISMATCH')
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i),viewport=page.getViewport({scale:1.2})
      const text=(await page.getTextContent()).items.map(v=>v.str).join('').replace(/\s/g,'')
      check(text.includes('内部复核禁止下料')&&text.includes(rev+'/'+i+'of'+pages.length)&&text.includes(headings[pages[i-1].k]),'REVIEW_LABEL_MISMATCH')
      const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
      await page.render({viewport,canvasContext:canvas.getContext('2d')}).promise
      images.push(canvas.toBuffer('image/png').toString('base64'))
      page.cleanup()
    }
  }finally{await task.destroy()}
  guard((await readHead(root,a.project_id)).doc,a)
  return {status:'INTERNAL_REVIEW_ONLY',revision_sha256:item.pin,sha256:hash(bytes),index,pages:images}
}
