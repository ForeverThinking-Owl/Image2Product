import {lib} from './pdf-deps.mjs'
import {lettering,proofSheets} from './sheet.mjs'
import {requireValue as check} from './dimensions.mjs'
const pt=72/25.4
const fmt=x=>String(Number(x.toFixed(6)))
const vec=v=>v.map(fmt).join(' × ')
const title=['版本与索引','总装与剖面','用料与下料','下板加工','上板加工','连接与配合','工序与定位','下板检验','上板检验','圆榫检验与签收']
const safe=s=>typeof s==='string'&&s.trim()&&s.length<=42&&!/[\r\n]/.test(s)
export async function pairBook({mark,revision,pair,plan}){
  const {plates:[a,b],js,interfaces}=pair
  const [w,h,d]=a.size_mm,e=b.size_mm[2],t=plan.xyTolerance
  const q=[1,2,5,10].find(n=>(w+h)/n<=158&&w/n<=118&&h/n<=86&&(d+e)/n<=32)
  check(q&&Number.isFinite(t)&&t>0&&t<Math.min(w,h)&&/^[A-Z0-9-]{1,18}$/.test(plan.code)&&
    /^\d{4}-\d\d-\d\d$/.test(plan.date)&&plan.quantity===1&&plan.edges==='none'&&plan.allowance_mm===0&&
    ['change','conditions','material','process','grain','datum','finish','tool','inspection','failure','bonding','fixture','nonStructuralBasis'].every(k=>safe(plan[k]))&&
    Array.isArray(plan.steps)&&plan.steps.length>=1&&plan.steps.length<=6&&plan.steps.every(safe),'INCOMPLETE_PAIR_PLAN')
  for(const plate of [a,b]){
    const [u,v]=plate.holes
    check(Math.abs(u.x-v.x)>(u.diameter+v.diameter+3*(u.tolerance+v.tolerance))/2,'HOLE_INTERFERENCE')
    for(const p of plate.holes){
      check(Math.min(p.x,w-t-p.x,p.y,h-t-p.y)>(p.diameter+3*p.tolerance)/2&&
        plate.size_mm[2]-plate.thicknessTolerance>p.depth+p.depthTolerance,'UNSAFE_HOLE_LIMITS')
    }
  }
  const doc=await lib.PDFDocument.create({updateMetadata:false}),label=await lettering(doc)
  const index=title.map((name,i)=>({title:name,page:i+1,parts:[a.id,b.id],connections:js.map(j=>j.id)}))
  for(const {page:n,title:name} of index){
    if(n===4||n===5){
      const bytes=await proofSheets({mark,revision,parts:[pair.plates[n-4]],proof:false,book:true,number:n,total:10})
      const [sheet]=await doc.copyPages(await lib.PDFDocument.load(bytes,{updateMetadata:false}),[0])
      doc.addPage(sheet)
      continue
    }
    const page=doc.addPage([210*pt,297*pt])
    const text=(s,x,y,sz=10,max=192-x)=>label(page,s,x,y,sz,max)
    const line=(x,y,u,v)=>page.drawLine({start:{x:x*pt,y:y*pt},end:{x:u*pt,y:v*pt},thickness:.28*pt})
    const rect=(x,y,u,v)=>page.drawRectangle({x:x*pt,y:y*pt,width:u*pt,height:v*pt,borderWidth:.27*pt,borderColor:lib.rgb(0,0,0)})
    await text('Image2Product    /    '+plan.code+'    /    R'+revision,18,276,12,118)
    await text(mark??'单位 mm    以标注为准',140,276)
    line(18,270,192,270)
    await text(name,18,255,16)
    await text(a.id+' + '+b.id+'    /    mm',121,255)
    let y=238
    const row=async(s,step=11)=>{check(y>35,'PAGE_OVERFLOW');await text(s,18,y);y-=step}
    if(n===1){
      await row(plan.date+'    单套非承重双板    俯视基准为 A 面')
      for(const k of ['change','conditions','nonStructuralBasis'])await row(plan[k])
      for(const r of index)await row(r.page+'    '+r.title,13)
      await row('以标注尺寸为准。装配前复核胶接性能与实测配合。')
    }
    if(n===2){
      await row('比例 1:'+q+'    '+vec([w,h,d+e])+' mm    下板 '+a.id+'    上板 '+b.id)
      const W=w/q,H=h/q,D=d/q,E=e/q
      rect(20,130,W,H)
      await text('俯视    孔轴投影',20,221)
      for(const p of a.holes)page.drawCircle({x:(20+p.x/q)*pt,y:(130+p.y/q)*pt,size:p.diameter/2/q*pt,borderColor:lib.rgb(0,0,0),borderWidth:.25*pt})
      for(const [x,L] of [[20,W],[32+W,H]]){
        rect(x,84,L,D);rect(x,84+D,L,E)
      }
      await text('主视 XZ',20,120);await text('右视 YZ',32+W,120)
      await text('剖面 Y = '+fmt(a.holes[0].y)+'    沿负 Z 合拢',20,73)
      rect(20,36,W,D);rect(20,36+D,W,E)
      for(const j of js){
        const [l,r]=j.engagement_mm,mid=20+j.anchor_mm[0]/q
        const dia=j.diameter_mm,cut=dia+2*j.side_gap_mm
        rect(mid-cut/2/q,36+D-(l+j.bottom_gap_mm)/q,cut/q,(l+r+2*j.bottom_gap_mm)/q)
        rect(mid-dia/2/q,36+D-l/q,dia/q,(l+r)/q)
      }
    }
    if(n===3){
      await row('板材    '+plan.material+'    纹理    '+plan.grain)
      await row('各 1 件，毛坯与成品同尺寸。四边不封边，加工余量 0 mm。')
      for(const p of [a,b])await row(p.id+'    '+vec(p.size_mm)+'    厚度 ±'+fmt(p.thicknessTolerance))
      await row('长宽 ±'+fmt(t)+'    合计板面面积 '+fmt(2*w*h)+' mm²')
      for(const j of js)await row(j.id+'    圆榫 1 件    '+j.material+'    Ø'+fmt(j.diameter_mm)+' × '+fmt(j.engagement_mm[0]+j.engagement_mm[1]))
      await row('胶接    '+plan.bonding)
    }
    if(n===6){
      await row('下板 A 面与上板 B 面相对。同号孔配对，坐标均按 A 面基准。')
      await row('第 4、5 页核对位置。第 8 至 10 页核对极限值。')
      for(const j of js){
        const fit=interfaces.find(v=>v.id===j.id),ax=fit.axial
        await row(j.id+'    '+a.id+' A    '+b.id+' B    孔轴 '+vec(j.anchor_mm))
        await row('预装入 '+a.id+'    名义外露 '+fmt(j.preinstall.exposed_mm)+'    最大外露 '+j.preinstall.limit.max_exposure_mm)
        await row('最浅接收孔 '+j.preinstall.limit.min_depth_mm+'    最坏闭合间隙 '+ax.gap_mm+'    允许 '+ax.allowed_mm)
        await row('最小侧隙 '+fmt(fit.minimum_side_gap_mm)+'    最小底隙 '+fmt(fit.minimum_bottom_gap_mm))
        for(const p of [a,b]){
          const op=p.holes.find(v=>v.id===j.id)
          await row(p.id+'    最小孔底余厚 '+fmt(p.size_mm[2]-p.thicknessTolerance-op.depth-op.depthTolerance)+
            '    最小边距 '+fmt(Math.min(op.x,w-t-op.x,op.y,h-t-op.y)-(op.diameter+3*op.tolerance)/2))
        }
      }
    }
    if(n===7){
      await row(plan.process)
      await row('基准    '+plan.datum)
      await row('定位    '+plan.fixture)
      for(const [i,s] of plan.steps.entries())await row(i+1+'    '+s)
      await row('固化条件    '+plan.bonding)
      await row('表面    '+plan.finish)
    }
    if(n>=8){
      await row(plan.inspection,9);await row(plan.tool,9);await row(plan.datum,9)
      await row('特征                    名义值              下限                上限                 实测          判定',10)
      const measure=async(k,v,tol)=>{
        line(18,y+6,192,y+6)
        for(const [i,s] of [k,fmt(v),fmt(v-tol),fmt(v+tol)].entries())await text(s,[18,56,87,117][i],y,10,28)
        y-=10
      }
      if(n!==10){
        const p=pair.plates[n-8]
        await text(p.id+'   '+(n===8?'A 面':'B 面'),18,245,9)
        await measure('X',w,t);await measure('Y',h,t);await measure('Z',p.size_mm[2],p.thicknessTolerance)
        for(const op of p.holes)for(const [k,v] of [['X',op.x],['Y',op.y],['Ø',op.diameter],['深',op.depth]])await measure(op.id+' '+k,v,op.tolerance)
      }else{
        for(const j of js){
          await measure(j.id+' Ø',j.diameter_mm,j.tolerance_mm)
          await measure(j.id+' L',j.engagement_mm[0]+j.engagement_mm[1],j.tolerance_mm)
          await measure(j.id+' 外露',j.preinstall.exposed_mm,j.tolerance_mm)
          await row(j.id+'    实测闭合间隙不得超过 '+j.preinstall.limit.allowed_mm+' mm')
        }
        await row('检验人                        日期                          签收')
      }
      await row(plan.failure)
    }
    line(18,29,192,29)
    await text('R'+revision+'    /    '+n+' of 10',147,20)
  }
  return {bytes:await doc.save({useObjectStreams:false}),index}
}
