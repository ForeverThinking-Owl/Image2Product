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
  let mode=0,index=0,zoom=1,apart=false,angle=.56,pitch=.36,progress=1,frame=0,drag=null,qa=[]
  const entry=()=>mode===3?qa[index]:null
  const current=()=>mode===1?ops[index]:entry()?.op
  const assembly=()=>mode===2?fit[index]:entry()?.step
  const cut=()=>cuts.find(c=>c.step===current()?.step)
  const focus=()=>item(assembly()?.part||entry()?.pid||cut()?.part||current()?.parts[0]||data[index]?.part)
  const total=()=>[data.length,ops.length,fit.length,qa.length][mode]
  function setCamera(){
    angle=.56;pitch=.36;zoom=1
    const c=cut()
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
    const offset=step?v(step.offset):new V()
    const bounds=new T.Box3()
    for(const p of data){
      const mesh=group.get(p.part),active=id===p.part
      mesh.visible=isolated?active:step?fit.slice(0,fit.indexOf(step)+1).some(k=>k.part===p.part):true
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
      if(step&&active)shift.copy(offset).multiplyScalar(1-progress)
      const center=low.addScaledVector(size,.5).add(shift)
      mesh.scale.copy(size);mesh.position.copy(center)
      mesh.userData={active,shift}
      if(mesh.visible){
        bounds.expandByObject(mesh)
        if(step&&active){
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
    const {dir,id,job,step,offset,isolated}=setup(),sel=cut()
    let svg='',labels='',marks=''
    const anchor=new V()
    const colors=[['#98bfbf','#b4d6d1','#d2e8e0'],['#ce8450','#edb379','#ffdb9d']]
    const sorted=ordered(dir),fitIndex=fit.indexOf(step)
    for(const mesh of sorted){
      const p=part(mesh.name),model=mesh.matrixWorld,hot=mesh.userData.active
      const corners=Array.from({length:8},(_,i)=>new V(i&1 ? .5:-.5,i&2 ? .5:-.5,i&4 ? .5:-.5).applyMatrix4(model))
      svg+='<g data-part="'+esc(mesh.name)+'">'
      for(let i=0;i<3;i++){
        const k=axes[i],a=1<<((i+1)%3),b=1<<((i+2)%3),start=dir[k]>0?1<<i:0
        if(Math.abs(dir[k])<1e-6)continue
        const pts=[start,start|a,start|a|b,start|b].map(j=>project(corners[j]))
        const color=colors[hot?1:0][i]
        svg+='<polygon points="'+pts.join(' ')+'" fill="'+color+'"'+style(hot?'#8f542e':'#315761',1.35)+'/>'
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
        const r=clamp((c.diameter_mm||3)*camera.zoom/2,2.3,32)
        svg+='<g data-bore="'+c.step+'">'+(pending?circle(xy,r+1.5,'#385f65')+circle(xy,r,'#fff'):
          circle(xy,r+1.1,'#fff')+circle(xy,r,'#254652'))+'</g>'
        if(active||isolated&&sel&&sel.sheet===c.sheet&&sel.kind===c.kind){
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
    if(step&&offset.length()&&progress<.99){
      const end=group.get(id).position.clone().sub(group.get(id).userData.shift)
      const a=project(group.get(id).position),b=project(end)
      if(Math.hypot(a[0]-b[0],a[1]-b[1])>15)marks+=line(a,b,'#ad4417',3,'6 4')+circle(b,5,'#ad4417')
    }
    if(!apart&&!isolated){
      for(const h of m.supports){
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
    const c=pins[0]||cuts[0]
    if(c){
      const other=pins.find(o=>o.part!==c.part&&o.direction!==c.direction)
      q(c.part+' · '+c.mark+'  '+t('Which face and datum?','哪个面加工，从哪里量？'),
        [faceLabel(c),datum(c),pos(c),drill(c)].join(' · '),{op:opFor(c)})
      if(other)q(other.part+'  '+t('What changes on the opposite face?','换到对侧板，方向怎样变化？'),
        c.part+' '+faceLabel(c)+' → '+other.part+' '+faceLabel(other)+' · '+pos(other),{op:opFor(other)})
      const b=ops.filter(o=>o.edge&&o.parts[0]===c.part)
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
    const s=fit.find(k=>k.fittings.some(id=>m.supports.some(h=>h.id===id)))||fit.at(-1)
    if(s)q(s.part+' · '+t('How does it enter? What must be checked first?','从哪里装入？先核对什么？'),
      sides()[s.entry]+' · '+t('Prior parts ','前序件 ')+list(s.requires)+' · '+t('Fittings ','五金 ')+list(s.fittings)+' · '+t('Stop on interference or rocking.','干涉、翘动时暂停。'),{step:s})
    q(t('Can you release this work? Who must check it?','当前能否放行？缺什么、由谁核对？'),
      t('Hold. Missing limits: ','暂停。缺检验限值 ')+m.missing+t(' · failed checks: ',' 项 · 未通过项 ')+list(m.failed)+
      t('. Quality checks limits and actual readings. Process engineering checks the setup.','. 质检核对标准和实测，工艺员核对基准和工装。'),{pid:p.part})
    return out
  }
  function panel(){
    const p=part(focus()),o=current(),c=cut(),s=assembly(),i=index+1
    const heading=(a,b)=>'<div class="over">'+esc(a)+'</div><h3>'+esc(b)+'</h3>'
    const tip=a=>'<p class="lead">'+esc(a)+'</p>'
    const choices=(rows,format)=>'<select id="choices" aria-label="'+t('Choose step','选择步骤')+'">'+rows.map((r,k)=>'<option value="'+k+'"'+(k===index?' selected':'')+'>'+esc(format(r,k))+'</option>').join('')+'</select>'
    const parts='<div class="bar picks">'+data.map((r,k)=>btn('part'+k,r.part,r.part===p.part)).join('')+'</div>'
    const next=(ref='')=>'<div class="bar bottom">'+btn('prev',t('Back','上一步'),false,!index)+ref+btn('next',t('Next','下一步'),false,index+1>=total())+'</div>'
    if(mode===0){
      const b=ops.filter(r=>r.edge&&r.parts[0]===p.part)
      const local=cuts.filter(x=>x.part===p.part)
      const first=local.find(x=>x.kind==='SUPPORT_BORE')||local[0]
      return heading(t('01   /   STOCK & PARTS','01   /   核图领料'),p.part+'  ·  '+p.material)+parts+
        tip(p.label+' · '+t('Confirm actual stock and grain.','核对料签、实际板厚和纹向。'))+
        '<div>'+fact(t('Local axes','局部轴向'),'U V N → '+p.axes.toUpperCase().split('').join(' '))+
        fact(t('Grain','纹向'),p.grain)+fact(t('Rough','毛坯'),dims(p.rough_mm))+fact(t('Substrate','净板'),dims(p.core_mm))+
        fact(t('Bands','封边顺序'),list(b.map(r=>edgeName(r.edge)+' '+num(r.band_mm))))+fact(t('Finished','成品'),dims(p.finished_mm))+'</div>'+
        '<div class="bar bottom">'+link('s1',t('Stock list','领料表'))+(first?btn('op'+first.step,t('Locate bores','查看加工面')):btn('op'+ops.find(x=>x.parts.includes(p.part)).step,t('Operations','查看工序')))+'</div>'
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
          '<small>'+(c.kind==='SUPPORT_BORE'?t('Support bores only. ','仅显示托销孔。'):'')+
          t('Hollow marks are later operations.','空心标记为后续工序。')+'</small>'
        const same=cuts.filter(x=>x.sheet===c.sheet&&x.kind===c.kind)
        if(same.length>1)content+='<div class="bar picks">'+same.map(x=>btn('op'+x.step,x.mark,x===c)).join('')+'</div>'
      }else if(o.edge){
        content+=tip(edgeName(o.edge)+' · '+t('Apply strip along highlighted edge. Verify the capped corner.','按高亮边核对封边方向和包角。'))+fact(t('Thickness','厚度'),num(o.band_mm))+fact(t('Net length','净长'),num(o.length_mm))
      }else if(o.fitting){
        content+=tip(o.sku+' · '+o.fitting)+fact(t('Parts','关联零件'),list(o.parts))
      }else if(o.task==='PANEL_CUT'){
        content+=tip(p.label)+fact(t('Rough','毛坯'),dims(p.rough_mm))+fact(t('Size to','净板定尺'),dims(p.core_mm))
      }else if(o.task==='ASSEMBLE'){
        content+=tip(t('Verify all preceding checks and use the step view.','先核实前序检查和工装约束，再看分步试装。'))+btn('mode2',t('Assembly steps','装配步骤'),false,!fit.length)
      }else content+=tip(t('Verify actual specimens and release evidence separately.','须另行核对实物检验和放行记录。'))
      content+=fact(t('After','前序工号'),list(o.after.map(x=>'#'+x)))
      if(tests.length)content+=fact(t('Inspection','核查项'),tests.length+t(' items · missing limits ',' 项 · 缺限值 ')+missing.length)
      return content+next(link(tests.length?'q'+i:'op'+i,tests.length?t('Inspect','首检表'):t('Sequence','工序表')))
    }
    if(mode===2&&s){
      const supporting=s.fittings.filter(key=>m.supports.some(h=>h.id===key))
      return heading(t('03   /   TRIAL FIT ','03   /   试装 ')+i+' / '+fit.length,s.part+' · '+sides()[s.entry])+
        choices(fit,r=>r.step+'  '+r.part+' · '+sides()[r.entry])+
        tip((supporting.length?t('Seat support pins first. ','先核对指定内面的托销和承托点。'):'')+
        (m.setup.fixture?t('Keep restraint in place. Fixture envelope unverified.','保持工装约束，未验证工装占位，不得撤除。'):t('Check access and temporary restraint. Stop on obstruction.','复查进入空间与临时固定，受阻时暂停。')))+
        '<div>'+fact(t('Prior parts','先装件'),list(s.requires))+fact(t('Fittings','核对五金'),list(s.fittings))+
        (m.setup.fixture?fact(t('Fixture','工装'),m.setup.fixture):'')+
        (m.setup.supports?.some(a=>a.shelf===s.part)?fact(t('Clearance','安装间隙'),
          list(m.setup.supports.filter(a=>a.shelf===s.part).map(a=>a.receiver+' '+num(a.gap_mm)+' mm'))):'')+
        fact(t('Route','路线筛查'),m.route==='ROUTE_FOUND'?t('Nominal only','仅名义路径'):m.route)+'</div>'+
        (s.offset.some(Boolean)?'<div class="bar">'+btn('play',t('Replay entry','演示装入'))+'<small>'+t('Drag to inspect travel','拖动查看位置')+'</small></div><input id="slide" aria-label="'+t('Travel','装入位置')+'" type="range" min="0" max="100" value="'+Math.round(progress*100)+'">':'')+
        next(link('fit'+s.step,t('Step card','装配卡')))
    }
    const q=entry()
    return heading(t('04   /   SAY IT BACK ','04   /   现场复述 ')+i+' / '+qa.length,q.question)+
      tip(t('Say the answer first. Then compare it with this revision.','请先口头说出做法和暂停条件，再对照本版依据。'))+
      '<details class="answer"><summary>'+t('Check the answer','展开核对答案')+'</summary><p>'+esc(q.answer)+'</p></details>'+
      '<small>'+t('Practice only. No score or sign-off is recorded.','仅供班组练习，不计分、不代签、不记录完工。')+'</small>'+
      next(link(q.op?'op'+q.op.step:q.step?'fit'+q.step.step:i===qa.length?'s5':'s1',t('Source','查看依据')))
  }
  function stop(){cancelAnimationFrame(frame);frame=0}
  function redraw(){
    stop()
    qa=questions()
    const views=[t('Identify','识件'),t('Machine','加工'),t('Trial fit','试装'),t('Explain','复述')]
    const tools=btn('reset',t('Reset','复位'))+btn('minus','−')+btn('plus','＋')+(mode===0?btn('apart',t('Separate','分解'),apart):'')
    root.innerHTML='<div class="identity">'+(m.modified?'<span>'+t('Recheck changes ','改版复核 ')+m.modified+'</span>':'')+
      esc(m.brief)+'</div><div class="bar tabs"><strong>'+t('Workshop 3D','三维工艺交底')+'　<small style="display:inline">V'+m.revision+' · mm</small></strong>'+
      views.map((name,k)=>btn('mode'+k,name,k===mode,k===2&&!fit.length)).join('')+'</div>'+
      '<div class="zone"><div class="view"><div class="bar"><div class="bar">'+tools+'</div><small>'+
      (mode===0?t('Drag to orbit · tap to select','拖动旋转 · 点选零件或孔位'):t('Drag to orbit · reset to align','拖动旋转 · 复位对正'))+'</small></div>'+
      '<svg id="drawing" viewBox="0 0 720 494" role="img" tabindex="0" aria-label="'+esc(focus())+' · '+t('3D model. Arrow keys rotate.','三维模型，方向键旋转。')+'"></svg>'+
      '<small>'+t('Orange = selected · nominal envelopes and markers · no toolpaths','橙色为当前件 · 外形、孔位和销轴为示意，不是机床刀路')+
      (apart?t(' · separated for identification only',' · 分解仅供识件'):mode===2?t(' · stop on interference',' · 有干涉时暂停'):'')+'</small></div>'+
      '<div class="detail" aria-live="polite">'+panel()+'</div></div>'+
      '<div class="alert"><b>'+t('HOLD · no release','暂停 · 未放行')+'</b>　'+t('Missing limits ','缺检验限值 ')+m.missing+
      t(' · failed checks ',' 项 · 未通过 ')+m.failed.length+'　'+link('s5',t('Review holds','查看暂停原因'))+'</div>'
    draw()
  }
  function go(view,n){
    if(view===2&&!fit.length)return
    mode=view;index=clamp(n,0,total()-1);progress=1;apart=false
    setCamera();redraw()
  }
  function action(cmd){
    if(cmd.startsWith('part'))return go(0,+cmd.slice(4))
    if(cmd.startsWith('op'))return go(1,+cmd.slice(2)-1)
    if(cmd.startsWith('mode')){
      const k=+cmd.slice(-1),id=focus()
      const first=ops.findIndex(o=>o.parts.includes(id))
      return go(k,k===1?Math.max(0,first):k===0?data.indexOf(part(id)):0)
    }
    if(cmd==='prev'||cmd==='next')return go(mode,index+(cmd==='prev'?-1:1))
    if(cmd==='apart'){apart=!apart;return redraw()}
    if(cmd==='reset'){setCamera();apart=false;return redraw()}
    if(cmd==='plus'||cmd==='minus'){zoom=clamp(zoom*(cmd==='plus'?1.2:1/1.2),.5,4);return draw()}
    if(cmd==='play'){
      stop()
      const start=performance.now(),slow=matchMedia('(prefers-reduced-motion: reduce)').matches
      const tick=now=>{
        const r=clamp((now-start)/1800,0,1)
        progress=r*r*(3-2*r)
        get('slide').value=Math.round(progress*100);draw()
        if(r<1&&!slow)frame=requestAnimationFrame(tick)
      }
      tick(start)
    }
  }
  root.addEventListener('click',ev=>{
    const button=ev.target.closest('[data-act]')
    if(button)action(button.dataset.act)
  })
  root.addEventListener('change',ev=>{if(ev.target.id==='choices')go(mode,+ev.target.value)})
  root.addEventListener('input',ev=>{if(ev.target.id==='slide'){stop();progress=ev.target.value/100;draw()}})
  const rotate=(x,y)=>{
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
    const hit=ev.target.closest('[data-part],[data-bore]')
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
    if(d.bore&&mode<2)return go(1,+d.bore-1)
    if(d.part&&mode===0)go(0,data.indexOf(part(d.part)))
  })
  document.addEventListener('click',ev=>{
    const a=ev.target.closest('a.scene-link')
    if(a){
      if(a.dataset.fit)go(2,+a.dataset.fit-1)
      else go(1,+a.dataset.op-1)
    }
  })
  zh.addEventListener('change',redraw)
  go(0,0)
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
