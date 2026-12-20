// Revision-bound Three.js scene. An orthographic vector renderer also works on offline PCs without a GPU.
function station(T,m,root){
  'use strict'
  const V=T.Vector3, scene=new T.Scene(), camera=new T.OrthographicCamera(-360,360,247,-247,.01,1e8)
  const axes='xyz',xyz=o=>new V(o.x,o.y,o.z), v=a=>new V(...a)
  const axis=k=>new V().setComponent(axes.indexOf(k),1)
  const esc=x=>String(x??'—').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
  const num=n=>typeof n==='number'?String(Number(n.toFixed(8))):String(n??'—')
  const dims=a=>a?a.map(num).join(' × '):'—'
  const zh=document.getElementById('zh'), t=(a,b)=>zh.checked?b:a
  const get=k=>root.querySelector('#'+k)
  const data=m.materials, ops=m.sequence, fit=m.trial_assembly, cuts=m.features, probes=m.inspection
  const part=id=>data.find(p=>p.part===id)
  const opFor=c=>ops[c.step-1]
  const pins=cuts.filter(c=>c.kind==='SUPPORT_BORE')
  const group=new Map()
  const modelBox=new T.Box3()
  const geom=new T.BoxGeometry(1,1,1),mat=new T.MeshBasicMaterial()
  for(const p of data){
    const mesh=new T.Mesh(geom,mat)
    mesh.name=p.part
    mesh.position.copy(xyz(p.origin)).addScaledVector(xyz(p.size),.5)
    mesh.scale.copy(xyz(p.size))
    scene.add(mesh)
    modelBox.expandByObject(mesh)
    group.set(p.part,mesh)
  }
  const home=modelBox.getCenter(new V()), extent=modelBox.getSize(new V()).length()
  const triad=['#b74925','#167564','#34649e']
  const face=(c)=>c.direction[1]
  const outward=c=>axis(face(c)).multiplyScalar(c.direction[0]==='-'?1:-1)
  const edgeName=k=>({uMin:'U−',uMax:'U+',vMin:'V−',vMax:'V+'})[k]
  const sides=()=>({'+x':t('from right','从右侧向左'),'-x':t('from left','从左侧向右'),'+y':t('from back','从后向前'),'-y':t('from front','从前向后'),'+z':t('from above','从上向下'),'-z':t('from below','从下向上'),BASE:t('Secure the datum panel','固定基准件')})
  const axisName=(p,a)=>({x:t('left','左边'),y:t('front','前边'),z:t('bottom','底边')})[p.axes['uvn'.indexOf(a)]]
  const datum=c=>c.datum==='FINISHED'?t('Finished edges · after banding','封边后 · 成品边'):t('Substrate edges','净板边')
  const pos=c=>[...c.plane].map((a,i)=>a.toUpperCase()+' '+t('from ','距')+axisName(part(c.part),a)+' '+num(c.point_mm[i])).join('  /  ')
  const drill=c=>c.review_only?t('Envelope only','仅轮廓示意'):(c.kind==='SLOT'?t('Slot · minimum corner ','槽 · 最小角 ')+dims(c.size)+' R'+num(c.radius):
      t('Bore center','孔中心')+' Ø'+num(c.diameter_mm)+(c.head?' / Ø'+num(c.head):''))+' · '+t('depth ','深 ')+num(c.depth_mm)
  const nameOf=o=>({PANEL_CUT:t('Size substrate','开料定尺'),EDGE_BAND:t('Edge band','封边'),DOWEL_BORE:t('Dowel bore','圆榫孔'),SUPPORT_BORE:t('Support bore','托销孔'),TRIAL_FITTING:t('Trial fitting','试配五金'),ASSEMBLE:t('Assembly','预装'),INSPECT:t('Inspect','检验'),DRILL:t('Drill','制孔'),MILL:t('Mill','铣削')})[o.task]||o.task
  const item=id=>part(id)?.part||data[0].part
  const style=(stroke,width=1)=>' stroke="'+stroke+'" stroke-width="'+width+'" stroke-linejoin="round"'
  const line=(a,b,color,width=1.6,dash='')=>'<path d="M'+a+' L'+b+'" fill="none"'+style(color,width)+(dash?' stroke-dasharray="'+dash+'"':'')+'/>'
  const circle=(xy,r,color)=>'<circle cx="'+xy[0]+'" cy="'+xy[1]+'" r="'+r+'" fill="'+color+'"/>'
  const text=(xy,str,cls='dim',anchor='middle')=>'<text class="'+cls+'" x="'+xy[0]+'" y="'+xy[1]+'" text-anchor="'+anchor+'" dominant-baseline="central">'+esc(str)+'</text>'
  const badge=(xy,str,hot=false)=>{
    const w=20+String(str).length*9.5
    return '<rect x="'+(xy[0]-w/2)+'" y="'+(xy[1]-15)+'" width="'+w+'" height="30" rx="7" fill="'+(hot?'#a74416':'#143e49')+'"/>'+text(xy,str,'bubble')
  }
  const project=p=>{
    const q=p.clone().project(camera)
    return [+(360+360*q.x).toFixed(2),+(247-247*q.y).toFixed(2)]
  }
  const at=(id,pt)=>xyz(pt).add(group.get(id).userData.shift)
  const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
  let mode=0,index=0,zoom=1,apart=false,angle=.56,pitch=.36,drag=null,qa=[]
  const entry=()=>mode===3?qa[index]:null
  const current=()=>mode===1?ops[index]:mode===4?opFor(detail[index]):entry()?.op
  const assembly=()=>mode===2?fit[index]:entry()?.step
  const cut=()=>cuts.find(c=>c.step===current()?.step)
  const focus=()=>item((mode===6&&checks[index]?.parts[0])||(mode===5&&issues[index]?.part)||assembly()?.part||entry()?.pid||cut()?.part||current()?.parts[0]||data[index]?.part)
  const calc=m.calculation,checks=calc.checks
  const metric=c=>({max_deflection:t('Peak deflection','最大挠度'),tipping:t('Tipping margin','抗倾覆边距'),
    sliding:t('Sliding','抗滑移'),distributed_joint_force:t('Joint demand','节点受力'),
    inspection_plan:t('Inspection plan','检验计划'),installation_route:t('Assembly path','装入路径'),
    features_exportable:t('Feature export','加工特征导出'),stock_match:t('Stock match','材料匹配'),
    envelope:t('Envelope','外形尺寸')})[c.metric]||c.metric
  const value=x=>Array.isArray(x)?x.map(value).join(' / '):typeof x==='object'&&x!==null?JSON.stringify(x):num(x)
  const statusName=x=>({FAIL:t('Failed · hold','未通过 · 暂停'),INCOMPLETE:t('Evidence missing','缺少依据'),
    REVIEW:t('Review','待复核'),WITHIN_ASSUMPTIONS:t('Within assumptions','仅在假设内满足')})[x]||x
  // Charts use archived results. A changed display scale never changes a check.
  let reviewView='calculation',magnify=1,flowing=true
  const reviewLabels=()=>({calculation:t('Model','受力模型'),curve:t('Deflection','挠度曲线'),
    path:t('Load path','传力路径'),compare:t('Revisions','前后对比')})
  function supported(c,k){
    return k==='calculation'||k==='curve'&&!!c.load?.profile||k==='path'&&!!c.path?.branches?.length||
      k==='compare'&&!!c.comparison
  }
  const reviewFlat=()=>mode===6&&(checks[index].floor||reviewView!=='calculation')
  const fieldName=k=>({span_mm:t('Span','跨度 mm'),thickness_mm:t('Thickness','厚度 mm'),depth_mm:t('Depth','板深 mm'),
    load_N:t('Load N','载荷 N'),load_basis:t('Load basis','载荷定义'),material:t('Material','材料'),supports:t('Supports','支承'),
    modulus_MPa:t('Modulus MPa','弹性模量 MPa'),limit:t('Limit mm','限值 mm'),point_loads:t('Point loads','集中力'),
    gravity_m_s2:t('Gravity','重力加速度'),mass_kg:t('Mass kg','质量 kg'),center_of_mass_mm:t('Center of mass','重心 mm'),
    friction_coefficient:t('Friction coefficient','摩擦系数'),floor_contacts_mm:t('Contacts','支承点 mm'),
    min_tipping_margin_mm:t('Min. edge distance','最小边距 mm')})[k]||k
  function traceCard(c){
    const a=c.trace
    if(!a)return ''
    let html='<details class="answer"'+(c.status==='FAIL'?' open':'')+'><summary>'+t('Check the cause','追溯输入与假设')+'</summary>'
    const tip={
      max_deflection:t('Verify total load and grain direction. Compare span and thickness first. Recheck access, weight and fittings.',
        '先核总载与材料方向。对比缩短跨度或加厚的方案，同时复核净空、重量与五金。'),
      tipping:t('Verify support polygon, mass center, force and application height.','先核实支承边界、重心、外力及施力高度。'),
      sliding:t('Verify contact material, friction and lateral loads.','核对接触材料、摩擦系数及水平载荷。'),
      distributed_joint_force:t('Match both boards to the rated fitting.','核对五金与两侧板材的额定承载依据。')
    }
    html+='<p>'+esc(tip[c.metric]||a.verify)+'</p><small>'+t('Model dependencies only. Verify physical causes separately.',
      '这里列出计算依赖。实际失效原因须由试件验证。')+'</small>'
    for(const [k,v] of Object.entries(a.inputs))html+=fact(fieldName(k),value(v))
    if(a.material_trials.length){
      html+='<p>'+t('Material trials · same geometry and load','材料试算 · 几何与载荷不变')+'</p>'
      for(const x of a.material_trials)html+=fact(x.id,num(x.result_mm)+' mm · '+num(x.modulus_MPa)+' MPa · '+value(x.source))
    }
    return html+'</details>'
  }
  function revisionCard(c){
    if(!c.comparison)return ''
    const d=c.comparison
    let html='<details class="answer"'+(reviewView==='compare'?' open':'')+'><summary>'+t('Changed inputs','输入差异')+'</summary>'
    if(d.conditions_changed)html+='<p class="alert">'+t('Load case or criteria changed. Do not attribute the difference to geometry alone.',
      '工况或限值有变化，不能把结果差异单独归因于结构。')+'</p>'
    if(d.source_changed)html+='<small>'+t('Evidence sources changed.','取值依据有变化。')+'</small>'
    for(const [k,x] of Object.entries(d.changed))html+=fact(fieldName(k),value(x.before)+' → '+value(x.after))
    if(!Object.keys(d.changed).length)html+=t('No change in listed inputs.','所列输入一致。')
    return html+'</details>'
  }
  function curveScene(c){
    const b=c.load,L=b.span_mm,ratio=560/L
    // Span is drawn to scale. Only vertical displacement is magnified.
    const maxZoom=170/(ratio*Math.max(c.value,c.limit))
    const z=1+(Math.max(1,maxZoom)-1)*magnify
    const sy=ratio*Math.min(maxZoom,z),y=154,peak=y+c.value*sy,limit=y+c.limit*sy
    const xy=b.profile.map((a,i)=>[80+560*i/(b.profile.length-1),y+a*c.value*sy])
    const hue=c.status==='FAIL'?'#ac451b':'#09675f'
    let svg=text([360,30],c.target+' · '+t('Uniform load','均布总载')+' '+num(b.load_N)+' N')+
      text([360,65],t('Vertical scale ×','竖向位移 ×')+num(+(sy/ratio).toFixed(3))+'   /   '+t('Static estimate','静力试算'))
    for(let i=0;i<9;i++){
      const x=80+i*70
      svg+=line([x,90],[x,137],'#668687',2)+'<path d="M'+(x-5)+' 128l5 10 5-10" fill="#668687"/>'
    }
    svg+='<polygon points="80,154 '+xy.join(' ')+' 640,154" fill="'+hue+'" opacity=".10"/>'+
      line([60,y],[660,y],'#214e55',3)+line([55,limit],[665,limit],'#986b11',2,'8 5')+
      '<path d="M'+xy.join(' L')+'" fill="none"'+style(hue,4)+'/>'+
      line([360,y],[360,peak],hue,2,'3 3')+circle([360,peak],6,hue)
    for(const x of [80,640])svg+='<path d="M'+x+' 155l-13 22h26z" fill="#174b51"/>'
    svg+=line([80,364],[640,364],'#6b8988')+badge([360,364],'L = '+num(L)+' mm')+
      text([360,411],t('Midspan peak ','跨中峰值 ')+num(c.value)+' mm   /   '+t('Dashed limit ','虚线限值 ')+num(c.limit)+' mm')+
      text([360,456],t('Simple supports · uniform load · elastic bending','简支 · 均布载荷 · 弹性弯曲'))
    return svg
  }
  function pathScene(c){
    const p=c.path
    const wire=(a,b)=>line(a,b,'#b2cfca',6)+'<g class="'+(flowing?'running':'')+'">'+line(a,b,'#006d61',3,'9 12')+'</g>'
    let svg=text([360,28],t('Load distribution · schematic','节点分配 · 传力示意'))+
      badge([360,75],p.target+'   '+num(p.load_N)+' N',true)
    p.branches.forEach((b,j)=>{
      const x=180+360*j
      svg+=wire([360,96],[x,147])+badge([x,164],b.joint+'   '+num(b.reaction_N)+' N')
      const rows=b.positions,n=rows.length
      if(!n)svg+=text([x,265],t('Distribution unverified','受力分配待核实'))
      const visible=n>4?[...rows].sort((a,b)=>b.vertical_N-a.vertical_N).slice(0,3):rows
      if(n>4)svg+=text([x,211],t('Top 3 · all in panel','前三项 · 详见侧栏'))
      for(let i=0;i<visible.length;i++){
        const pt=visible[i],y=214+126*(i+.5)/visible.length
        const f=Object.values(calc.features).find(v=>v.connector===pt.id&&v.part===b.route[2])
        const label=f?f.part+' / '+f.mark:'Y '+num(pt.y_mm)
        svg+=line([x-143,y],[x-119,y],'#0a6e63',2)+
          '<g'+(f?' data-act="op'+f.step+'" style="cursor:pointer"':'')+'><title>'+esc(pt.id)+'</title>'+
          '<rect x="'+(x-120)+'" y="'+(y-15)+'" width="256" height="30" rx="5" fill="#fff"/>'+
          text([x-111,y],label,'dim','start')+text([x+125,y],num(+pt.vertical_N.toFixed(4))+' N','dim','end')+'</g>'
      }
      svg+=wire([x,180],[x-143,190])+wire([x-143,190],[x-143,374])+line([x-143,374],[x-108,374],'#0a6e63',2)+
        text([x,374],b.route.slice(2).join(' → '))+
        text([x,416],b.capacity_N==null?t('Rating missing','额定承载缺证'):t('Reserve ','余量 ')+num(b.reserve_N)+' N')
    })
    return svg+text([360,465],t('Lines show transfer order only.','虚线仅示传递顺序，速度无物理含义。'))
  }
  function comparisonScene(c){
    const old=c.before,items=[old,c],unit=c.metric==='sliding'?'N':c.unit||''
    const result=x=>c.metric==='sliding'?x.margin:x.value
    const limit=x=>c.metric==='sliding'?0:x.limit
    const values=items.flatMap(x=>[result(x),limit(x)]).filter(Number.isFinite)
    const lo=Math.min(...values,0),hi=Math.max(...values,0),px=x=>80+560*(x-lo)/(hi-lo||1)
    let svg=text([360,32],c.target+' · '+(c.metric==='sliding'?t('Sliding reserve','抗滑余量'):metric(c)))+
      text([360,68],t('Revision history · common scale','版本追溯 · 统一标尺'))
    items.forEach((x,i)=>{
      const y=158+i*148,v=result(x),z=limit(x),rev=i?calc.revision:calc.previous.revision
      svg+=text([80,y-36],'V'+rev+' · '+x.id+'   '+value(v)+' '+unit,'dim','start')+
        text([640,y-36],statusName(x.status),'dim','end')+
        line([80,y],[640,y],'#c9dcd9',15)+line([px(0),y-11],[px(0),y+11],'#628183',2)
      if(Number.isFinite(v))svg+=line([px(0),y],[px(v),y],x.status==='FAIL'?'#af431b':'#006e60',15)
      if(Number.isFinite(z))svg+=line([px(z),y-16],[px(z),y+16],'#153846',4)+
        text([360,y+37],t('Limit ','限值 ')+value(z)+' '+unit)
    })
    return svg+text([360,407],c.comparison.conditions_changed?
      t('Changed conditions · review inputs','工况或限值发生变化 · 请核对输入'):t('Check assumptions and scope.','请核对假设和适用范围。'))+
      text([360,452],t('Both verdicts remain independent.','两个版本分别判定，历史意见不转入新版。'))
  }
  function calcCard(c,choices,heading){
    const stage=calc.stages[c.stage],b=c.load,path=c.path
    const unit=c.unit?' '+c.unit:''
    let html=heading(t('ENGINEERING REVIEW','联合审阅')+'   /   '+c.id,c.target+' · '+metric(c))+
      choices(checks,x=>x.id+' · '+x.target+' · '+metric(x)+' · '+statusName(x.status))+
      '<div class="'+(c.status==='WITHIN_ASSUMPTIONS'?'lead':'alert')+'">'+esc(statusName(c.status))+'</div>'+
      '<div>'+fact(t('Calculation result','计算结果'),value(c.value)+unit)+fact(t('Limit','限值'),(c.operator||'')+' '+value(c.limit)+unit)+
      fact(t('Margin','余量'),value(c.margin)+unit)+'</div>'
    html+=revisionCard(c)
    if(c.before&&calc.previous.facts_changed)html+='<small>'+t('Inputs changed. Recheck the load case.','输入已变，须重新核对工况。')+'</small>'
    if(c.before)html+=fact(t('Prior / limit','上版值 / 限值'),'V'+calc.previous.revision+' · '+value(c.before.value)+' / '+value(c.before.limit)+unit+' · '+statusName(c.before.status))
    if(b){
      html+='<div class="lead"><b>δ = 5WL³ / (384EI)</b><br>I = bh³ / 12</div>'+
        '<div>'+fact(b.load_basis==='PAYLOAD_ONLY'?t('Payload only','仅净载'):t('Uniform total W','均布总载 W'),num(b.load_N)+' N · '+b.load_basis)+fact('L × b × h',dims(b.dimensions_mm)+' mm')+
        fact('E',num(b.modulus_MPa)+' MPa · '+b.material)+fact(t('Peak stress','弯曲应力峰值'),num(b.stress_MPa)+' MPa')+'</div>'+
        '<small>'+t('Simply supported elastic span. No creep, shear or joint failure model.','简支、线弹性、均布总载。未计蠕变、剪切或节点破坏。')+'</small>'
    }
    if(path){
      html+='<details open class="answer"><summary>'+t('Load path','载荷传递')+' · '+esc(statusName(path.status))+'</summary>'
      for(const branch of path.branches){
        html+='<b>'+esc(branch.route.join(' → '))+'</b>'+fact(t('Reaction','支反力'),num(branch.reaction_N)+' N')
        if(branch.capacity_N!=null)html+=fact(t('Per fitting limit','单件限值'),num(branch.capacity_N)+' N · '+branch.rating_source)+
          fact(t('Reserve','余量'),num(branch.reserve_N)+' N')
        for(const p of branch.positions){
          html+=fact(p.id,num(p.vertical_N)+' N')
          for(const f of Object.values(calc.features).filter(x=>x.connector===p.id))
            html+=btn('op'+f.step,f.part+' · '+f.sheet+' / '+f.mark)
        }
      }
      html+='<small>'+esc(calc.load_scope)+'</small></details>'
    }
    if(c.floor)html+=fact(t('Projected center','合力作用点投影'),dims(c.floor.center)+' mm')+
      fact(t('Sliding reserve','抗滑余量'),num(c.floor.case.sliding_reserve_N)+' N')
    const missing=[...new Set([...(c.missing||[]),...(path?.missing||[]),...(c.trace?.missing||[])])]
    if(missing.length)html+='<div class="alert">'+t('Missing · ','缺项 · ')+esc(missing.map(k=>k==='matched_joint_rating'?t('Matching fitting capacity and stock','缺少与板材及五金型号匹配的额定承载依据'):k).join(' / '))+'</div>'
    html+=traceCard(c)
    html+=fact(t('Plugin action','插件建议'),stage.next_action)+fact(t('Agent · stage','Agent · 本阶段'),stage.host||t('No opinion','暂无意见'))
    if(stage.unresolved.length)html+=fact(t('Open at stage','本阶段未结事项'),stage.unresolved.join(' / '))
    if(calc.open_findings.some(x=>x.check_ids.includes(c.id)))
      html+='<div class="alert">'+t('Open discussion or revision request','本项仍有未结异议或修改要求')+'</div>'
    for(const row of calc.history.filter(x=>c.notes.includes(x.request_id))){
      html+='<details class="answer"><summary>'+esc(row.request_id+' · '+row.assessment.outcome)+'</summary>'+
        esc(row.assessment.risks)+'<br>'+link('note'+calc.history.indexOf(row),t('Review record','复议记录'))+'</details>'
    }
    if(!calc.journal_available||calc.damaged)html+='<div class="alert">'+t('Evidence damaged · hold','证据链损坏，暂停')+'</div>'
    html+='<details class="answer"><summary>'+t('Inputs and limits','来源与适用范围')+'</summary>'+
      esc([c.algorithm,value(c.source),...(c.assumptions||[]),c.action].filter(Boolean).join(' · '))+'</details>'
    const links=c.features.map(id=>calc.features[id]).filter(x=>x.quality.length)
    if(links.length)html+='<details class="answer"><summary>'+t('Related setups','相关加工面')+' · '+links.length+'</summary><div class="bar picks">'+
      links.map(x=>btn('op'+x.step,x.part+' · '+x.sheet+' / '+x.mark)).join('')+'</div></details>'
    return html+'<div class="bar bottom">'+link('calc'+c.id,t('Full record','完整依据'))+link('s6',t('Review history','意见与试件'))+'</div>'
  }
  function floorScene(c){
    const {polygon,center,edge}=c.floor,all=polygon.concat(center?[center]:[])
    const xs=all.map(p=>p[0]),ys=all.map(p=>p[1])
    const lo=[Math.min(...xs),Math.min(...ys)],hi=[Math.max(...xs),Math.max(...ys)]
    const scale=Math.min(555/(hi[0]-lo[0]),280/(hi[1]-lo[1]))
    const plot=p=>[360+(p[0]-(hi[0]+lo[0])/2)*scale,242-(p[1]-(hi[1]+lo[1])/2)*scale]
    let svg=text([360,30],c.target+' · '+t('Support polygon · plan XY','支承多边形 · XY 俯视'))+
      '<polygon points="'+polygon.map(plot).join(' ')+'" fill="#c6e3dd" stroke="#09675f" stroke-width="2.5"/>'
    if(c.metric==="tipping"&&edge.length===2)svg+=line(plot(edge[0]),plot(edge[1]),'#b9471b',5)
    for(const p of polygon)svg+=circle(plot(p),5,'#0b6055')
    if(center){
      const p=plot(center)
      svg+=circle(p,9,'#9e401d')+circle(p,4,'#fff')+text([clamp(p[0],100,620),p[1]-23],t('Resultant','合力投影'))
    }
    if(c.metric==='sliding')return svg+text([360,423],t('Sliding reserve ','抗滑余量 ')+num(c.floor.case.sliding_reserve_N)+' N')+
      text([360,458],t('Check tipping independently.','抗倾覆单独判定。'))
    return svg+text([360,423],t('Critical edge distance ','临界边有向距离 ')+num(c.floor.case.minimum_edge_distance_mm)+' mm')+
      text([360,458],t('Sliding is checked separately.','抗滑移单独判定。'))
  }
  function forceOverlay(c){
    let svg=text([360,24],c.id+' · '+c.target+' · '+metric(c))
    if(!c.load)return svg
    const target=group.get(c.target),center=target.position.clone()
    const point=(f,z)=>project(center.clone().add(new V(f*target.scale.x,0,z*target.scale.z)))
    function arrow(a,b,color){
      const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy)
      if(d<8)return ''
      let marks=line(a,b,color,2.8)
      for(const sign of [1,-1])marks+=line(b,[b[0]-(dx*10+sign*dy*5)/d,b[1]-(dy*10-sign*dx*5)/d],color,2.8)
      return marks
    }
    const top=point(0,.5)
    if(c.load.load_N!=null){
      for(const f of [-.4,-.2,0,.2,.4]){
        const p=point(f,.5)
        svg+=arrow([p[0],p[1]-42],p,'#ae481c')
      }
      svg+=text([top[0],top[1]-66],(c.load.load_basis==='PAYLOAD_ONLY'?t('Payload ','仅净载 '):t('Total ','合计 '))+num(c.load.load_N)+' N')
    }
    for(const branch of c.path?.branches||[]){
      const p=branch.route.map(name=>group.get(name)).find(mesh=>mesh&&mesh!==target)
      if(!p)continue
      const b=point(p.position.x<center.x?-.5:.5,-.5)
      svg+=arrow([b[0],b[1]+45],b,'#056e64')+text([b[0],b[1]+62],num(+branch.reaction_N.toFixed(3))+' N')
    }
    if(typeof c.value==='number'&&c.limit>0){
      const x=80,y=432,w=560,k=w/Math.max(c.limit,c.value,1e-12)
      svg+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="12" fill="#ccdcda"/>'+
        '<rect x="'+x+'" y="'+y+'" width="'+c.value*k+'" height="12" fill="'+(c.status==='FAIL'?'#ad481c':'#09675f')+'"/>'+
        line([x+c.limit*k,y-5],[x+c.limit*k,y+17],'#163840',3)+text([360,469],
          t('Peak ','峰值 ')+num(c.value)+' mm   /   '+t('Limit ','限值 ')+num(c.limit)+' mm')
    }else svg+=text([360,462],t('Insufficient evidence for a comparison','比较依据不足'))
    return svg
  }
  const total=()=>[data.length,ops.length,fit.length,qa.length,detail.length,issues.length,checks.length][mode]
  const detail=cuts.filter(c=>!c.review_only).sort((a,b)=>a.step-b.step)
  const issues=m.access.conflicts
  const assemblyTopics=['assembly','pick','anchor','prefit','align','insert','seating','driver','verify','hold']
  const guideActions={curve:'Deflection',path:'Load transfer',compare:'Revision history',calculation:'Review the calculation',face:'Identify the entry face',datum:'Trace the zero',section:'Check the section',joint:'Identify the fitting',assembly:'Check placement',interference:'Find the blocker',inspect:'Verify limits'}
  let evidenceChanged=false,feedback=null,slice=0,showPin=true,lesson=null,follow=true,lastCue='',returnQuestion=-1
  function applyLesson(l){
    if(!l||(!Object.hasOwn(guideActions,l.topic)&&!assemblyTopics.includes(l.topic))||!Number.isInteger(l.step)||l.step<1)return
    const idx=detail.findIndex(c=>c.step===l.step)
    const k=Object.hasOwn(reviewLabels(),l.topic)?6:l.topic==='interference'?5:assemblyTopics.includes(l.topic)?2:['joint','section'].includes(l.topic)?4:1
    const target=k===4?idx:l.step-1
    if(target<0||target>=[data.length,ops.length,fit.length,qa.length,detail.length,issues.length,checks.length][k])return
    if(k===2&&l.topic!=='assembly'&&(l.topic==='seating'?!fit[target].seating_view:!fit[target].phases.includes(l.topic)))return
    lesson=l
    go(k,target,true,l.topic)
  }
  function why(l){
    const note=feedback===null?'':feedback?t('That choice matches. Now verify the rest. ','这一项选对了，还要核对其他条件。'):t('That choice conflicts with this revision. Stop and compare. ','所选做法与本版不符，先暂停对照。')
    if(mode===6)return t('Check assumptions, scope and unresolved findings.','先核对计算前提、适用范围及未决意见。')
    if(mode===2)return note+t('Explain the prerequisites and when to pause.','请复述前置条件和暂停条件。')
    const xy={face:'先认板件，再确认从哪一面进刀。用零点核对是否看反。',datum:'先找零点，再读有效坐标。封边后的数值不要重复扣边。',section:'沿加工面往里看。分清孔深、余壁和贯通。',joint:'把销身或五金与孔对齐，看埋入段和孔底余量。',assembly:'按前序件和允许方向复述，受阻时暂停。',interference:'先说出哪条路径被拒绝，再判断是碰撞、规则限制还是空间不足。',inspect:'先核对限值和来源。缺少标准不能判合格。'}
    const c=cut()
    let fact=''
    if(l.topic==='datum'&&c){
      fact=datum(c)+' · '+pos(c)+' mm. '
      if(c.datum==='FINISHED'&&c.sheet_point.some((x,i)=>x!==c.point_mm[i]))
        fact+=t('Before banding the same point reads ','同一点在封边前的净板坐标为 ')+c.sheet_point.map(num).join(' / ')+' mm. '
    }
    if(l.topic==='face'&&c)fact=c.part+' · '+faceLabel(c)+'. '
    return note+fact+t(guideActions[l.topic]+'. Explain it again in your own words.',xy[l.topic])
  }
  function conflictLabel(b){
    if(b==='entry-rule')return t('Entry rule','指定进入方向限制')
    if(b==='temporary-support')return t('Seat from above only','临时支承要求从上方放入')
    if(b==='slide-axis')return t('Wrong sliding axis','滑动轴不符')
    if(b==='workspace')return t('Outside workspace','超出操作空间')
    if(b.startsWith('fixture:'))return t('Fixture intersection ','工装干涉 ')+b.slice(8)
    if(part(b))return t('Panel intersection ','板件干涉 ')+b
    if(m.connections.some(h=>h.id===b))return t('Fitting obstruction ','五金阻挡 ')+b
    if(b.startsWith('J.'))return t('Joint entry constraint ','连接方向限制 ')+b
    return b
  }
  function issueScene(r){
    // The path envelope is projected from the plan’s exact start and end poses. Never animate a rejected approach.
    const selected=part(r.part),offset=r.offset||[0,0,0]
    const boxes=[]
    if(selected){
      const start=xyz(selected.origin).add(v(offset)),end=xyz(selected.origin),size=xyz(selected.size)
      boxes.push({low:start.clone().min(end),high:start.clone().max(end).add(size),color:'#e2b573',label:t('Travel envelope','移动包络')})
      boxes.push({low:end.clone(),high:end.clone().add(size),color:'#21847d',label:selected.part})
    }
    for(const b of r.blockers){
      const p=part(b),f=m.fixtures.find(x=>'fixture:'+x.id===b)
      if(p||f){
        const low=p?xyz(p.origin):v(f.origin_mm)
        boxes.push({low,high:low.clone().add(p?xyz(p.size):v(f.size_mm)),color:'#bf4926',label:p?b:f.id})
      }
    }
    const axis=offset.findIndex(n=>n!==0),lateral=axis===0?1:0,vertical=axis<0?2:axis
    const xy=pt=>[pt.getComponent(lateral),pt.getComponent(vertical)]
    const region=new T.Box3()
    for(const b of boxes){region.expandByPoint(b.low);region.expandByPoint(b.high)}
    if(!boxes.length)return text([360,245],t('No confirmed approach','没有确认可用的进入方向'))
    const a=xy(region.min),b=xy(region.max),scale=Math.min(510/(b[0]-a[0]),285/(b[1]-a[1]))
    const proj=pt=>{const [x,y]=xy(pt);return [360+(x-(a[0]+b[0])/2)*scale,242-(y-(a[1]+b[1])/2)*scale]}
    let svg=text([360,36],t('Rejected approach','被拒绝的进入方向')+'   '+(r.part||'')+'  /  '+r.side+'   ·   '+axes[lateral].toUpperCase()+'–'+axes[vertical].toUpperCase())
    boxes.forEach(({low,high,label,color},i)=>{
      const [x,y]=proj(low),[right,top]=proj(high)
      svg+='<polygon points="'+[[x,y],[right,y],[right,top],[x,top]].join(' ')+'" fill="'+color+'" fill-opacity="'+(i===0 ? .2:.82)+'" stroke="'+color+'" stroke-width="2" '+(i?'':'stroke-dasharray="6 4"')+'/>'
      if(i===0)svg+=text([360,75],label)
      else if(i<6){
        const tag=[i===1?75:643,i===1?342:128+(i-2)*64]
        svg+=line([(x+right)/2,(y+top)/2],tag,color)+badge(tag,label,i>1)
      }
    })
    svg+=text([360,430],t('Blocked · do not replay this approach','已拦截 · 不演示受阻路径'))
    return svg+text([360,459],t('Projection only · read the calculated findings','投影仅供定位 · 结论以 计算检查项为准'))
  }
  function partGeometry(mesh,p,job,isolated){
    const stage=isolated?job.step:Infinity
    const low=mesh.position.clone().sub(mesh.userData.shift).addScaledVector(mesh.scale,-.5)
    const mask=cuts.filter(f=>f.part===p.part&&f.step<=stage&&!f.review_only)
    const key=[...low.toArray(),...mesh.scale.toArray(),mask.length].join(',')
    if(mesh.stockKey!==key){
      if(mesh.solid)mesh.solid.geometry.dispose()
      mesh.solid=panelSolid(T,p,low,mesh.scale,mask)
      mesh.geometry=mesh.solid.geometry
      mesh.stockKey=key
    }
    return mesh.solid
  }
  function detailCard(c){
    const h=m.connections.find(x=>x.id===c.connector)
    const pin=h&&h.method!=='HINGE'
    const attrs=pin?fact(t('Hardware','五金'),h.sku+' · Ø'+num(h.diameter_mm)+' × '+num(h.length_mm))+
      fact(t('Parts','关联板件'),list(h.parts)):''
    let extra=''
    if(pin&&['SUPPORT','DOWEL'].includes(h.method)){
      const sign=c.direction[0]==='+'?1:-1
      const a=(h.start_mm[h.axis]-c.entry[h.axis])*sign
      const embed=Math.max(a,a+h.length_mm*h.sign*sign)
      extra=fact(t('Engagement','孔内埋入'),num(embed)+' mm')+
        fact(t('Bottom gap','孔底余量'),num(c.depth_mm-embed)+' mm')+
        fact(t('Ø difference','标称直径差'),num(c.diameter_mm-h.diameter_mm)+' mm')
      if(h.method==='SUPPORT'){
        const support=m.setup.supports?.find(x=>x.receiver===c.part&&x.shelf===h.parts[1])
        if(support)extra+=fact(t('Reach − gap','外伸 − 板间隙'),num(support.reach_mm)+' − '+num(support.gap_mm)+' = '+num(support.reach_mm-support.gap_mm))
      }
    }
    const links=detail.map((x,k)=>'<option value="'+k+'"'+(c===x?' selected':'')+'>#'+x.step+' · '+esc(x.part+' '+x.mark+' '+nameOf(opFor(x)))+'</option>').join('')
    return '<div class="over">'+t('LOCAL SECTION · mm','局部剖视 · mm')+'</div><h3>'+esc(c.part+' / '+c.sheet+' / '+c.mark)+'</h3>'+
      '<select id="choices" aria-label="'+t('Feature','特征')+'">'+links+'</select>'+
      '<div class="bar">'+btn('op'+c.step,t('Entry face','回到加工面'))+btn('center',t('Center','回中心'))+
      (pin?btn('pin',t('Fitting','五金'),showPin):'')+'</div>'+
      '<small>'+t('Slide section across the feature','横移切面，查看开口变化')+'</small><input id="slice" type="range" min="-99" max="99" value="'+Math.round(slice*100)+'" aria-label="'+t('Section offset','切面偏移')+'">'+
      '<div>'+fact(t('Feature','特征'),drill(c))+fact(t('Bottom','孔槽底部'),c.chain.through?t('Through','贯通'):t('Wall ','余壁 ')+num(c.chain.wall_mm)+' mm')+attrs+extra+'</div>'+
      '<small>'+t('Local nominal section only. No retention or fit approval.','局部名义剖面。仅显示当前板件和选中五金轴身，不代表已验证配合或承载。')+'</small>'+
      '<div class="bar bottom">'+btn('prev',t('Previous','上一处'),false,!index)+link('q'+c.step,t('Inspect','检验'))+btn('next',t('Next','下一处'),false,index+1===detail.length)+'</div>'
  }
  function chainCard(c){
    if(!c.chain)return ''
    const rows=c.chain.axes.map(a=>{
      const values=[a.near_band_mm,a.core_position_mm,a.feature_span_mm,a.remainder_mm,a.far_band_mm]
      return fact(a.axis.toUpperCase()+' → '+num(a.finished_mm),values.map(num).join(' + '))
    })
    return '<details class="answer" '+(lesson?.topic==='datum'?'open':'')+'><summary>'+t('Dimension chain','展开尺寸链')+'</summary><small>'+
      t('Near strip + core position + slot span + remainder + far strip. Bores use centers.','近边厚 + 净板定位 + 槽跨度 + 剩余距离 + 远边厚。孔按中心算，跨度取 0。')+'</small>'+rows.join('')+'</details>'
  }
  function issueCard(r){
    return '<div class="over">'+t('ACCESS REVIEW','进入空间复核')+' · '+(index+1)+' / '+issues.length+'</div><h3>'+esc((r.part||'—')+' · '+r.side)+'</h3>'+
      '<select id="choices" aria-label="'+t('Rejected paths','受阻路径')+'">'+issues.map((x,k)=>'<option value="'+k+'"'+(index===k?' selected':'')+'>'+esc('#'+(k+1)+' '+(x.part||'')+' '+x.side+' · '+conflictLabel(x.blockers[0]))+'</option>').join('')+'</select>'+
      '<div class="alert">'+r.blockers.map(x=>esc(conflictLabel(x))).join('<br>')+'</div>'+
      fact(t('Route','当前计划'),m.route==='ROUTE_FOUND'?t('Other route found','另有候选路径'):t('No full route','没有完整路线'))+
      '<p class="hint">'+t('Review the fixture, entry constraints and real access. A rejected alternative is not a failure of a different path.','复核工装、限定进入方向和实际空间。只拦截该方向，其他路线须按各自检查结果判断。')+'</p>'+
      '<div class="bar bottom">'+btn('prev',t('Previous','上一项'),false,!index)+btn('next',t('Next','下一项'),false,index+1===issues.length)+'</div>'
  }
  function setCamera(reference=null){
    angle=.56;pitch=.36;zoom=1
    if(mode===6)zoom=.88
    if(mode===2){
      const side=assembly().entry
      if(['align','insert','verify'].includes(trial.phase)){
        angle=side[1]==='y'?1.18:.48
        pitch=side[1]==='z' ? .28:.42
      }
    }
    const c=reference||cut()
    if(c){
      const normal=outward(c)
      angle=Math.atan2(normal.x,-normal.y)
      if(Math.abs(normal.z)>.9)angle=0
      pitch=normal.z*(Math.PI/2-.00001)
    }
  }
  function setup(){
    const job=current(),step=assembly(),id=focus(),selected=part(id)
    const isolated=job&&!['TRIAL_FITTING','ASSEMBLE'].includes(job.task)&&job.parts.length===1
    const picking=mode===2&&['pick','hold'].includes(trial.phase)
    const moving=mode===2&&['align','insert'].includes(trial.phase)
    const offset=moving?v(step.offset):new V()
    const bounds=new T.Box3()
    for(const p of data){
      const mesh=group.get(p.part),active=id===p.part
      mesh.visible=mode===6&&checks[index].parts.length?checks[index].parts.includes(p.part):(isolated||picking)?active:step?fit.slice(0,fit.indexOf(step)+1).some(k=>k.part===p.part):true
      const shift=new V(),size=xyz(p.size),low=xyz(p.origin)
      if(job&&isolated&&p.core_mm){
        for(const k of Object.keys(p.bands)){
          const width=p.bands[k],a=p.axes['uv'.indexOf(k[0])]
          const band=ops.find(o=>o.edge===k&&o.parts[0]===p.part)
          if(width&&band&&band.step>job.step){
            size[a]-=width
            if(k.endsWith('Min'))low[a]+=width
          }
        }
      }
      if(apart&&mode===0){
        shift.copy(low).addScaledVector(size,.5).sub(home).multiplyScalar(.48)
      }
      if(moving&&active)shift.copy(offset).multiplyScalar(1-trial.position())
      const center=low.addScaledVector(size,.5).add(shift)
      mesh.scale.copy(size);mesh.position.copy(center)
      mesh.userData={active:mode===6?checks[index].parts[0]===p.part:active,shift}
      if(mesh.visible){
        bounds.expandByObject(mesh)
        if(moving&&active){
          const rest=center.clone().sub(shift)
          for(const end of [rest,rest.clone().add(offset)]){
            bounds.expandByPoint(end.clone().addScaledVector(size,.5))
            bounds.expandByPoint(end.clone().addScaledVector(size,-.5))
          }
        }
      }
    }
    scene.updateMatrixWorld(true)
    const pivot=bounds.getCenter(new V()),dir=new V(Math.sin(angle)*Math.cos(pitch),-Math.cos(angle)*Math.cos(pitch),Math.sin(pitch))
    camera.position.copy(pivot).addScaledVector(dir,Math.max(extent*8,10000))
    camera.up.set(0,0,1);camera.lookAt(pivot)
    camera.updateMatrixWorld()
    const d=bounds.getSize(new V()),rot=camera.matrixWorldInverse.elements
    const span=i=>Math.abs(rot[i])*d.x+Math.abs(rot[i+4])*d.y+Math.abs(rot[i+8])*d.z
    camera.zoom=Math.min(550/Math.max(span(0),.1),355/Math.max(span(1),.1),575/d.length())*zoom
    camera.updateProjectionMatrix()
    return {dir,id,job,step,offset,isolated}
  }
  // Order separated, axis-aligned solids by their separating planes before painting visible faces.
  function ordered(dir){
    const pending=scene.children.filter(p=>p.visible).sort((a,b)=>dir.dot(a.position)-dir.dot(b.position))
    const behind=(a,b)=>[...axes].some(k=>Math.abs(dir[k])>1e-6&&(b.position[k]-a.position[k])*Math.sign(dir[k])>=(a.scale[k]+b.scale[k])/2-1e-8)
    const result=[]
    while(pending.length){
      const i=pending.findIndex(b=>!pending.some(a=>a!==b&&behind(a,b)&&!behind(b,a)))
      result.push(pending.splice(Math.max(i,0),1)[0])
    }
    return result
  }
  function draw(){
    if(mode===2&&trial.local>=0){
      const s=assembly()
      get('drawing').innerHTML=seatingSection(m,s,trial.local,s.travel_mm*(1-trial.position()),{num,t,text,line,badge})
      return
    }
    if(mode===2&&trial.teaching()){
      get('drawing').innerHTML=cutSection(m,trial.feature(),0,true,{num,t,text,line,badge,esc},trial.ratio)
      return
    }
    if(mode===4){
      get('drawing').innerHTML=cutSection(m,detail[index],slice,showPin,{num,t,text,line,badge,esc})
      return
    }
    if(mode===6&&reviewView!=='calculation'){
      const render={curve:curveScene,path:pathScene,compare:comparisonScene}[reviewView]
      get('drawing').innerHTML=render(checks[index])
      return
    }
    if(mode===6&&checks[index].floor){
      get('drawing').innerHTML=floorScene(checks[index])
      return
    }
    if(mode===5){
      get('drawing').innerHTML=issueScene(issues[index])
      return
    }
    const {dir,id,job,step,offset,isolated}=setup(),sel=cut()
    let svg='',labels='',marks='',omitted=false
    const anchor=new V()
    const colors=[['#98bfbf','#b4d6d1','#d2e8e0'],['#ce8450','#edb379','#ffdb9d']]
    const sorted=ordered(dir),fitIndex=fit.indexOf(step)
    for(const mesh of sorted){
      const p=part(mesh.name),model=mesh.matrixWorld,hot=mesh.userData.active
      const stock=partGeometry(mesh,p,job,isolated)
      if(cuts.some(c=>c.part===p.part&&!c.review_only&&(!isolated||c.step<=job.step)&&!stock.cavities.some(k=>k.c===c)))omitted=true
      const corners=Array.from({length:8},(_,i)=>new V(i&1 ? .5:-.5,i&2 ? .5:-.5,i&4 ? .5:-.5).applyMatrix4(model))
      svg+='<g data-part="'+esc(mesh.name)+'">'
      for(let i=0;i<3;i++){
        const k=axes[i],a=1<<((i+1)%3),b=1<<((i+2)%3),start=dir[k]>0?1<<i:0
        if(Math.abs(dir[k])<1e-6)continue
        const pts=[start,start|a,start|a|b,start|b].map(j=>project(corners[j]))
        const color=colors[hot?1:0][i]
        const face=stock.faces[k+(start?1:-1)]
        const stroke=style(hot?'#8f542e':'#315761',1.35)
        if(face.holes.length)svg+=solidFace(face,mesh.userData.shift,project,color,stroke,start?1:-1)
        else svg+='<polygon points="'+pts.join(' ')+'" fill="'+color+'"'+stroke+'/>'
        if(k===p.axes[2]&&isolated){
          for(const edge of Object.keys(p.bands)){
            const op=ops.find(o=>o.edge===edge&&o.parts[0]===id)
            if(!p.bands[edge]||!op||op.step>job.step)continue
            const key=p.axes['uv'.indexOf(edge[0])],bit=1<<axes.indexOf(key)
            const x=start|(edge.endsWith('Max')?bit:0),y=x|(bit===a?b:a)
            svg+=line(project(corners[x]),project(corners[y]),op===job?'#a53b0d':'#087266',op===job?7:3)
          }
        }
      }
      for(const c of cuts.filter(c=>c.part===mesh.name&&outward(c).dot(dir)>.0001)){
        if(isolated&&sel&&sel.kind==='SUPPORT_BORE'&&c.kind!=='SUPPORT_BORE')continue
        const pending=isolated&&c.step>job.step
        if(pending&&(!sel||sel.sheet!==c.sheet||sel.kind!==c.kind))continue
        const xy=project(at(c.part,c.entry)),active=c===sel
        if(pending)svg+='<g data-bore="'+c.step+'">'+circle(xy,4,'#385f65')+circle(xy,2.5,'#fff')+'</g>'
        if(!pending&&!stock.cavities.some(k=>k.c===c))svg+=circle(xy,3,'#b54729')
        if(active||isolated&&sel&&sel.sheet===c.sheet&&sel.kind===c.kind||mode===2&&trial.orientation()===c){
          const dx=xy[0]>360?-42:42,dy=xy[1]>247?36:-36
          marks+='<g data-bore="'+c.step+'">'+line(xy,[xy[0]+dx,xy[1]+dy],'#833914')+badge([xy[0]+dx,xy[1]+dy],c.mark,active)+'</g>'
        }
      }
      svg+='</g>'
      if(!isolated&&(mode===0||hot)){
        const xy=project(mesh.position),side=xy[0]<360?-1:1
        const label=[clamp(xy[0]+side*(mesh.scale.z>mesh.scale.x?80:16),50,670),clamp(xy[1]-28,20,470)]
        labels+='<g data-part="'+esc(mesh.name)+'">'+line(xy,label,'#345358')+circle(xy,3.5,'#1c444a')+badge(label,mesh.name,hot)+'</g>'
      }
    }
    if(sel){
      if(outward(sel).dot(dir)>.001){
        const pt=at(id,sel.entry),zero=pt.clone(),p=part(id)
        const lines=[]
        ;[...sel.plane].forEach((a,i)=>{
          const k=p.axes['uvn'.indexOf(a)]
          zero[k]-=sel.point_mm[i]
          const end=pt.clone();end[k]-=sel.point_mm[i]
          lines.push(end)
          const a1=project(pt),a2=project(end)
          marks+=line(a1,a2,'#116b75',1.5,'5 4')
          if(mode!==3&&Math.hypot(a1[0]-a2[0],a1[1]-a2[1])>34){
            const horizontal=Math.abs(a1[0]-a2[0])>Math.abs(a1[1]-a2[1])
            const x=(a1[0]+a2[0])/2+(horizontal?0:(a1[0]>360?39:-39))
            const y=(a1[1]+a2[1])/2+(horizontal?(a1[1]>247?-19:19):0)
            marks+=text([x,y],a.toUpperCase()+' '+num(sel.point_mm[i]))
          }
        })
        for(const end of lines)marks+=line(project(end),project(zero),'#176973',1.4,'5 5')
        const b=project(zero)
        if(mode!==3&&sel.plane==='uv'&&p.axes==='zyx'){
          marks+=text([b[0],b[1]-34],t('Front','前边'), 'dim',b[0]<360?'end':'start')
        }
        marks+=circle(b,5,'#006d64')+text([b[0],b[1]+19],t('Zero','零点'))+circle(project(pt),6,'#ba4413')
      }else marks+=text([360,31],t('Entry face hidden · reset view','已转到背面 · 请复位查看加工面'))
    }
    if(mode===2){
      const mesh=group.get(id),end=mesh.position.clone().sub(mesh.userData.shift)
      const remaining=offset.length()*(1-trial.position())
      let caption=trial.title()
      if(offset.length())caption+='   /   '+t('Remaining ','剩余 ')+num(+remaining.toFixed(2))+' mm'
      if(remaining>.001){
        const points=Array.from({length:8},(_,i)=>project(end.clone().add(new V(i&1 ? .5:-.5,i&2 ? .5:-.5,i&4 ? .5:-.5).multiply(mesh.scale))))
        for(let i=0;i<8;i++)for(const bit of [1,2,4])if(!(i&bit))marks+=line(points[i],points[i|bit],'#126e69',1.5,'6 5')
        const a=project(mesh.position),b=project(end)
        const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
        if(len>18){
          const x=dx/len,y=dy/len
          marks+=line(a,b,'#b04114',4)
          for(const side of [-7,7])marks+=line(b,[b[0]-14*x-side*y,b[1]-14*y+side*x],'#b04114',4)
        }
      }
      marks+=text([360,25],caption)
      if(trial.phase==='verify'&&step.prefit.length){
        step.prefit.forEach((p,i)=>{
          const h=m.connections.find(x=>x.id===p.id)
          const pt=xyz(h.center_mm)
          if(h.method==='SUPPORT')pt.z=h.bearing_height_mm
          const xy=project(pt)
          marks+='<g'+(p.local?' data-joint="'+i+'" style="cursor:pointer"':'')+'>'+circle(xy,10,'#08655d')+text(xy,String(i+1),'bubble')+'</g>'
        })
        marks+=text([360,468],t('Numbered checks · projected joint locations','编号为待查连接点投影 · 逐点核对实物'))
      }
    }
    if(!apart&&!isolated&&(!step||mode!==2||!['pick','hold','verify'].includes(trial.phase))){
      for(const h of m.connections.filter(x=>x.method==='SUPPORT'||step&&x.method==='DOWEL')){
        if(mode===2&&!step.fittings.includes(h.id))continue
        if(step&&!fit.slice(0,fitIndex+1).some(s=>s.fittings.includes(h.id)))continue
        if(job?.fitting&&job.fitting!==h.id)continue
        if(!step&&job?.task!=='TRIAL_FITTING')continue
        const start=xyz(h.start_mm),end=start.clone().addScaledVector(axis(h.axis),h.sign*h.length_mm)
        marks+=line(project(start),project(end),'#934c22',Math.max(4,h.diameter_mm*camera.zoom))+circle(project(end),3,'#fff')
      }
    }
    let key=''
    const o=project(anchor),z=[51,434]
    for(let i=0;i<3;i++){
      const q=project(axis(axes[i]).multiplyScalar(30/camera.zoom))
      const dx=q[0]-o[0],dy=q[1]-o[1]
      if(Math.hypot(dx,dy)>5)key+=line(z,[z[0]+dx,z[1]+dy],triad[i],2.5)+text([z[0]+1.43*dx,z[1]+1.43*dy],axes[i].toUpperCase())
    }
    if(omitted)key+=text([360,474],t('Some cuts shown as markers only. Check the sheet.','部分特征仅标点，未切出实体。请对照加工图。'))
    if(mode===6)marks+=forceOverlay(checks[index])
    get('drawing').innerHTML=svg+labels+marks+key
  }
  const btn=(cmd,label,active=false,off=false)=>'<button type="button" data-act="'+cmd+'"'+(active?' aria-pressed="true"':'')+(off?' disabled':'')+'>'+esc(label)+'</button>'
  const fact=(k,x)=>'<div class="fact"><span>'+esc(k)+'</span><b>'+esc(x)+'</b></div>'
  const link=(hash,label)=>'<a href="#'+esc(hash)+'">'+esc(label)+' ↘</a>'
  const list=arr=>arr?.length?arr.join(' · '):'—'
  const faceLabel=c=>c.face+'  /  '+t('inward ','进刀 ')+c.direction
  function questions(){
    const out=[],q=(question,answer,info)=>out.push({question,answer,...info})
    const p=data[0]
    q(t('What stock and net size do you need for ','拿哪种料，净板尺寸是多少？ ')+p.part+t('?',''),
      p.material+' · '+p.label+' · '+dims(p.core_mm)+' mm. '+t('Check grade and batch before issuing.','发料前核对等级和批次。'),{pid:p.part})
    const c=pins[0]||detail.find(x=>x.kind!=='SLOT')||detail[0]
    if(c){
      const other=pins.find(o=>o.part!==c.part&&o.direction!==c.direction)
      q(c.part+' · '+c.mark+'  '+t('Which face and datum?','哪个面加工，从哪里量？'),
        [faceLabel(c),datum(c),pos(c),drill(c)].join(' · '),{op:opFor(c),check:'datum',feature:c})
      if(other)q(other.part+'  '+t('What changes on the opposite face?','换到对侧板，方向怎样变化？'),
        c.part+' '+faceLabel(c)+' → '+other.part+' '+faceLabel(other)+' · '+pos(other),{op:opFor(other),check:'face',feature:other})
      const b=ops.filter(o=>o.edge&&o.parts[0]===c.part&&c.kind!=='SLOT')
      if(b.length)q(t('Which comes first here, boring or banding?','这块板是先制孔还是先封边？'),
        datum(c)+' · '+b.map(o=>'#'+o.step+' '+edgeName(o.edge)).join(' / ')+' · '+t('Bore','制孔')+' #'+c.step+
        (c.datum==='FINISHED'?t('. Do not subtract the strip again.','。已按成品边定位，不能再扣一次封边厚度。'):''),{op:opFor(c)})
    }
    if(m.setup.supports?.length){
      const row=m.setup.supports[0]
      q(row.shelf+' · '+t('How much gap on each side? Can you remove the fixture?','每侧间隙多少？可以拆工装吗？'),
        m.setup.supports.filter(a=>a.shelf===row.shelf).map(a=>a.receiver+' '+num(a.gap_mm)+' mm').join(' / ')+
        ' · '+m.setup.fixture+t(' must remain in place. Restraint is unverified.',' 仍须保持约束，工装未验证，不能自行撤除。'),{pid:row.shelf})
    }
    const usable=fit.filter(k=>!k.holds.length)
    const s=usable.find(k=>k.prefit.length)||usable.at(-1)
    if(s)q(s.part+' · '+t('How does it enter? What must be checked first?','从哪里装入？先核对什么？'),
      sides()[s.entry]+' · '+t('Prior parts ','前序件 ')+list(s.requires)+' · '+t('Fittings ','五金 ')+list(s.fittings)+' · '+t('Stop on interference or rocking.','干涉、翘动时暂停。'),{step:s,check:s.entry==='BASE'?null:'assembly'})
    q(t('Can you release this work? Who must check it?','当前能否放行？缺什么、由谁核对？'),
      t('Hold. Missing limits: ','暂停。缺检验限值 ')+m.missing+t(' · failed checks: ',' 项 · 未通过项 ')+list(m.failed)+
      t('. Quality checks limits and actual readings. Process engineering checks the setup.','. 质检核对标准和实测，工艺员核对基准和工装。'),{pid:p.part})
    return out
  }
  function options(q){
    if(!q.check)return []
    if(q.check==='datum')return [['SUBSTRATE',t('Substrate edge','从净板边量')],['FINISHED',t('Finished edge','从成品边量')]]
    const a=(q.feature?.direction||q.step.entry)[1]
    return ['-'+a,'+'+a].map(d=>[d,q.check==='face'?t('Cut toward ','进刀 ')+d:sides()[d]])
  }
  function panel(){
    const p=part(focus()),o=current(),c=cut(),s=assembly(),i=index+1
    const heading=(a,b)=>'<div class="over">'+esc(a)+'</div><h3>'+esc(b)+'</h3>'
    const tip=a=>'<p class="lead">'+esc(a)+'</p>'
    const choices=(rows,format)=>'<select id="choices" aria-label="'+t('Choose step','选择步骤')+'">'+rows.map((r,k)=>'<option value="'+k+'"'+(k===index?' selected':'')+'>'+esc(format(r,k))+'</option>').join('')+'</select>'
    const parts='<div class="bar picks">'+data.map((r,k)=>btn('part'+k,r.part,r.part===p.part)).join('')+'</div>'
    const next=(ref='')=>'<div class="bar bottom">'+btn('prev',t('Back','上一步'),false,!index)+ref+btn('next',t('Next','下一步'),false,index+1>=total())+'</div>'
    if(mode===4)return detailCard(c)
    if(mode===6)return calcCard(checks[index],choices,heading)
    if(mode===5)return issueCard(issues[index])+trial.contrast(index)
    if(mode===0){
      const b=ops.filter(r=>r.edge&&r.parts[0]===p.part)
      const local=cuts.filter(x=>x.part===p.part)
      const first=local.find(x=>x.kind==='SUPPORT_BORE')||local.find(x=>x.kind==='SLOT')||local.find(x=>!x.review_only)
      return heading(t('01   /   STOCK & PARTS','01   /   核图领料'),p.part+'  ·  '+p.material)+parts+
        tip(p.label+' · '+t('Confirm actual stock and grain.','核对料签、实际板厚和纹向。'))+
        '<div>'+fact(t('Local axes','局部轴向'),'U V N → '+p.axes.toUpperCase().split('').join(' '))+
        fact(t('Grain','纹向'),p.grain)+fact(t('Rough','毛坯'),dims(p.rough_mm))+fact(t('Substrate','净板'),dims(p.core_mm))+
        fact(t('Bands','封边顺序'),list(b.map(r=>edgeName(r.edge)+' '+num(r.band_mm))))+fact(t('Finished','成品'),dims(p.finished_mm))+'</div>'+
        '<div class="bar bottom">'+link('s1',t('Stock list','领料表'))+(first?btn('op'+first.step,t('Entry face','查看加工面'))+btn((first.connector?'joint':'section')+first.step,first.connector?t('Fitting section','连接剖面'):t('Section','局部剖视')):btn('op'+ops.find(x=>x.parts.includes(p.part)).step,t('Operations','查看工序')))+'</div>'
    }
    if(mode===1){
      const tests=probes.filter(x=>x.step===o.step),missing=tests.filter(x=>!x.source)
      const pinParts=[...new Set(pins.map(k=>k.part))]
      const nav=pinParts.length?'<div class="bar picks">'+pinParts.map(pid=>btn('op'+pins.find(x=>x.part===pid).step,pid+t(' pins',' 托销孔'),c?.kind==='SUPPORT_BORE'&&pid===c.part)).join('')+'</div>':''
      let content=heading(t('02   /   OPERATION ','02   /   工序 ')+i+' / '+ops.length,list(o.parts)+' · '+nameOf(o))+
        choices(ops,r=>'#'+r.step+'  '+list(r.parts)+'  '+nameOf(r)+(r.edge?' '+edgeName(r.edge):''))+nav
      if(c){
        content+=tip(c.review_only?t('Envelope only. Do not drill.','仅示意包络，不能据此制孔。'):datum(c)+' · '+pos(c))+
          '<div>'+fact(t('Sheet / mark','图号 / 标记'),c.sheet+' / '+c.mark)+fact(t('Face','面别'),faceLabel(c))+fact(t('Feature','加工特征'),drill(c))+
          (c.datum==='FINISHED'?fact(t('Core check','净板复核'),c.sheet_point.map(num).join(' / ')):'')+'</div>'+
          '<small>'+(c.kind==='SUPPORT_BORE'?t('Only support bores are labeled. ','仅标注托销孔。'):'')+
          t('Hollow marks are later operations.','空心标记为后续工序。')+'</small>'
        if(!c.review_only){
          content+='<div class="bar">'+btn('section'+c.step,t('Section A–A','剖视 A–A'))+
            (c.connector?btn('joint'+c.step,t('Fitting','查看五金')):'')+'</div>'+chainCard(c)
        }
        const same=cuts.filter(x=>x.sheet===c.sheet&&x.kind===c.kind)
        if(same.length>1)content+='<div class="bar picks">'+same.map(x=>btn('op'+x.step,x.mark,x===c)).join('')+'</div>'
      }else if(o.edge){
        content+=tip(edgeName(o.edge)+' · '+t('Apply strip along highlighted edge. Verify the capped corner.','按高亮边核对封边方向和包角。'))+fact(t('Thickness','厚度'),num(o.band_mm))+fact(t('Net length','净长'),num(o.length_mm))
      }else if(o.fitting){
        content+=tip(o.sku+' · '+o.fitting)+fact(t('Parts','关联零件'),list(o.parts))
        content+=detail.filter(f=>f.connector===o.fitting).map(f=>btn('joint'+f.step,f.part+' · '+t('Section','连接剖面'))).join(' ')
      }else if(o.task==='PANEL_CUT'){
        content+=tip(p.label)+fact(t('Rough','毛坯'),dims(p.rough_mm))+fact(t('Size to','净板定尺'),dims(p.core_mm))
      }else if(o.task==='ASSEMBLE'){
        content+=tip(t('Verify all preceding checks and use the step view.','先核实前序检查和工装约束，再看分步试装。'))+btn('mode2',t('Assembly steps','装配步骤'),false,!fit.length)
      }else content+=tip(t('Verify actual specimens and release evidence separately.','须另行核对实物检验和放行记录。'))
      content+=fact(t('After','前序工号'),list(o.after.map(x=>'#'+x)))
      if(lesson?.topic==='inspect')for(const r of tests){
        content+=fact(r.metric,r.limits?r.limits.join(' … '):r.source||t('Missing limit · hold','缺限值 · 暂停'))
      }
      if(tests.length)content+=fact(t('Inspection','核查项'),tests.length+t(' items · missing limits ',' 项 · 缺限值 ')+missing.length)
      return content+next(link(tests.length?'q'+i:'op'+i,tests.length?t('Inspect','首检表'):t('Sequence','工序表')))
    }
    if(mode===2&&s)return trial.card({heading,choices})
    const q=entry()
    return heading(t('04   /   SAY IT BACK ','04   /   现场复述 ')+i+' / '+qa.length,q.question)+
      tip(t('Say the answer first. Then compare it with this revision.','请先口头说出做法和暂停条件，再对照本版依据。'))+
      '<div class="bar">'+options(q).map(([key,label])=>btn('choose'+key,label)).join('')+'</div>'+
      '<details class="answer"><summary>'+t('Check the answer','展开核对答案')+'</summary><p>'+esc(q.answer)+'</p></details>'+
      '<div class="bar">'+btn('explain',t('Show me again','还没看懂，换个视角讲'))+'</div>'+
      '<small>'+t('Practice only. No score or sign-off is recorded.','仅供班组练习，不计分、不代签、不记录完工。')+'</small>'+
      next(link(q.op?'op'+q.op.step:q.step?'fit'+q.step.step:i===qa.length?'s5':'s1',t('Source','查看依据')))
  }
  const trial=workshopTrial({m,t,esc,num,dims,part,btn,link,list,fact,get,sides,detail,datum,pos,faceLabel,
    redraw,draw,setCamera,go,issues,conflictLabel})
  function stop(){trial.stop()}
  function redraw(){
    stop()
    qa=questions()
    const views=[t('Identify','识件'),t('Machine','加工'),t('Rehearse','装配演练'),t('Explain','复述'),t('Section','剖视'),t('Rejected paths','受阻方向')+' '+issues.length,t('Review','计算审阅')]
    const sectional=mode===2&&(trial.teaching()||trial.local>=0)
    const reviewBar=mode===6?'<div class="bar check-tabs">'+Object.entries(reviewLabels()).filter(([k])=>supported(checks[index],k))
      .map(([k,name])=>btn('review-'+k,name,reviewView===k)).join('')+
      (reviewView==='curve'?'<label>'+t('Scale','放大')+' <input id="amplify" type="range" min="0" max="100" value="'+Math.round(magnify*100)+'"></label>':'')+
      (reviewView==='path'?btn('flow',flowing?t('Pause','暂停流动'):t('Play','播放传力')):'')+'</div>':''
    const tools=sectional||reviewFlat()?'':mode===4?btn('center',t('Center section','中心剖面')):mode===5?btn('mode0',t('Parts','返回识件')):btn('reset',t('Reset','复位'))+btn('minus','−')+btn('plus','＋')+(mode===0?btn('apart',t('Separate','分解'),apart):'')
    root.innerHTML='<div class="identity">'+(m.modified?'<span>'+t('Recheck changes ','改版复核 ')+m.modified+'</span>':'')+
      esc(m.brief)+'</div><div class="bar tabs"><strong>'+t('Workshop 3D','三维工艺交底')+'　<small style="display:inline">V'+m.revision+' · mm</small></strong>'+
      [0,1,4,2,5,6,3].map(k=>btn('mode'+k,views[k],k===mode,(k===2&&!fit.length)||(k===4&&!detail.length)||(k===5&&!issues.length))).join('')+'</div>'+
      '<div class="zone"><div class="view">'+reviewBar+'<div class="bar"><div class="bar">'+tools+'</div><small>'+
      (mode===6?t('Evidence only · force arrows are symbolic','审阅示意 · 箭头表示载荷方向，不按力值缩放'):sectional?t('Joint · local section','连接 · 局部剖视'):mode===4?t('Selected feature · nominal section','当前特征 · 名义截面'):mode===5?t('Blocked directions','受阻方向'):mode===0?t('Drag to orbit · tap to select','拖动旋转 · 点选零件或孔位'):t('Drag to orbit · reset to align','拖动旋转 · 复位对正'))+'</small></div>'+
      '<svg id="drawing" viewBox="0 0 720 494" role="img" tabindex="0" aria-label="'+esc(focus())+' · '+(mode===4||mode===5?views[mode]:t('3D model. Arrow keys rotate.','三维模型，方向键旋转。'))+'"></svg>'+
      '<small>'+t('Nominal geometry only · no threads, complete hinge shapes or toolpaths','仅供核对名义几何 · 不含螺纹牙型、完整铰链外形及机床刀路')+
      (apart?t(' · separated for identification only',' · 分解仅供识件'):mode===2?t(' · stop on interference',' · 有干涉时暂停'):'')+'</small></div>'+
      '<div class="detail" aria-live="polite">'+(lesson?'<p class="lead">'+esc(why(lesson))+'</p>':'')+panel()+
      (returnQuestion>=0?btn('retry',t('Try again','返回复述')):'')+'</div></div>'+
      (evidenceChanged?'<div class="alert">'+t('Review changed. Open the latest guide.','审阅记录已更新，请打开最新工位页。')+'</div>':'')+
      (live?'<div class="bar sync">'+btn('follow',follow?t('Pause following','暂停跟随'):t('Follow agent','跟随 Agent'),follow)+
      '<small>'+t('Local agent view · no answers stored','仅跟随本机同版本视角 · 不保存回答')+'</small></div>':'')+
      '<div class="alert"><b>'+t('HOLD · no release','暂停 · 未放行')+'</b>　'+t('Missing limits ','缺检验限值 ')+m.missing+
      t(' · failed checks ',' 项 · 未通过 ')+m.failed.length+
      (m.route!=='ROUTE_FOUND'?t(' · no complete assembly path',' · 装配路线不完整')+(issues.length?btn('issue0',t('Locate blocker','定位受阻处')):''):'')+'　'+link('s5',t('Review holds','查看暂停原因'))+'</div>'
    draw()
    if(mode===2)trial.controls()
  }
  function go(view,n,keep=false,topic=''){
    if(!keep){lesson=null;returnQuestion=-1;feedback=null}
    if((view===2&&!fit.length)||(view===4&&!detail.length)||(view===5&&!issues.length))return
    slice=0;showPin=keep?lesson?.topic!=='section':true
    mode=view;index=clamp(n,0,total()-1);apart=false
    reviewView=mode===6&&supported(checks[index],topic)?topic:'calculation'
    if(mode===2)trial.reset(fit[index],topic)
    setCamera();redraw()
  }
  function action(cmd){
    if(mode===6&&cmd.startsWith('review-')){
      const k=cmd.slice(7)
      if(supported(checks[index],k)){reviewView=k;redraw()}
      return
    }
    if(mode===6&&cmd==='flow'){flowing=!flowing;return redraw()}
    if(mode===2&&trial.action(cmd))return
    if(mode===5&&cmd==='restore')return trial.restore()
    if(cmd==='pin'){showPin=!showPin;return redraw()}
    if(cmd==='center'){slice=0;return redraw()}
    if(cmd==='follow'){follow=!follow;return redraw()}
    if(cmd.startsWith('choose')&&mode===3){
      const q=entry(),key=cmd.slice(6)
      if(!options(q).some(([id])=>id===key))return
      const correct=q.check==='datum'?q.feature.datum:q.check==='face'?q.feature.direction:q.step.entry
      feedback=key===correct
      returnQuestion=index
      return applyLesson({topic:q.step&&q.step.phases.includes('align')?'align':q.check,step:q.op?.step||q.step.step})
    }
    if(cmd==='retry')return go(3,returnQuestion)
    if(cmd==='explain'){
      const q=entry()
      returnQuestion=index
      if(q.op)return applyLesson({topic:q.check||'datum',step:q.op.step})
      if(q.step)return applyLesson({topic:q.step.phases.includes('align')?'align':'assembly',step:q.step.step})
      if(index===qa.length-1&&probes.length)return applyLesson({topic:'inspect',step:probes[0].step})
      if(index&&pins.length)return applyLesson({topic:'joint',step:pins[0].step})
      return go(0,0,true)
    }
    if(cmd.startsWith('issue'))return go(5,+cmd.slice(5))
    if(cmd.startsWith('section')||cmd.startsWith('joint')){
      feedback=null
      return applyLesson({topic:cmd.startsWith('section')?'section':'joint',step:Number(cmd.match(/[0-9]+/)[0])})
    }
    if(cmd.startsWith('part'))return go(0,+cmd.slice(4))
    if(cmd.startsWith('op'))return go(1,+cmd.slice(2)-1)
    if(cmd.startsWith('mode')){
      const k=+cmd.slice(-1),id=focus()
      const first=ops.findIndex(o=>o.parts.includes(id))
      if(k===6){
        const related=c=>c.parts.includes(id)
        const row=checks.find(c=>related(c)&&c.status==='FAIL')||checks.find(c=>c.load&&related(c))||
          checks.find(c=>c.status==='FAIL')||checks.find(c=>c.load)||checks.find(related)||checks[0]
        return go(6,checks.indexOf(row))
      }
      if(k===4)return go(4,Math.max(0,detail.findIndex(x=>x===cut()||(!cut()&&x.part===id))))
      return go(k,k===1?Math.max(0,first):k===0?data.indexOf(part(id)):0)
    }
    if(cmd==='prev'||cmd==='next')return go(mode,index+(cmd==='prev'?-1:1))
    if(cmd==='apart'){apart=!apart;return redraw()}
    if(cmd==='reset'){setCamera();apart=false;return redraw()}
    if(cmd==='plus'||cmd==='minus'){zoom=clamp(zoom*(cmd==='plus'?1.2:1/1.2),.5,4);return draw()}
  }
  root.addEventListener('click',ev=>{
    const button=ev.target.closest('[data-act]')
    if(button)action(button.dataset.act)
  })
  root.addEventListener('change',ev=>{if(ev.target.id==='choices')go(mode,+ev.target.value)})
  root.addEventListener('input',ev=>{if(ev.target.id==='amplify'){magnify=clamp(+ev.target.value/100,0,1);draw()}else if(ev.target.id==='slice'){slice=ev.target.value/100;draw()}else if(ev.target.id==='slide'&&mode===2)trial.seek(ev.target.value/100)})
  const rotate=(x,y)=>{
    if(mode===4||mode===5||reviewFlat()||mode===2&&(trial.teaching()||trial.local>=0))return
    angle-=x;pitch=clamp(pitch+y,-1.57078,1.57078)
    draw()
  }
  root.addEventListener('keydown',ev=>{
    if(ev.target.id!=='drawing')return
    const delta={ArrowLeft:[.12,0],ArrowRight:[-.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]}[ev.key]
    if(delta){ev.preventDefault();rotate(...delta)}
  })
  root.addEventListener('pointerdown',ev=>{
    if(!ev.target.closest('#drawing')||!ev.isPrimary||ev.button!==0)return
    const hit=ev.target.closest('[data-part],[data-bore],[data-joint]')
    drag={x:ev.clientX,y:ev.clientY,d:hit?.dataset,moved:false,id:ev.pointerId}
    get('drawing').setPointerCapture(ev.pointerId)
  })
  root.addEventListener('pointermove',ev=>{
    if(!drag||drag.id!==ev.pointerId)return
    const dx=ev.clientX-drag.x,dy=ev.clientY-drag.y
    if(!drag.moved&&Math.abs(dx)+Math.abs(dy)<4)return
    drag.moved=true;drag.x=ev.clientX;drag.y=ev.clientY;rotate(dx*.009,dy*.009)
  })
  root.addEventListener('pointercancel',()=>{drag=null})
  root.addEventListener('pointerup',ev=>{
    if(!drag||drag.id!==ev.pointerId)return
    const {d,moved}=drag;drag=null
    if(moved||!d)return
    if(d.joint!=null&&mode===2)return trial.action('local'+d.joint)
    if(d.bore&&mode<2)return go(1,+d.bore-1)
    if(d.part&&mode===0)go(0,data.indexOf(part(d.part)))
  })
  document.addEventListener('click',ev=>{
    const a=ev.target.closest('a.scene-link')
    if(a){
      if(a.dataset.calc)go(6,+a.dataset.calc-1)
      else if(a.dataset.fit)go(2,+a.dataset.fit-1)
      else go(1,+a.dataset.op-1)
    }
  })
  zh.addEventListener('change',redraw)
  const live=typeof location!=="undefined"&&location.protocol==="http:"&&location.hostname==="127.0.0.1"&&
    location.pathname.endsWith("/"+m.pin+"/review/production.html")
  go(0,0)
  if(m.lesson)applyLesson(m.lesson)
  if(live){
    const listen=async()=>{
      try{
        if(follow&&!document.hidden&&!drag&&!trial.playing){
          const r=await fetch("focus",{cache:"no-store",redirect:"error",credentials:"omit"})
          if(r.status===200){
            const cue=await r.json()
            if(follow&&cue.pin===m.pin&&cue.id!==lastCue){
              lastCue=cue.id
              evidenceChanged=cue.context!==calc.context
              if(evidenceChanged)redraw()
              else {returnQuestion=-1;feedback=null;applyLesson(cue)}
              root.scrollIntoView({block:"start"})
            }
          }
        }
      }catch{ /* Keep the offline guide operable when the workspace closes. */ }
      setTimeout(listen,1800)
    }
    listen()
  }
  root.hidden=false
  document.body.classList.add('interactive')
}

async function loadStation(){
  const data=document.getElementById('station-data').textContent.trim()
  const source=document.getElementById('three-source').textContent.trim()
  const buffer=Uint8Array.from(atob(source),c=>c.charCodeAt(0))
  const unpacked=new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))
  const url=URL.createObjectURL(new Blob([await new Response(unpacked).arrayBuffer()],{type:'text/javascript'}))
  try{
    const T=await import(url)
    station(T,JSON.parse(data),document.getElementById('station'))
  }finally{URL.revokeObjectURL(url)}
}
loadStation().catch(()=>{
  const note=document.getElementById('scene-note')
  note.textContent='3D unavailable · See the drawings below. 三维视图不可用，请按下方二维图纸核对。'
  note.hidden=false
})
