import {lib} from './pdf-deps.mjs'
import {lettering} from './sheet.mjs'
import {requireValue as check} from './dimensions.mjs'

const pt=72/25.4
const num=x=>String(+x.toFixed(6))
const size=a=>a.map(num).join(' × ')
const limit=(v,t)=>num(v)+' ± '+num(t)
const navy=lib.rgb(.07,.16,.21),muted=lib.rgb(.32,.4,.43),pale=lib.rgb(.91,.94,.94)
const titles=['图纸目录与适用条件','总装投影与剖面','用料与下料明细','孔位配对与连接','工序与装配顺序','设计条件与复核','检验与签收']
const role={support:'侧板',upper_span:'顶板',lower_span:'底板',divider:'层板'}
const scale=(w,h,x,y)=>[1,2,4,5,8,10,15,20,25,30,40].find(n=>w/n<=x&&h/n<=y)
export function pageMap({boards,pins}){
  const ids=boards.map(b=>b.id)
  return [...titles.slice(0,3),...boards.map(b=>b.id+'  '+role[b.role]+'加工'),...titles.slice(3)].map((title,i)=>{
    const p=boards[i-3],parts=p?[p.id]:ids
    return {title,page:i+1,parts,connections:pins.filter(j=>parts.includes(j.s)||parts.includes(j.b)).map(j=>j.id)}
  })
}

