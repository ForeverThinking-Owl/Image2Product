import {lib} from './pdf-deps.mjs'
import {lettering} from './sheet.mjs'
import {requireValue as check} from './dimensions.mjs'

const pt=72/25.4
const num=x=>String(+x.toFixed(6))
const size=a=>a.map(num).join(' × ')
const point=a=>a.map(num).join(' / ')
const scale=(w,h,a,b)=>[1,2,4,5,8,10,12,15,20,25,30,40,50,80,100].find(x=>w/x<=a&&h/x<=b)
const chunks=(arr,len)=>Array.from({length:Math.ceil(arr.length/len)},(_,i)=>arr.slice(i*len,(i+1)*len))
const axes='XYZ'
const partTitle=b=>b.id+'    '+b.role
const front=b=>axes[b.u]+axes[b.v]
const first=(list,id)=>list.find(p=>p.kind==='part'&&p.id===id).page
const header={index:'图纸索引与加工基准',views:'正投影与装配定位',bom:'板件与下料明细',part:'零件轮廓与钻孔',points:'净轮廓坐标',pairs:'接头配对与定位',cells:'书格净空与静载复核',floor:'支承与空架稳定性',supply:'材料与五金选型',order:'装配顺序',spec:'连接剖面与工艺',check:'检验记录'}
function limits(boards){
  const lo=[0,1,2].map(k=>Math.min(...boards.map(b=>b.origin[k])))
  const hi=[0,1,2].map(k=>Math.max(...boards.map(b=>b.origin[k]+b.size[[b.u,b.v,b.i].indexOf(k)])))
  return {lo,span:hi.map((a,i)=>a-lo[i])}
}
function views({boards}){
  const {lo,span:[w,d,h]}=limits(boards)
  const k=scale(w+d,h+d,312,161)
  return {k,items:[[0,2,21,59+d/k],[1,2,54+w/k,59+d/k],[0,1,21,37]].map(([u,v,x,y],i)=>{
    const polys=boards.map(b=>{
      if(b.u===u&&b.v===v)return b.shape.map(([a,c])=>[x+(a+b.origin[u]-lo[u])/k,y+(c+b.origin[v]-lo[v])/k])
      const a=x+(b.origin[u]-lo[u])/k,c=y+(b.origin[v]-lo[v])/k
      const width=b.size[[b.u,b.v,b.i].indexOf(u)]/k,height=b.size[[b.u,b.v,b.i].indexOf(v)]/k
      return [[a,c],[a+width,c],[a+width,c+height],[a,c+height]]
    })
    return {title:['正视 XZ','右视 YZ','俯视 XY'][i],x,y,polys}
  })}
}
export function pageMap({boards,interfaces,cells,sequence,supply}){
  const pages=[]
  function add(kind,ids,extra={},connections=[]){
    pages.push({page:pages.length+1,kind,title:header[kind]+(extra.id?'    '+extra.id:''),parts:ids,connections,...extra})
  }
  const ids=boards.map(b=>b.id)
  add('index',ids);add('views',ids)
  for(const group of chunks(ids,18))add('bom',group)
  for(const b of boards){
    for(const [i,group] of chunks(b.bores,18).entries())
      add('part',[b.id],{id:b.id,start:i*18},group.map(h=>h.id))
  }
  const points=boards.flatMap(b=>b.shape.map((_,i)=>[b.id,i]))
  for(const [i,group] of chunks(points,200).entries())add('points',[...new Set(group.map(x=>x[0]))],{start:i*200})
  for(const [i,group] of chunks(interfaces,20).entries())add('pairs',[...new Set(group.flatMap(j=>j.parts))],{start:i*20},group.map(j=>j.id))
  for(const [i,group] of chunks(cells,14).entries())add('cells',[...new Set(group.flatMap(c=>[c.left,c.right,c.bottom,c.top]))],{start:i*14})
  add('floor',ids)
  if(supply)add('supply',ids)
  for(const group of chunks(sequence,16))add('order',group)
  add('spec',ids);add('check',ids)
  check(pages.length<=96,'DRAWING_PAGE_LIMIT')
  return pages
}
export async function caseBook({mark,revision,assembly,delta}){
  const {plan:f,boards,interfaces,cells,sequence}=assembly
  const index=pageMap(assembly),total=index.length
  const all=boards.flatMap(b=>b.shape.map(([x,y],i)=>[b.id,i+1,x,y]))
  const doc=await lib.PDFDocument.create({updateMetadata:false}),label=await lettering(doc)
  const ink=lib.rgb(.08,.18,.24),accent=lib.rgb(.035,.34,.33),light=lib.rgb(.91,.95,.94)
  const pairPage=id=>index.find(p=>p.kind==='pairs'&&p.connections.includes(id))?.page??'现场'
  const sheet=id=>first(index,id)
  const title=(kind)=>index.filter(p=>p.kind===kind).map(p=>p.page)
  const range=pages=>pages.length===1?pages[0]:pages[0]+'–'+pages.at(-1)
  const {lo,span}=limits(boards)
  for(const row of index){
    const {kind,page:n,start=0}=row
    const page=doc.addPage([420*pt,297*pt])
    const text=(v,x,y,sz=10,max=402-x)=>label(page,String(v),x,y,sz,max)
    const line=(x,y,u,v,width=.22,color=ink)=>page.drawLine({start:{x:x*pt,y:y*pt},end:{x:u*pt,y:v*pt},thickness:width*pt,color})
    const polygon=pts=>pts.forEach(([x,y],i)=>line(x,y,...pts[(i+1)%pts.length]))
    const table=async(x,y,widths,rows,step=10,font=9)=>{
      const width=widths.reduce((a,b)=>a+b)
      check(width+x<=403&&y-rows.length*step>=20,'TABLE_OVERFLOW '+kind)
      for(const [i,r] of rows.entries()){
        const v=y-(i+1)*step
        if(!i)page.drawRectangle({x:x*pt,y:v*pt,width:width*pt,height:step*pt,color:light})
        line(x,v,x+width,v,.12)
        let u=x
        check(r.length===widths.length,'TABLE_COLUMNS')
        for(const [j,s] of r.entries()){await text(s,u+1,v+.35*step,font,widths[j]-2);u+=widths[j]}
      }
    }
    await text('Image2Product    /    '+f.code+'    /    R'+revision,18,279,12,160)
    await text(mark??'单位 mm    以标注为准',294,279,10,68)
    await text(f.date,371,279,10)
    line(18,272,402,272,.65,accent)
    await text(row.title,18,257,19,258)
    await text('A3    /    '+f.code+'-'+n,335,258)
    line(18,17,402,17,.4)
    await text('全局 X 向右    Y 向后    Z 向上    /    局部 U、V 取正向    /    不按图面缩放下料',18,9,9)
    await text('R'+revision+' / '+n+' of '+total,365,9)
    if(kind==='index'){
      await table(18,237,[85,45],[['内容','页码'],...Object.keys(header).filter(k=>title(k).length).map(k=>[header[k],range(title(k))])],15,11)
      const details=['外形 XYZ    '+size(span),'板件 '+boards.length+'    接头 '+interfaces.length+'    钻孔 '+boards.reduce((s,b)=>s+b.bores.length,0),
        '修订    '+delta,'全局最小点    '+point(lo),'材料    '+f.material,'表面    '+f.finish,'条件    '+f.conditions,'设计依据    '+f.basis,
        '安装约束    '+f.restraint,'下料前核对板厚、纹理、夹具和孔配合。','坐标表为净轮廓，按编号连接，末点闭合至首点。','曲线已按设计点列离散。不得自行删点或改为圆弧。']
      for(const [i,v] of details.entries())await text(v,170,228-i*16,i<2?14:11)
      await text('打印校验    50 mm',18,47)
      line(18,38,68,38);for(const x of [18,68])line(x,35,x,41)
    }else if(kind==='views'){
      const {k,items}=views(assembly)
      await text('外形 XYZ    '+size(span)+'    比例 1:'+k+'    正投影叠线，含遮挡构件。板件定位见下料表。',18,241,11)
      const [w,d,h]=span,base=59+d/k,top=base+h/k
      for(const [x,length] of [[21,w],[54+w/k,d]]){
        line(x,top+6,x+length/k,top+6)
        for(const v of [x,x+length/k])line(v,top+3,v,top+8)
        await text((x===21?'X ':'Y ')+num(length),x+5,top+9,9)
      }
      line(16,base,16,top)
      for(const v of [base,top])line(14,v,19,v)
      await text('Z '+num(h),13,top+9,8,13)
      for(const {x,y,polys,title} of items){
        await text(title,x,y-8)
        for(const p of polys)polygon(p)
      }
    }else if(kind==='bom'){
      await text('材料 '+f.material+'    料幅 '+size(f.stock_mm)+'    纹向 '+f.grain+'    净切，锯缝另计。板件各 1 件，尺寸公差 ±'+num(f.cut_tol_mm),18,241)
      const rows=boards.filter(b=>row.parts.includes(b.id)).map(b=>[b.id,b.role,front(b),size(b.size),point(b.origin),num(b.mass),b.bores.length,sheet(b.id)])
      await table(18,232,[29,33,19,78,94,39,28,35],[['板号','用途','UV','下料包络 U × V × 厚','装配基点 XYZ','净重 kg','孔数','加工首页'],...rows],10)
      await text('基点为板件包络最小点。沿板法向的负侧为 A 面，正侧为 B 面。加工后按净轮廓复检。',18,28)
    }else if(kind==='part'){
      const b=boards.find(b=>b.id===row.id),[w,h]=b.size,k=scale(w,h,130,142)
      const x=21,y=85,group=b.bores.slice(start,start+18)
      const refs=index.filter(p=>p.kind==='points'&&p.parts.includes(b.id)).map(p=>p.page)
      await text(partTitle(b)+'    '+size(b.size)+'    UV = '+front(b)+'    基点 XYZ '+point(b.origin)+'    1:'+k+'    轮廓点 '+b.shape.length+'    第 '+range(refs)+' 页',18,240,10)
      polygon(b.shape.map(([a,v])=>[x+a/k,y+v/k]))
      for(const bore of b.bores){
        const a=x+bore.x/k,v=y+bore.y/k
        if(bore.face==='EDGE'){line(a-1,v,a+1,v,.24,accent);line(a,v-1,a,v+1,.24,accent)}
        else page.drawCircle({x:a*pt,y:v*pt,size:bore.diameter*pt/(2*k),borderWidth:.2*pt,borderColor:accent})
      }
      await text('O    U →',x,y-7)
      await text('V ↑',x,y+h/k+4)
      await text('圆为面孔，十字为端孔。所有孔按表定位。',18,64,9)
      await text('端孔位于板厚中心 '+num(f.thickness_mm/2)+'，沿表中方向钻入。',18,52,9)
      await text('正投影原点为包络左下角，装夹 U 以钻入面朝上、V 向上。',18,40,9)
      await text('面孔翻转已计入装夹 U，严禁再次镜像。',18,28,9)
      const rows=group.map(q=>[q.id,q.face,q.dir,num(q.x),num(q.y),q.clamp===null?'-':num(q.clamp),num(q.diameter),num(q.depth),q.mate,pairPage(q.id)])
      await table(160,230,[24,15,14,27,27,28,22,19,24,21],[['孔号','面','向','U','V','装夹 U','直径','深','配件','配页'],...rows],9.5,8)
      await text('本页第 '+(start+1)+'–'+(start+group.length)+' 孔，共 '+b.bores.length+' 孔。SITE 为现场固定通孔。',160,37,9)
      await text('孔径、孔深及孔心公差见第 '+total+' 页。螺钉通孔另按连接剖面加工沉头。',160,26,9)
    }else if(kind==='points'){
      await text('每列自上而下    板号 / 点序 / U / V    按板号分别闭合    连续直线插补    轮廓公差 ±'+num(f.cut_tol_mm),18,241)
      for(const [col,entries] of chunks(all.slice(start,start+200),25).entries()){
        const x=18+col*48
        line(x,234,x,29,.13)
        for(const [j,[id,i,u,v]] of entries.entries())
          await text(id+'   '+i+'   '+num(u)+'   '+num(v),x+1.5,228-j*8,8,46)
      }
    }else if(kind==='pairs'){
      const rows=interfaces.slice(start,start+20).map(j=>[j.id,j.hardware,j.parts[0],sheet(j.parts[0]),j.parts[1],sheet(j.parts[1]),point(j.point_mm),num(j.axial_reserve_mm)])
      await table(18,240,[36,37,38,32,38,32,113,51],[['接头','五金','面件','首页','端件','首页','接合点 XYZ','最小轴向余量'],...rows],9.5)
      await text('每行一件。先按孔号查两侧加工页，再按接合点定位。轴向余量不代表连接强度。',18,28)
    }else if(kind==='cells'){
      const rows=cells.slice(start,start+14).map(c=>[c.id,c.left,c.right,c.bottom,c.top,num(c.span),num(c.height),num(c.front_mm),num(c.depth_mm),num(c.load_N),c.support.axis+' '+num(c.support.length),num(c.result.max_deflection_mm)])
      await table(18,239,[28,25,25,25,25,32,32,32,32,34,42,42],[['格号','左','右','底','顶','净宽','净高','起点 Y','核验深','均布 N','简支轴及跨度','挠度 mm'],...rows],10)
      await text('板厚 '+num(f.thickness_mm)+'    密度 '+num(f.density_kg_m3)+' kg/m³    弹性模量 '+num(f.elastic_modulus_MPa)+' MPa    挠度限值 '+num(f.deflection_limit_mm)+' mm',18,71)
      await text('X 按净宽、Y 按前托中心至背板计算简支板段自重及均布荷载。螺钉组按理想支线估算，需复核局部受力。',18,56)
      await text('局部估算不覆盖悬挑、接头强度、冲击与现场锚固。安装条件须现场核实。',18,41)
      await text('固定    '+f.restraint,18,26)
    }else if(kind==='floor'){
      const names={Empty:'仅自重',XPos:'沿 +X',XNeg:'沿 -X',YPos:'沿 +Y',YNeg:'沿 -Y'}
      await text('落地支承    空架净板重 '+num(boards.reduce((s,b)=>s+b.mass,0))+' kg    最低抗倾覆边距 '+num(f.margin_mm)+' mm',18,233,12)
      await text('水平力 '+num(f.push_N)+' N    作用高度 '+num(lo[2]+span[2])+' mm    摩擦系数 '+num(f.friction)+'    重力加速度 9.80665 m/s²',18,217)
      const rows=Object.entries(assembly.floor).map(([id,c])=>[names[id],num(c.minimum_edge_distance_mm),num(c.sliding_reserve_N)])
      await table(18,199,[76,94,100],[['工况','最小边距 mm','抗滑余量 N'],...rows],15,11)
      await text('支承件    '+boards.filter(b=>!b.origin[2]).map(b=>b.id).join('   '),18,90)
      await text('按加工后板件质量与重心计算。仅考虑水平地面、全接触、空架静力，不计五金和锚固贡献。',18,72)
      await text('装载、攀爬、冲击、实际连接和墙体承载另行复核。',18,54)
      await text('安装要求    '+f.restraint,18,36)
    }else if(kind==='supply'){
      const {products,links,lot_thickness_mm:lot}=assembly.supply
      const rows=products.map(p=>[p.id,p.specification,p.family==='panel'?boards.length+' 件':interfaces.filter(j=>links[j.hardware]===p.id).length,p.source.accessed_on])
      await table(18,238,[82,164,49,85],[['目录编号','候选规格','用量','资料核对日'],...rows],14,11)
      for(const [i,p] of products.entries())await text(p.id+'    '+p.source.locator,18,167-i*14,11)
      const {properties:p}=products[0]
      await text('桦木胶合板    目录厚度 '+p.min_thickness_mm+' 至 '+p.max_thickness_mm+' mm    设计筛选范围 '+lot.join(' 至 ')+' mm    平均密度 '+p.density_kg_m3+' kg/m³',18,112,12)
      await text('到料核对厚度、幅面、等级、纹向和弹性模量。超出设计范围须复算，核对所有孔位与配合。',18,93,11)
      await text('孔径、底孔和胶量为试配参数。用同批试件核对木榫插合、胶接、螺钉握持及边缘开裂。',18,76,11)
      await text('现场核对防倾倒固定条件。目录公称尺寸不能证明接头强度。',18,59,11)
      for(const [i,[k,id]] of Object.entries(links).entries())await text('接头表代号    '+k+'    '+id,18+i*185,35,11,180)
    }else if(kind==='order'){
      const placed=id=>sequence.indexOf(id)
      const rows=row.parts.map(id=>{
        const mates=[...new Set(interfaces.filter(j=>j.parts.includes(id)).flatMap(j=>j.parts.filter(k=>placed(k)<placed(id))))]
        const step=assembly.path.steps[placed(id)]
        return [placed(id)+1,id,sheet(id),step.direction,num(step.travel_mm),mates.join('  ')||'定位基准']
      })
      await table(18,238,[22,37,29,28,34,234],[['步骤','板号','加工首页','推入方向','行程 mm','已定位配对板件，按接头表逐组核销'],...rows],10)
      const path=assembly.path
      await text('BASE 为定位基准。按全局轴直线推入。'+(path.driver_mm?'已检查 '+path.tools.length+' 处批头空间，包络宽 × 长 '+path.driver_mm.join(' × ')+' mm。':'批头空间未核。')+'先无胶干装，核对夹紧及操作空间。',18,52)
      await text('定位    '+f.fixture+(Object.values(f.hardware).some(h=>h.kind==='dowel')?'    胶接    '+f.bonding:''),18,38)
      await text('固定后复测垂直度、净空、孔位与落地支承，未落实安装条件前不得加载。',18,25)
    }else if(kind==='spec'){
      const hardware=Object.entries(f.hardware)
      check(hardware.length<=2,'HARDWARE_LIMIT')
      for(const [i,[id,s]] of hardware.entries()){
        const count=interfaces.filter(j=>j.hardware===id).length
        const screw=s.kind==='screw',x=30,y=199-i*85,t=f.thickness_mm
        const k=scale(t+s.edge_depth+5,t+6,104,52)
        const block=(a,b,c,d)=>polygon([[a,b],[c,b],[c,d],[a,d]])
        block(x,y-(t+6)/2/k,x+t/k,y+(t+6)/2/k)
        block(x+t/k,y-t/2/k,x+(t+s.edge_depth+5)/k,y+t/2/k)
        const q=x+t/k,w=s.face_dia/2/k,h=s.edge_dia/2/k
        if(screw){
          const v=s.head/2/k
          polygon([[x,y-v],[x+v-w,y-w],[q,y-w],[q,y+w],[x+v-w,y+w],[x,y+v]])
        }else block(q-s.face_depth/k,y-w,q,y+w)
        block(q,y-h,q+s.edge_depth/k,y+h)
        line(x-3,y,q+s.edge_depth/k+3,y,.12)
        await text(id+'    '+(screw?'沉头螺钉':'圆榫')+'    Ø'+s.diameter+' × '+s.length+'    数量 '+count,152,y+22,12)
        await text('面件    '+(screw?'通孔 Ø'+s.face_dia+'    90° 沉头 Ø'+s.head:'盲孔 Ø'+s.face_dia+'    深 '+s.face_depth+'    预装外露 '+s.exposure),152,y+5)
        await text('端件    Ø'+s.edge_dia+'    深 '+s.edge_depth+'    剖面比例 1:'+k,152,y-12)
        await text(screw?'由面件外侧旋入，先试配沉头与导孔。':'先在端件预装，复核外露后沿端孔轴线插合。',152,y-29)
      }
      await text('工序    '+f.process+'    核料、净切、精修轮廓、钻孔、清孔、试配、组装、检验。',18,52)
      await text('表面    '+f.finish+'    现场约束    '+f.restraint,18,34)
    }else{
      await text('下料及轮廓 ±'+num(f.cut_tol_mm)+'    孔径与盲孔深 ±'+num(f.tol_mm)+'    孔心径向误差 ≤ '+num(f.tol_mm)+'    五金直径、长度和外露 ±'+num(f.tol_mm),18,233)
      await text('通孔贯穿实厚。核对量具与孔位基准，抽取同批余料验证连接配合。',18,216)
      await text('量具    '+f.tool+'    检验    '+f.inspection,18,198)
      await table(18,182,[80,69,70,61,92],[['板号与孔号','标注值','实测','判定','签字与日期'],...Array.from({length:10},()=>['','','','',''])],11)
      await text('异常处置    '+f.failure,18,46)
      await text('复核人 ____________________    日期 ____________________',18,29)
    }
  }
  return {bytes:Buffer.from(await doc.save({useObjectStreams:false})),index}
}
