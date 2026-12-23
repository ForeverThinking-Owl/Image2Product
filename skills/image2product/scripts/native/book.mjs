// Single rectangular plate. Preserve physical units across separately scaled views.
import {lib} from './pdf-deps.mjs'
const {PDFDocument,rgb}=lib
import {lettering,proofSheets} from './sheet.mjs'
import {inspectSolids} from './solid.mjs'
import {requireValue as check} from './dimensions.mjs'

const pt=72/25.4
const fmt=x=>Number(x.toFixed(6)).toString()
const size=values=>values.map(fmt).join(' × ')+' mm'
const headings=['图纸目录','三视图与剖面','材料与下料','零件加工','孔位与连接','加工顺序','检验与签收']
export async function book(input,proof=true){
  const {mark}=input
  const {revision,part,plan}=structuredClone(input)
  const {id,holes,size_mm:[w,h,d],thicknessTolerance:dt}=part
  const ratio=[1,2,5,10,20,50,100].find(k=>w/k<=125&&h/k<=85&&d/k<=25&&(h+d)/k<=98)
  check(part.origin_mm.every(n=>n===0)&&(!part.axes||part.axes.every((a,i)=>a.every((v,j)=>v===+(i===j))))&&!part.recess&&ratio&&
    holes.length>=1&&holes.length<=2&&holes.every(p=>p.y===holes[0].y&&p.face==='A'&&!p.through),'UNSUPPORTED_PROOF')
  check(/^[A-Z0-9-]{1,18}$/.test(plan.code)&&/^\d{4}-\d\d-\d\d$/.test(plan.date)&&
    ['change','conditions','material','grain','connection','finish','inspection','failure','datum','tool'].every(k=>
      typeof plan[k]==='string'&&plan[k].trim()&&plan[k].length<=52&&!/[\r\n]/.test(plan[k]))&&
    plan.steps.length>=1&&plan.steps.length<=8&&plan.steps.every(v=>typeof v==='string'&&v.trim()&&v.length<=56)&&
    plan.edges==='none'&&plan.quantity===1&&plan.allowance_mm===0&&Number.isFinite(plan.xyTolerance)&&plan.xyTolerance>0&&
    plan.xyTolerance<Math.min(w,h),'INCOMPLETE_PLAN')
  if(holes.length===2){
    const gap=Math.abs(holes[0].x-holes[1].x)-holes.reduce((s,h)=>s+h.tolerance+(h.diameter+h.diameterTolerance)/2,0)
    check(gap>0,'HOLE_TOLERANCE_OVERLAP')
  }
  const detail=await proofSheets({mark,revision,parts:[part],book:true,proof})
  const section={part:id,origin:[0,holes[0].y,0],normal:[0,1,0]}
  const result=await inspectSolids({parts:{[id]:part},sections:[section]})
  check(result.sections[0].edges>=4+holes.length*3,'SECTION_MISMATCH')
  const doc=await PDFDocument.create({updateMetadata:false})
  const label=await lettering(doc)
  const index=[]
  for(let n=1;n<=7;n++){
    index.push({page:n,part:id,title:headings[n-1],features:[2,4,5,6,7].includes(n)?holes.map(p=>p.id):[]})
    if(n===4){
      const single=await PDFDocument.load(detail,{updateMetadata:false})
      const [sheet]=await doc.copyPages(single,[0])
      doc.addPage(sheet)
      continue
    }
    const page=doc.addPage([210*pt,297*pt])
    const text=(str,x,y,size=11,max=192-x)=>label(page,str,x,y,size,max)
    const line=(x,y,a,b,t=.25)=>page.drawLine({start:{x:x*pt,y:y*pt},end:{x:a*pt,y:b*pt},thickness:t*pt})
    const rect=(x,y,w,h)=>{line(x,y,x+w,y);line(x+w,y,x+w,y+h);line(x+w,y+h,x,y+h);line(x,y+h,x,y)}
    await text('Image2Product    /    '+plan.code+'    /    R'+revision,18,276,13,119)
    await text(proof?'测试样张    禁止下料':mark??'单位 mm    以标注为准',140,276,11)
    line(18,270,192,270,.5)
    await text('0'+n+'    '+headings[n-1],18,253,18)
    await text(id+'    /    mm',147,254,11)
    let y=236
    async function row(str,step=13){await text(str,18,y);y-=step}
    if(n===1){
      await row(plan.date+(proof?'    单件钻孔试样':'    单件钻孔图')+'    正投影    主视方向为 A 面')
      await row('变更    '+plan.change)
      await row('条件    '+plan.conditions,24)
      for(const [j,title] of headings.entries()){
        await row('0'+(j+1)+'       '+title,17)
        line(18,y+12,192,y+12)
      }
      await row('全部尺寸及公差以标注为准。检验页留空，供实测记录。')
    }
    if(n===2){
      await text('比例 1:'+ratio+'    '+size(part.size_mm)+'    A 面左下为原点',18,240)
      const [w,h,d]=part.size_mm.map(n=>n/ratio)
      const holes=part.holes.map(p=>({...p,x:p.x/ratio,y:p.y/ratio,diameter:p.diameter/ratio,depth:p.depth/ratio}))
      const x=22,b=122
      rect(x,b,w,h)
      rect(x+w+15,b,d,h)
      rect(x,b+h+10,w,d)
      await text('主视图    A 面',x,114)
      await text('右视图',x+w+15,114)
      await text('俯视图',x,b+h+12+d,9)
      for(const hole of holes){
        const r=hole.diameter/2,u=x+hole.x
        page.drawCircle({x:u*pt,y:(b+hole.y)*pt,size:r*pt,borderColor:rgb(0,0,0),borderWidth:pt*.3})
        line(u-r,89,u-r,89-hole.depth)
        line(u-r,89-hole.depth,u+r,89-hole.depth)
        line(u+r,89-hole.depth,u+r,89)
      }
      await text('剖面    Y = '+fmt(part.holes[0].y)+' mm    自 A 面向内',x,97)
      line(x,89,x,89-d);line(x,89-d,x+w,89-d);line(x+w,89-d,x+w,89)
      let start=x
      for(const p of [...holes].sort((a,b)=>a.x-b.x)){
        line(start,89,x+p.x-p.diameter/2,89)
        start=x+p.x+p.diameter/2
      }
      line(start,89,x+w,89)
      await text('定位与孔公差见第 4 页，孔底余厚见第 5 页。',18,47)
    }
    if(n===3){
      await row('零件    '+id+'    数量 1    '+plan.material)
      await row('纹理方向    '+plan.grain)
      await row('毛坯    '+size([w,h,d]))
      await row('成品    '+size([w,h,d]))
      await row('长宽公差 ±'+fmt(plan.xyTolerance)+' mm    厚度公差 ±'+fmt(dt)+' mm')
      await row('四边均不封边    加工余量 0 mm')
      await row('合计 1 件    单面面积 '+fmt(w*h)+' mm²')
    }
    if(n===5){
      await row(plan.connection)
      await row('坐标与孔径公差见第 4 页。余厚取最薄板和最大孔深。')
      for(const p of holes){
        const wall=d-dt-p.depth-p.depthTolerance
        const edge=Math.min(p.x,w-plan.xyTolerance-p.x,p.y,h-plan.xyTolerance-p.y)-p.tolerance-(p.diameter+p.diameterTolerance)/2
        check(wall>0&&edge>0,'INSUFFICIENT_STOCK')
        await row(p.id+'    A 面    平底盲孔    最小余厚 '+fmt(wall)+' mm    最小边距 '+fmt(edge)+' mm')
      }
    }
    if(n===6){
      await row('基准    '+plan.datum)
      await row('对象    '+id+'    '+holes.map(h=>h.id).join(' / '))
      for(const [j,step] of plan.steps.entries())await row((j+1)+'    '+step)
      await row('表面    '+plan.finish)
    }
    if(n===7){
      await row(plan.inspection,10)
      await row(plan.tool,10)
      await row('基准    '+plan.datum,12)
      await row('特征                    名义值              下限                上限                 实测          判定',10)
      const readings=[['X',w,plan.xyTolerance],['Y',h,plan.xyTolerance],['Z',d,dt]]
      for(const p of holes)for(const [field,name,tol] of [['x','X','tolerance'],['y','Y','tolerance'],['diameter','Ø','diameterTolerance'],['depth','深','depthTolerance']])
        readings.push([p.id+' '+name,p[field],p[tol]])
      for(const [mark,value,tol] of readings){
        check(y>64,'NEEDS_INSPECTION_PAGE')
        line(18,y+6,192,y+6)
        for(const [j,str] of [mark,fmt(value),fmt(value-tol),fmt(value+tol)].entries())await text(str,[18,56,87,117][j],y,10,28)
        y-=9
      }
      line(18,y+6,192,y+6)
      await text(plan.failure,18,53)
      await text('检验人                               日期                                签收',18,40)
    }
    line(18,32,192,32)
    await text(proof?'合成试件':'按标注尺寸复核',18,22,10)
    await text('R'+revision+'    /    '+n+' of 7',148,22,10)
  }
  return {bytes:await doc.save({useObjectStreams:false}),index,solid:result.report,sections:result.sections}
}