export async function caseBook({mark,revision,assembly,delta}){
  const {plan:f,boards,pins,input,opening,tests}=assembly
  const {width_mm:w,height_mm:h,depth_mm:d,thickness_mm:t,material}=input
  const lt=boards[0].finish[2],rt=boards[1].finish[2]
  const e=f.tol_mm,cut=f.cut_tol_mm
  const index=pageMap(assembly),total=index.length
  const refs=id=>boards.findIndex(b=>b.id===id)+4
  const doc=await lib.PDFDocument.create({updateMetadata:false}),label=await lettering(doc)
  for(const {title,page:n} of index){
    const page=doc.addPage([420*pt,297*pt])
    const text=(s,x,y,sz=10,max=400-x)=>label(page,String(s),x,y,sz,max)
    const line=(x,y,u,v,width=.28,color=navy)=>page.drawLine({start:{x:x*pt,y:y*pt},end:{x:u*pt,y:v*pt},thickness:width*pt,color})
    const rect=(x,y,a,b,fill)=>page.drawRectangle({x:x*pt,y:y*pt,width:a*pt,height:b*pt,...(fill?{color:fill}:{borderWidth:.32*pt,borderColor:navy})})
    const circle=(x,y,r)=>page.drawCircle({x:x*pt,y:y*pt,size:r*pt,borderWidth:.21*pt,borderColor:navy})
    function outline(poly,x,y,k){
      poly.forEach(([a,b],i)=>{
        const [u,v]=poly[(i+1)%poly.length]
        line(x+a/k,y+b/k,x+u/k,y+v/k,.4)
      })
    }
    async function table(x,y,widths,rows,step=10,font=10){
      const width=widths.reduce((a,b)=>a+b)
      check(x+width<=402&&y-rows.length*step>19,'TABLE_OVERFLOW')
      for(const [i,row] of rows.entries()){
        check(row.length===widths.length,'TABLE_COLUMNS')
        const v=y-step*(i+1)
        if(!i)rect(x,v,width,step,pale)
        line(x,v,x+width,v,.12,muted)
        let u=x
        for(const [j,s] of row.entries()){await text(s,u+2,v+step*.36,font,widths[j]-4);u+=widths[j]}
      }
    }
    await text('Image2Product    /    '+f.code+'    /    R'+revision,18,279,12,155)
    await text(mark??'单位 mm    以标注为准',302,279,11,66)
    await text(String(n).padStart(2,'0')+' / '+total,378,279)
    line(18,273,402,273,.55)
    await text(title,18,256,19)
    await text(f.date+'    /    A3    /    mm    /    以标注为准',286,257,10)
    line(18,17,402,17)
    await text('X 向右    Y 向后    Z 向上    /    图号 '+f.code+'-'+n+'    /    未注明处不得自行推算',18,9,9)
    await text('R'+revision+' / '+n+' of '+total,370,9)
    if(n===1){
      await table(18,240,[25,104,38],[['页','内容','版本'],...index.map(p=>[p.page,p.title,'R'+revision])],13)
      const rows=['固定式开放柜    /    单套    /    正投影', '外形 XYZ    '+size([w,d,h])+' mm',
        '净高由下至上    '+assembly.openings.map(num).join(' / ')+' mm',
        '条件    '+f.conditions,'板材    '+material,'变更    '+delta,
        '工程输入依据    /    由设计方提供','板材    '+f.basis.stock,'强度    '+f.basis.strength,
        '连接    '+f.basis.hardware,'稳定    '+f.basis.stability,'适用静载与支承条件见第 '+(total-1)+' 页',
        '限本版图纸。核对实料、连接试件及现场后另行批准。']
      for(const [i,s] of rows.entries())await text(s,202,231-i*15,i===0?14:11)
    }else if(n===2){
      const k=scale(w+2*d,h+d,232,152)
      await text('比例 1:'+k+'    完成外形 '+size([w,d,h])+'    净跨度 '+num(w-lt-rt)+'    最小净高 '+num(opening),18,239,11)
      const y=45+(d/k)+16,x=26,u=x+w/k+28
      for(const b of boards){
        const [a,,z]=b.origin_mm
        if(b.role==='support')rect(x+a/k,y,b.finish[2]/k,h/k)
        else for(const at of [z,z+t])line(x+lt/k,y+at/k,x+(w-rt)/k,y+at/k,.32)
        if(b.role!=='support')await text(b.id,x+w/k+2,y+z/k,8,19)
      }
      await text('正视  XZ',x,y-8)
      outline(boards[1].shape,u,y,k)
      await text('右视  YZ',u,y-8)
      const left=u+d/k+16
      outline(boards[0].shape.map(([a,b])=>[d-a,b]),left,y,k)
      await text('左视  -Y Z',left,y-8)
      rect(x,36,w/k,d/k)
      for(const at of [lt,w-rt])line(x+at/k,36,x+at/k,36+d/k)
      await text('俯视  XY',x,26)
      const right=321
      // Fixed projection origins let the reader measure the saved vectors independently.
      const top=y+h/k,far=x+w/k
      const tickX=(p,q)=>line(p-1,q-1,p+1,q+1)
      line(x,top+6,far,top+6)
      for(const a of [x,far]){line(a,top+1,a,top+8);tickX(a,top+6)}
      await text('X '+num(w),x+9,top+9,9)
      line(x-5,y,x-5,top)
      for(const v of [y,top]){line(x-7,v,x-1,v);tickX(x-5,v)}
      await text('Z '+num(h),x-9,top+9,9,17)
      line(u,top+6,u+d/k,top+6)
      for(const a of [u,u+d/k]){line(a,top+1,a,top+8);tickX(a,top+6)}
      await text('Y '+num(d),u,top+9,9)
      line(right,149,right+50,149,.35)
      for(const a of [right,right+50])line(a,147,a,151)
      await text('打印校验 50 mm',right,154,9)
      await text('定位标高    /    Z',right,231,11)
      for(const [i,b] of boards.slice(2).entries())await text(b.id+'    '+num(b.origin_mm[2])+'    页 '+refs(b.id),right,216-i*11)
      await text('A-A  水平剖面    Z = '+num(t/2)+'    比例 1:2',right,126,9)
      const [j]=pins.filter(p=>p.b==='H02'&&p.s==='S01')
      const yy=75
      rect(right,yy-18,lt/2,36)
      rect(right+lt/2,yy-18,36,36)
      const bore=(f.pin_mm+2*f.radial_mm)/2
      rect(right+(lt-f.side_depth_mm-f.bottom_mm)/2,yy-bore/2,(f.side_depth_mm+f.end_depth_mm+2*f.bottom_mm)/2,bore)
      rect(right+(lt-f.side_depth_mm)/2,yy-f.pin_mm/4,(f.side_depth_mm+f.end_depth_mm)/2,f.pin_mm/2,pale)
      line(right+(lt-f.side_depth_mm)/2,yy,right+(lt+f.end_depth_mm)/2,yy,.6)
      await text('S01   /   '+j.id+'   /   H02',right,103,9)
      await text('孔轴 Y = '+num(j.y)+'    详见第 '+(total-3)+' 页',right,44,9)
    }else if(n===3){
      await text('材料 '+material+'    /    可用料幅 '+size(f.stock_mm)+'    /    无封边    /    外形净切，余量 0    /    纹理 '+f.grain,18,237)
      await table(18,224,[27,28,28,87,87,50,36,40],[['编号','名称','数量','成品 长 × 深 × 厚','下料 长 × 深 × 厚','估重 kg','加工页','孔数'],
        ...boards.map(b=>[b.id,role[b.role],1,size(b.finish),size(b.blank),num(b.mass_kg),refs(b.id),b.bores.length])],14)
      await text('板件 '+boards.length+' 件    毛坯合计 '+num(boards.reduce((s,b)=>s+b.blank[0]*b.blank[1],0)/1e6)+' m²    异形板按矩形毛坯取料，轮廓另见加工页。',18,96,11)
      await text('圆榫 '+f.pinMaterial+'    Ø'+limit(f.pin_mm,e)+'    长 '+limit(f.side_depth_mm+f.end_depth_mm,e)+'    共 '+pins.length+' 件',18,76,11)
      await text('各件外形公差 ±'+num(cut)+'    实际料厚需逐件复测。下料尺寸不含锯缝。',18,56)
      await text('表面处理    '+f.finish,18,38)
    }
    else if(n<=boards.length+3){
      const b=boards[n-4],side=b.role==='support'
      const [length,depth,thick]=b.finish,k=scale(depth,side?length:thick,107,128)
      await text('成品 '+size(b.finish)+'    外形 ±'+num(cut)+'    '+f.process+'    比例 1:'+k,18,240,11)
      const measured=f.measured_stock?.[b.id]
      if(measured)await text('批次 '+measured.batch+'    来源 '+measured.source+'    标称 '+num(measured.nominal_mm)+'    实测 '+num(measured.actual_mm)+' mm',18,76,9)
      const y=88
      if(side)outline(b.shape,24,y,k)
      else rect(24,y,depth/k,t/k)
      for(const hole of b.bores)circle(24+hole.u/k,y+hole.v/k,hole.dia/(2*k))
      await text('O',18,y-4)
      await text('U = Y',24+depth/k-5,y-9,9)
      await text('V = Z',18,y+(side?length:thick)/k+5,9)
      await text(side?'侧板内面    轮廓依序闭合':'左右端面重合投影    两端分别加工',18,66)
      await text('O 前下角    按装配坐标读数，禁止镜像',18,54)
      await text('X- 沿 +X 钻    X+ 沿 -X 钻',18,42)
      await text('平底盲孔，深度按完整圆柱段计算',18,30)
      await table(147,229,[28,19,40,40,28,28,30,36],[['孔号','面','U','V','直径','深','配件','配页'],
        ...b.bores.map(q=>[q.id,q.face,num(q.u),num(q.v),'Ø'+num(q.dia),num(q.depth),q.mate,refs(q.mate)])],9,9)
      await text('孔径、孔深 ±'+num(e)+'    中心位置径向误差 ≤ '+num(e)+'    连接见第 '+(total-3)+' 页',147,121,10)
      if(side){
        const vertices=b.shape.map(([a,c],i)=>[i+1,num(a),num(c)])
        for(const j of [0,8])if(vertices.length>j)await table(147+(j?126:0),112,[24,47,47],[['点','U','V'],...vertices.slice(j,j+8)],9,9)
      }else{
        await text('板面为矩形    X 方向长度 '+num(length)+'    Y 方向深度 '+num(depth),147,96,11)
        await text('左端 X- 为安装起点    右端 X+ 距左端 '+num(length),147,78)
        await text('装配底标高 Z = '+num(b.origin_mm[2])+'    上表面 Z = '+num(b.origin_mm[2]+t),147,60)
      }
    }else if(n===total-3){
      await table(18,244,[32,24,22,24,22,35,40,44,45,48,43],[['接头','横板','页','侧板','页','Y','Z','外露','接收孔深','极限间隙','允许'],
        ...pins.map(p=>[p.id,p.b,refs(p.b),p.s,refs(p.s),num(p.y),num(p.z),limit(f.side_depth_mm,e),limit(f.side_depth_mm+f.bottom_mm,e),p.axial.gap_mm,p.axial.allowed_mm])],9,9)
      await text('先装横板端孔，控制外露。每个接头一枚圆榫，轴向无补偿。配合前确认两孔同轴。最小侧板余厚 '+num(Math.min(lt,rt)-cut-f.side_depth_mm-f.bottom_mm-e),18,41)
      await text('侧板及层板以实际定位基准分别找正。榫长 '+limit(f.side_depth_mm+f.end_depth_mm,e)+'    单边名义间隙 '+num(f.radial_mm)+'    孔底预留 '+num(f.bottom_mm),18,28)
    }else if(n===total-2){
      const steps=['01    核对材料批号、实厚和纹理。按第 3 页裁切，按各加工页闭合轮廓精修。',
        '02    以每件前下角为零点定位。先钻侧板内面，再钻横板两端；孔深与面向逐孔核对。',
        '03    清孔，核对榫径和露出。按编号配对干装，不得强压消除干涉。',
        '04    固定左侧板 S01，横板端部预装圆榫，沿 -X 由下至上依次插合。',
        '05    右侧板 S02 所有接头同时对准，沿 -X 平移合拢。两端留出工具和夹具空间。',
        '06    核对净空与对角线，按胶接工艺定位、夹紧并固化。复检后完成表面处理。',
        '加工    '+f.process,'定位    '+f.fixture,'胶接    '+f.bonding,'表面    '+f.finish,'条件    '+f.conditions]
      for(const [i,s] of steps.entries())await text(s,18,233-i*17,11)
      await text('横板等长配组，夹具同基准钻孔，所有结合面干装无间隙。任一配合未闭合，停止装配并复核孔位和外露。',18,36)
    }else if(n===total-1){
      await text('静载复核    均布载荷 '+num(input.load_N)+' N 每横板    弹性模量 '+num(input.elastic_modulus_MPa)+' MPa    密度 '+num(input.density_kg_m3)+' kg/m³    裕度系数 '+num(f.margin),18,240)
      const names={DEFLECTION_MM:'挠度 mm',BENDING_MPA:'弯曲 MPa',END_REACTION_N:'端反力 N',TIP_N_MM:'倾覆力矩 N mm',SLIDE_N:'滑移 N',RACK_N:'侧推 N'}
      await table(18,228,[30,48,44,43],[['对象','校核','计算值','上限'],...tests.map(r=>[r.target,names[r.metric],num(r.value),num(r.limit)])],9,9)
      const notes=['限定工况    平整地面，底边全接触，载荷不外伸。','顶端水平推力 '+num(f.push_N)+' N    摩擦系数 '+num(f.friction),
        '侧板及接头承载依据由设计方提供，须另核实。','未覆盖冲击、攀爬、长期蠕变和现场固定。','全检    记录实测值与判定，异常停止并隔离。',
        '量具    '+f.tool,'检验    '+f.inspection,'处置    '+f.failure,
        '外形与轮廓点 ±'+num(cut)+'    孔径与孔深 ±'+num(e),
        '孔心径向偏差 ≤ '+num(e)+'    配合间隙见第 '+(total-3)+' 页',
        '逐件按加工页记录，输入公差按独立极限复核。']
      for(const [i,s] of notes.entries())await text(s,195,221-i*12,10)
    }else{
      const limits=(k,v,tol,method)=>[k,num(v),num(v-tol),num(v+tol),method]
      const rows=[limits('横板厚',t,cut,'测厚'),limits('左板厚',lt,cut,'测厚'),limits('右板厚',rt,cut,'测厚'),limits('榫径',f.pin_mm,e,'测径'),limits('榫长',f.side_depth_mm+f.end_depth_mm,e,'量长'),
        limits('榫外露',f.side_depth_mm,e,'量深'),limits('孔径',f.pin_mm+2*f.radial_mm,e,'塞规'),
        limits('横板孔深',f.end_depth_mm+f.bottom_mm,e,'量深'),limits('侧板孔深',f.side_depth_mm+f.bottom_mm,e,'量深'),
        limits('侧板长',h,cut,'量长'),limits('横板长',w-lt-rt,cut,'量长'),limits('板深',d,cut,'量长')]
      await table(18,235,[36,36,36,36,31],[['项目','名义','下限','上限','测法'],...rows],10)
      await text('全部孔心按各件 U、V 基准复测。径向偏差不得大于 '+num(e),18,88)
      await text('逐点核对异形轮廓坐标，单轴允许偏差 ±'+num(cut),18,73)
      await text('闭合间隙须为 0。检查翘曲、松动与胶层，任何异常均停止。',18,58)
      await text('检验    '+f.inspection,18,43)
      await text('处置    '+f.failure,18,28)
      await text('首次装配记录    /    量具 '+f.tool,202,240)
      await table(202,232,[48,48,48,54],[['零件与特征','实测值','判定','签名及日期'],...Array.from({length:10},()=>['','','',''])],12)
      await text('每件逐项登记，续页沿用本版图号。',202,89)
      await text('复核签名 ____________________    日期 ______________',202,63)
      await text('实测记录须标注本版图号及材料批次。',202,36)
    }
  }
  return {bytes:Buffer.from(await doc.save({useObjectStreams:false})),index}
}
