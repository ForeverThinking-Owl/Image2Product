// Playback is a rehearsal of the selected assembly step. It never advances the project.
function workshopTrial({m,t,esc,num,dims,part,btn,link,list,fact,get,sides,detail,datum,pos,faceLabel,
                        redraw,draw,setCamera,go,issues,conflictLabel}){
  const fit=m.trial_assembly
  let s,phase,ratio=0,pin=0,frame=0,speed=1,autoplay=false,reply='',comparison=-1
  let local=-1,continuing=false
  const localIndex=()=>s.prefit.findIndex(a=>a.local)
  const tail=()=>Math.max(0,1-20/s.travel_mm)
  const teaching=()=>phase==='prefit'?s.prefit[pin]:null
  const feature=()=>detail.find(c=>c.step===teaching()?.operation)
  const orientation=()=>phase==='pick'?detail.find(x=>x.part===s.part):null
  const motion=()=>phase==='insert'||phase==='prefit'
  const position=()=>phase==='insert'?ratio:phase==='align'||phase==='prefit'?0:1
  const name=k=>({
    pick:t('Pick','取件'),anchor:t('Secure','固定'),prefit:t('Prefit','预装'),align:t('Align','对位'),
    insert:t('Insert','装入'),driver:t('Access','工具空间'),verify:t('Check','复核'),hold:t('Hold','暂停')
  })[k]
  const title=()=>s.part+'   ·   '+name(phase)
  function reset(step,topic){
    stop()
    s=step;reply='';pin=0;ratio=0;local=-1;comparison=-1;continuing=false
    phase=s.phases.includes(topic)?topic:'pick'
    if(topic==='seating'&&s.seating_view){phase='insert';local=localIndex();ratio=tail()}
  }
  function stop(){
    if(frame)cancelAnimationFrame(frame)
    frame=0;autoplay=false
  }
  const index=()=>s.phases.indexOf(phase)
  const pending=()=>m.route!=='ROUTE_FOUND'&&s.step===fit.length
  const blocked=()=>issues.map((r,k)=>[r,k]).filter(([r])=>r.part===s.part)
  function jump(to,n=0){
    if(!s.phases.includes(to))return
    stop();phase=to;pin=n;ratio=0;reply='';local=-1;continuing=false
    setCamera();redraw()
  }
  function next(){
    if(phase==='prefit'&&pin+1<s.prefit.length)jump(phase,pin+1)
    else if(index()+1<s.phases.length)jump(s.phases[index()+1])
  }
  const meter=()=>{
    const x=teaching(),d=x?x.embed_mm:s.travel_mm
    return (x?t('Engaged ','已埋入 '):t('Traveled ','已移动 '))+num(+(d*ratio).toFixed(2))+' / '+num(d)+' mm'
  }
  function controls(){
    const run=get('playTrial')
    if(run)run.textContent=frame?t('Pause','暂停'):!motion()?t('Run to check','演示至核对'):ratio===1?t('Replay','重播'):ratio?t('Resume','继续'):t('Play','播放')
    const bar=get('slide'),state=get('travel')
    if(bar)bar.value=Math.round((local>=0?(ratio-tail())/(1-tail()):ratio)*100)
    if(state)state.textContent=meter()
  }
  function seek(value){
    if(!motion())return
    stop();continuing=false
    const u=Math.max(0,Math.min(1,value))
    ratio=local>=0?tail()+(1-tail())*u:u
    controls();draw()
  }
  function play(all){
    if(frame){continuing=autoplay;stop();controls();return}
    if(s.holds.length||['hold','verify','driver'].includes(phase))return
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){
      if(motion()&&ratio<1)seek(1)
      else next()
      return
    }
    if(ratio>=1)ratio=local>=0?tail():0
    autoplay=all||continuing;continuing=false
    let last=performance.now()
    const duration=local>=0?3400/(1-tail()):phase==='insert'?3400:phase==='prefit'?2400:2300
    const tick=now=>{
      if(document.hidden){continuing=autoplay;stop();controls();return}
      ratio=Math.min(1,ratio+Math.max(0,now-last)*speed/duration)
      last=now
      if(1-ratio<1e-10)ratio=1
      if(motion()){draw();controls()}
      if(ratio<1){frame=requestAnimationFrame(tick);return}
      const advance=autoplay
      stop();controls()
      if(advance){
        next()
        if(!['hold','driver','verify'].includes(phase))play(true)
      }
    }
    frame=requestAnimationFrame(tick);controls()
  }
  function tip(){
    const a=teaching()
    if(s.holds.length)return t('Review missing or conflicting evidence. Insertion disabled.','先复核缺失或冲突的依据，本步不演示装入。')
    if(phase==='pick')return t('Match the label and finished dimensions. Check the face, edge strips and grain before moving.','按料签、成品尺寸取件。核对加工面、封边和纹向，方向不清先停下。')
    if(phase==='anchor')return t('Identify the datum and confirm restraint before adding parts. No travel is specified.','找准基准件及定位面，确认支承、固定可靠再继续。本步没有装入行程。')
    if(a)return t('On the seated panel, match the bore and the fitting. Compare nominal engagement. Stop if they do not match.','先找到已就位的接收板，按图号和孔号对准五金。核对名义埋入量，孔位或规格不符时暂停。')
    if(phase==='align')return t('Compare the orange part with the dashed destination. Keep the modeled orientation. Check the entire approach.','橙色是待装件，虚线框是目标位置。核对朝向和整个进入空间，保持图示姿态。')
    if(phase==='insert')return t('Follow only the indicated translation. Stop on contact, binding or loss of restraint.','沿箭头方向平移。出现异常接触、卡滞或工装松动，立即暂停。')
    if(phase==='driver')return t('Only the driver envelope was checked. Verify the pilot and fastening specification separately.','此处只核查起子操作空间。先核对导孔与紧固工艺依据，不演示拧紧。')
    return s.prefit.some(a=>a.method==='SUPPORT')?t('Check each bearing point and both side gaps. Stop on rocking or missing support.','逐点核对托销接触和两侧间隙。翘动、悬空或漏装都要暂停。'):
      t('Compare the location, joint seating and restraint with the drawing. Stop on offset, a gap or rocking.','对照图纸核实位置、连接贴合及工装约束。错位、异常缝隙或翘动时暂停。')
  }
  function card({heading,choices}){
    const p=part(s.part),a=teaching(),c=feature(),n=index(),b=blocked()
    let html=heading(t('03   /   REHEARSAL ','03   /   装配演练 ')+s.step+' / '+fit.length,title())+
      choices(fit,r=>r.step+'  '+r.part+' · '+sides()[r.entry])+
      '<div class="bar phases">'+s.phases.map((k,i)=>btn('stage-'+k,(i+1)+' '+name(k),k===phase)).join('')+'</div>'
    if(s.holds.length)html+='<div class="alert">'+esc(s.holds.join(' · '))+'</div>'
    if(pending())html+='<div class="alert">'+t('Partial plan only. Hold at this step.','路线不完整，到本步停止。')+esc(list(m.access.pending))+
      (issues.length?btn('issue0',t('Inspect blockers','定位受阻处')):'')+'</div>'
    html+='<p class="lead">'+esc(tip())+'</p>'
    if(!s.holds.length&&!['verify','driver'].includes(phase)){
      html+='<div class="bar"><button type="button" class="primary" id="playTrial" data-act="play">'+t('Play','播放')+'</button>'+
        (motion()?btn('auto',t('Run to check','演示至核对')):'')+'<button id="stationRate" type="button" data-act="rate">'+(speed===1?'1×':'0.5×')+'</button>'+'</div>'
      if(motion())html+='<small id="travel">'+esc(meter())+'</small><input id="slide" type="range" min="0" max="100" value="'+Math.round(ratio*100)+'" aria-label="'+t('Motion progress','动作进度')+'">'
    }
    if(s.seating_view&&['verify','insert'].includes(phase)){
      html+='<small>'+t('Inspect a joint · last 20 mm or less','放大连接点 · 显示最后一段行程（最多 20 mm）')+'</small><div class="bar picks">'+
        btn('wide',t('Overview','全景'),local<0)+s.prefit.map((x,i)=>x.local?btn('local'+i,(i+1)+' · '+x.receiver+' '+x.mark,i===local):'').join('')+'</div>'
    }
    if(reply&&phase!=='verify')html+='<div class="alert">'+esc(reply)+'</div>'
    if(phase==='pick'){
      html+=fact(t('Stock','材料'),p.material+' · '+p.label)+fact(t('Finished U/V/N','成品 U/V/N'),dims(p.finished_mm)+' mm')+
        fact(t('Local axes','局部轴向'),'U V N → '+p.axes.toUpperCase().split('').join(' '))+fact(t('Grain','纹向'),p.grain)+
        fact(t('Sheets','加工图'),list(s.sheets))+fact(t('Already in place','此前已就位'),list(s.placed))
      const cue=orientation()
      if(cue)html+=fact(t('Face reference','面别参照'),cue.sheet+' / '+cue.mark+' · '+faceLabel(cue))+
        '<div class="bar">'+btn('orient',t('View this face','正看加工面'))+btn('reset',t('Assembly pose','装配姿态'))+'</div>'+
        '<small>'+t('The camera turns. No handling or rotation path is prescribed.','仅切换观察方向，未指定搬运或翻转轨迹。')+'</small>'
    }else if(a&&c){
      html+='<div class="bar picks">'+s.prefit.map((x,i)=>btn('seat'+i,x.receiver+' · '+x.mark,pin===i)).join('')+'</div>'+
        fact(t('Receiver','接收板'),a.receiver+' · '+a.sheet+' / '+a.mark)+fact(t('Fitting','五金'),a.sku+' · '+a.id)+
        fact(t('Bore','孔位'),faceLabel(c)+' · '+datum(c)+' · '+pos(c))+
        fact(t('Target / bottom gap','埋入 / 孔底余量'),num(a.embed_mm)+' / '+num(a.remaining_mm)+' mm')+
        '<small>'+t('One fitting at a time for illustration. No specified order among equivalent fittings.','按孔逐处演示，同组五金的演示顺序不代表工艺限定。')+'</small>'
    }else if(phase==='driver'){
      for(const h of s.after_seating)html+=fact(h.sku+' · '+h.id,'Ø'+num(h.diameter_mm)+' × '+num(h.length_mm)+' mm · '+h.axis.toUpperCase()+' · '+t('approach ','接近量 ')+num(h.approach_mm)+' mm')
    }else if(phase!=='hold'){
      html+=fact(t('Entry','进入方向'),sides()[s.entry]+(s.travel_mm?' · '+num(s.travel_mm)+' mm':''))+
        fact(t('Required first','必须先装'),list(s.requires))+fact(t('Fittings','关联五金'),list(s.fittings))
      const gaps=m.setup.supports?.filter(x=>x.shelf===s.part)||[]
      if(gaps.length)html+=fact(t('Gaps','名义间隙'),list(gaps.map(x=>x.receiver+' '+num(x.gap_mm)+' mm')))
    }
    if(m.setup.fixture)html+='<small>'+esc(m.setup.fixture)+' · '+t('Maintain restraint. Confirm actual fixture geometry separately.','保持工装约束，另行核对实际占位。')+'</small>'
    if(local>=0&&s.prefit[local].method==='SUPPORT'){
      html+='<small>'+t('The dashed line is a bearing datum. The pin diameter alone does not define the support head. Verify the actual contact.','虚线表示承托面标高。销径不能确定承托头外形，须另核实物接触。')+'</small>'
    }
    if(phase==='verify'){
      html+='<div class="quiz"><strong>'+t('Say it back','复述核对')+'</strong><p>'+t('Which comes first? State the stop conditions too.','哪项在先？请同时说出暂停条件。')+'</p>'+
        '<div class="bar picks">'+(s.prefit.length?btn('answer-seat',t('Seat panel','放入板件'))+btn('answer-prefit',t('Prefit pins','预装销件')):
        btn('answer-check',t('Confirm restraint','核对约束'))+btn('answer-release',t('Remove restraint','撤掉工装')))+'</div>'+
        (reply?'<p>'+esc(reply)+'</p>':'')+'</div>'
      if(m.access.interfaces.length)html+=fact(t('Open interfaces','待核接口'),list(m.access.interfaces))
      html+=fact(t('Review operations','复查工序'),list(s.operations.map(x=>'#'+x)))+link('s5',t('Review inspection holds','核对未决检验项'))
    }
    if(b.length)html+='<details class="answer"><summary>'+t('Compare rejected approaches','对照受阻方向')+'</summary><div class="bar picks">'+
      b.map(([r,k])=>btn('compare'+k,r.side+' · '+conflictLabel(r.blockers[0]))).join('')+'</div></details>'
    return html+'<div class="bar bottom">'+btn('backPhase',t('Back','上一步'),false,!n&&!s.placed.length)+link('fit'+s.step,t('Step card','装配卡'))+
      btn('nextPhase',phase==='verify'?t('Next part','下一件'):t('Next','下一步'),false,phase==='hold'||(phase==='verify'&&s.step===fit.length))+'</div>'
  }
  function action(cmd){
    if(cmd==='play'||cmd==='auto')play(cmd==='auto'||!motion())
    else if(cmd==='rate'){
      speed=speed===1 ? .5:1
      get('stationRate').textContent=speed===1?'1×':'0.5×'
    }
    else if(cmd==='wide'||cmd.startsWith('local')){
      stop();continuing=false
      local=cmd==='wide'?-1:Number(cmd.slice(5))
      if(local>=0&&phase==='insert')ratio=Math.max(ratio,tail())
      redraw()
    }
    else if(cmd==='orient'){stop();setCamera(orientation());controls();draw()}
    else if(cmd.startsWith('stage-'))jump(cmd.slice(6))
    else if(cmd.startsWith('seat'))jump('prefit',Number(cmd.slice(4)))
    else if(cmd==='nextPhase'){
      if(phase==='verify'&&s.step<fit.length)go(2,s.step)
      else next()
    }else if(cmd==='backPhase'){
      if(phase==='prefit'&&pin)jump(phase,pin-1)
      else if(index())jump(s.phases[index()-1])
      else if(s.step>1)go(2,s.step-2)
    }else if(cmd.startsWith('compare')){
      comparison=Number(cmd.slice(7));go(5,comparison)
    }else if(cmd.startsWith('answer-')){
      if(cmd==='answer-seat'||cmd==='answer-release'){
        jump(cmd==='answer-seat'?'prefit':s.entry==='BASE'?'anchor':'align')
        reply=t('Recheck this prerequisite before placement.','顺序有误，先核对这里的前置条件，再回到复核。')
      }else reply=t('Sequence matches. Confirm the actual stop conditions aloud.','顺序相符。请再口述现场暂停条件。')
      redraw()
    }else return false
    return true
  }
  return {orientation,reset,card,stop,action,seek,position,feature,teaching,title,controls,
    get local(){return local},get phase(){return phase},get playing(){return !!frame},get ratio(){return ratio},
    contrast:i=>comparison===i&&s?btn('restore',t('Return to rehearsal','返回装配演练')):'',
    restore:()=>{comparison=-1;go(2,s.step-1,false,'align')}}
}

// Section through a receiving bore. The receiver is always at left regardless of world orientation.
function seatingSection(m,s,i,remaining,{num,t,text,line,badge}){
  const a=s.prefit[i],h=m.connections.find(h=>h.id===a.id),q=a.local
  const cut=n=>m.features.find(c=>c.step===n)
  const c=cut(a.operation),mate=q.operation?cut(q.operation):null
  const exposed=h.length_mm-a.embed_mm
  const k=Math.min(260/Math.max(c.depth_mm+3,exposed+8,(mate?.depth_mm||0)+4),112/(h.diameter_mm+5))
  const X=x=>342+x*k,Y=y=>268-y*k,pt=(x,y)=>[X(x),Y(y)]
  const rect=(x,y,w,height,color)=>'<rect x="'+X(x)+'" y="'+Y(y+height)+'" width="'+k*w+'" height="'+k*height+'" fill="'+color+'" stroke="#284e50" stroke-width="1.5"/>'
  const hole=(c,x,direction,color)=>{
    const r=c.diameter_mm/2,end=x+direction*c.depth_mm,back=x+direction*c.chain.thickness_mm
    const points=[[back,32],[x,32],[x,r],[end,r],[end,-r],[x,-r],[x,-32],[back,-32]]
    return '<polygon points="'+points.map(([x,y])=>pt(x,y)).join(' ')+'" fill="'+color+'" stroke="#244e4a" stroke-width="1.8"/>'
  }
  const mm=x=>num(+x.toFixed(3))+' mm'
  let svg=badge([110,31],a.receiver+' · '+a.mark)+badge([609,31],s.part,true)+
    text([360,32],t('Joint ','连接点 ')+(i+1)+'  /  '+t('Remaining ','剩余 ')+mm(remaining))+
    text([360,68],t('Receiver at left · local section','接收板统一画在左侧 · 局部截取'))+
    '<defs><clipPath id="localJoint"><rect x="48" y="94" width="624" height="295" rx="10"/></clipPath></defs><g clip-path="url(#localJoint)">'+
    hole(c,0,-1,'#a9d1c8')
  if(mate)svg+=hole(mate,remaining,1,'#ffd19a')
  else{
    svg+=rect(q.gap_mm,q.rise_mm+remaining,64,q.thickness_mm,'#ffd19a')
    svg+=line(pt(0,q.rise_mm),pt(exposed,q.rise_mm),'#146557',2,'5 3')
  }
  svg+=rect(-a.embed_mm,-h.diameter_mm/2,h.length_mm,h.diameter_mm,'#266673')
  svg+=line(pt(-a.embed_mm,0),pt(exposed,0),'white',1.4,'6 4')+'</g>'
  svg+=text([360,411],a.sku+'   ·   '+t('Engagement ','接收侧埋入 ')+mm(a.embed_mm)+'   /   '+t('Projection ','外伸 ')+mm(exposed))
  if(mate){
    svg+=text([360,442],mate.mark+'   ·   '+t('Insertion into mating bore ','对侧孔已进入 ')+mm(Math.max(0,exposed-remaining)))
    svg+=text([360,472],t('Final bottom gap ','就位后对侧孔底余量 ')+mm(mate.depth_mm-exposed))
  }else{
    svg+=text([360,442],t('Side gap ','板侧间隙 ')+mm(q.gap_mm)+'   /   '+t('Height above axis ','承托面高于销轴 ')+mm(q.rise_mm))
    svg+=text([360,472],t('Dashed datum = bearing level · pin profile schematic','虚线为名义承托面 · 销身轮廓示意'))
  }
  return svg
}
