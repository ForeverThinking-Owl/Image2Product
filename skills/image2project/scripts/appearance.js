// Display state is intentionally independent of measurement picks and revision evidence.
function createAppearance(inspect,draw){
 const text=(en,cn)=>zh?cn:en
 const panel=$('finish'), button=$('appearance')
 const online=location.protocol==='http:'&&location.hostname==='127.0.0.1'&&data.current&&
  location.pathname.endsWith('/'+data.project_id+'/'+data.revision_sha256+'/review/index.html')
 const parts=new Map()
 for(const row of rows){
  const id=row.part||row.id
  if(!parts.has(id))parts.set(id,[])
  parts.get(id).push(row)
 }
 const preset={solid:['Solid','纯色','#EEE7D8'],oak:['White oak','白橡木','#DFB47D'],walnut:['Walnut','胡桃木','#955E3D'],metal:['Metal','金属','#ADB6BA']}
 let items={},saved={},generation=0,selected='',range='one',purpose='preference',history=[],previous
 let active=false,compare=false,showA=false,busy=false,shared=false,ready=false,message='',handover=false
 const dirty=()=>Object.keys(saved).length!==Object.keys(items).length||Object.keys(saved).some(k=>!items[k]||Object.keys(saved[k]).some(a=>saved[k][a]!==items[k][a]))
 const current=()=>parts.get(selected)?.[0]
 const group=r=>r?.part&&(r.material_id||r.material?.trim())?JSON.stringify([r.material_id?'id':'text',r.material_id||r.material,r.finish||'']):null
 function targets(){
  if(range==='all')return [...parts.keys()]
  if(!selected)return []
  if(range==='one')return [selected]
  const match=group(current())
  return match?[...parts.keys()].filter(k=>group(parts.get(k)[0])===match):[]
 }
 const valid=()=>Object.keys(items).every(k=>parts.get(k)?.[0].part)
 function details(){
  const groups=new Map()
  for(const [id,value] of Object.entries(items)){
   const key=JSON.stringify(value)
   if(!groups.has(key))groups.set(key,[])
   groups.get(key).push(id)
  }
  const lines=['Image2Project · '+data.project_id+' · R'+data.revision+(data.revision_sha256?' · '+data.revision_sha256:''),
   text('Screen preference only. Existing engineering findings remain.','仅为屏幕试配，原有工程结论仍有效。')+' '+(data.engineering_status||''),
   ...[...groups].map(([value,ids])=>ids.join(', ')+' · '+value)]
  const sources=new Map()
  for(const k of Object.keys(items)){
   const r=parts.get(k)[0],source=[r.material_id,r.material,r.finish].filter(Boolean).join(' · ')
   if(!sources.has(source))sources.set(source,[])
   sources.get(source).push(k)
  }
  for(const [name,ids] of sources)lines.push(text('Original material','原有材料')+' · '+name+' → '+ids.join(', '))
  lines.push(text('Illustrative grain only. ','纹向仅供示意。')+({
   preference:text('Keep preferences only. Do not change materials.','仅记录外观偏好，保留工程用料。'),
   finish:text('Review finish, edging, grain, drawings and process.','请求修改饰面，核对封边、纹向、图纸与工序。'),
   substrate:text('Request a new substrate. Create a revision and reassess mass, connections, stability and documents.','请求更换基材，须生成新修订，重核重量、连接、稳定性和资料。')
  })[purpose])
  return lines.join('\n')
 }
 async function request(action){
  if(!online||busy)return false
  busy=true
  const body={project_id:data.project_id,expected_revision:data.revision,expected_revision_sha256:data.revision_sha256,basis:data.appearance_basis,action}
  if(action!=='get')body.generation=generation
  if(action==='save'||action==='share')Object.assign(body,{items,purpose})
  panel.inert=true
  try{
   const response=await fetch(new URL('../../../appearance',location.href),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
   if(!response.ok)throw Error()
   const state=await response.json()
   generation=state.generation;shared=!!state.shared;ready=true
   saved=state.draft?.items||{}
   if(action==='get'||action==='delete'){
    items={...saved};history=[];purpose=state.draft?.purpose||'preference'
   }
   message=action==='get'?'':action==='save'?text('Saved locally','已保存到本机'):action==='share'?text('Available to the agent','Agent 可读取本次快照'):action==='revoke'?text('Access revoked','已撤销读取权限'):text('Draft removed','已删除草稿')
   if(parent!==window)parent.postMessage({type:'i2p-draft',project:data.project_id,pin:data.revision_sha256,draft:!!state.draft,shared},location.origin)
   return true
  }catch{
   ready=false;message=text('Unable to verify this revision. Refresh before saving.','无法核对当前修订，请刷新后重试。')
   return false
  }finally{busy=false;panel.inert=false;update();draw()}
 }
 function change(next){
  if(!active||busy||compare)return
  history.push(items);if(history.length>60)history.shift()
  items=next;message='';update();draw()
 }
 function apply(delta){
  if(!targets().length)return
  const next={...items}
  for(const k of targets()){
   const before=items[k]||{kind:'solid',gloss:'matte',grain:0,hex:'#EEE7D8'}
   const value={...before,...delta}
   if(!['oak','walnut'].includes(value.kind))value.grain=0
   next[k]=value
  }
  change(next)
 }
 function controls(){
  const no=!selected||busy
  $('mode').disabled=$('clear').disabled=$('focus').disabled=true
  $('share').hidden=true
  $('isolate').disabled=$('hide').disabled=no||parts.get(selected).every(r=>inspect.hidden.has(r.id))
  $('hide').disabled||=rows.every(r=>inspect.hidden.has(r.id)||(r.part||r.id)===selected)
  $('marks').hidden=true
 }
 function select(mesh){
  if(!active||compare||busy)return
  const r=rows.find(x=>x.id===mesh)
  selected=r?.part||r?.id||'';range='one';handover=false;message='';update()
 }
 function isolate(){
  inspect.hidden.clear()
  rows.filter(r=>(r.part||r.id)!==selected).forEach(r=>inspect.hidden.add(r.id))
  update();draw()
 }
 function hide(){parts.get(selected)?.forEach(r=>inspect.hidden.add(r.id));update();draw()}
 const split=()=>compare&&canvas.clientWidth>=660
 function update(){
  if(!active)return
  controls()
  const ids=targets(),values=new Set(ids.map(k=>JSON.stringify(items[k]))),style=items[ids[0]]
  const mixed=values.size>1,wood=!mixed&&['oak','walnut'].includes(style?.kind)
  const allowed=online&&ready&&valid(),count=Object.keys(items).length
  const add=(tag,content,parent=panel)=>{
   const el=document.createElement(tag);if(content!=null)el.textContent=content
   parent.append(el);return el
  }
  function action(parent,label,fn,disabled=false,pressed){
   const b=add('button',label,parent);b.onclick=fn;b.disabled=disabled
   if(pressed!=null)b.setAttribute('aria-pressed',String(pressed))
   return b
  }
  function choices(label,options,selected,fn){
   const select=add('select');select.setAttribute('aria-label',label)
   for(const [value,name]of options)select.add(new Option(name,value))
   select.value=selected;select.onchange=()=>fn(select.value)
   return select
  }
  const row=()=>add('div')
  const focused=panel.contains(document.activeElement)?document.activeElement:null
  const index=focused?[...panel.querySelectorAll('button,select,input')].indexOf(focused):-1
  panel.replaceChildren()
  const top=row()
  if(data.archivedDraft)add('b',text('Historical draft · read only','旧版草稿 · 仅供对照'))
  add('strong',text('Appearance','外观')+' · '+count,top)
  action(top,text('Exit','退出'),()=>leave())
  $('report').textContent=text('Screen preview · No changes to engineering or delivery','屏幕试配 · 未写入工程或交付')+' · '+(dirty()?text('Unsaved','未保存'):text('R','R')+data.revision)
  $('ab').hidden=!split();$('ab').textContent=text('A · Original                         B · Preview','A · 原样                             B · 试配')
  if(compare){
   add('b',text('Same model, camera and lighting','同一模型、视角和光照'))
   const r=row()
   if(!split())for(const a of [true,false])action(r,a?text('A Original','A 原样'):text('B Preview','B 试配'),()=>{showA=a;update();draw()},false,a===showA)
   action(r,text('Continue','继续试配'),()=>{compare=false;update();draw()})
  }else if(!handover){
   choices(text('Target','目标'),[['',text('Pick a part','请选择零件')],...[...parts].map(([id,[r]])=>[id,id+' · '+(r.role||text('Mesh only','仅网格'))])],selected,id=>select(parts.get(id)?.[0].id)).id='part'
   const scope=row()
   for(const [v,en,cn]of [['one','Part','选中件'],['same','Material','同材质'],['all','All','整体']]){
    action(scope,text(en,cn),()=>{range=v;update()},v==='same'&&!group(current()),v===range).dataset.range=v
   }
   const hidden=ids.filter(k=>parts.get(k).some(r=>inspect.hidden.has(r.id))).length
   const pins=ids.filter(k=>/^dowel$/i.test(parts.get(k)[0].role)).length
   if(pins)add('b',pins+text(' dowels included',' 根销钉也在范围内'))
   add('small',(current()?.material||'')+' · '+ids.length+text(' targets · hidden ',' 个目标 · 含隐藏 ')+hidden)
   if(current())add('small',text('Selected · ','已选 · ')+selected+' · R'+data.revision)
   add('output',ids.join(', ')||text('Select a part or choose All','选中零件或明确选择整体')).id='targets'
   if(!style&&!mixed&&current())add('small',text('Illustrative base ','原始示意色 ')+'#'+current().tint.map(c=>Math.round(c*255).toString(16).padStart(2,'0')).join('').toUpperCase())
   const palette=row()
   for(const [kind,[en,cn,hex]]of Object.entries({...preset,green:['Green','墨绿','#205849']})){
    const b=action(palette,text(en,cn),()=>apply({kind:kind==='green'?'solid':kind,hex}),!ids.length)
    if(!mixed&&style&&(kind==='green'?style.kind==='solid'&&style.hex===hex:kind===style.kind&&(kind!=='solid'||style.hex!=='#205849'))){
     b.setAttribute('aria-pressed','true');b.textContent+=' ✓'
    }
    b.style.borderLeft='10px solid '+hex;b.dataset.preset=kind
   }
   const input=add('input');input.id='hex';input.setAttribute('aria-label',text('HEX color','HEX 色值'))
   input.placeholder=mixed?text('Multiple values','多种值'):text('Illustrative · #RRGGBB','示意色 · #RRGGBB')
   input.value=mixed?'':style?.hex||'';input.disabled=!ids.length
   input.oninput=()=>{
    const ok=/^#[0-9a-f]{6}$/i.test(input.value)
    input.setAttribute('aria-invalid',String(!ok))
    if(ok){apply({hex:input.value.toUpperCase()});$('hex').focus()}
    else $('finishNote').textContent=text('Enter # and six hex digits','请输入 # 和六位十六进制色值')
   }
   const gloss=row()
   for(const [v,en,cn]of [['matte','Matte','哑光'],['satin','Satin','半哑光'],['gloss','Gloss','高光']])
    action(gloss,text(en,cn),()=>apply({gloss:v}),!ids.length,!mixed&&style?.gloss===v).dataset.gloss=v
   const grain=row()
   for(const angle of [0,90])action(grain,angle?'90°':text('Long edge','沿长边'),()=>apply({grain:angle}),!wood,wood&&style.grain===angle).dataset.grain=angle
   if(wood&&ids.some(k=>!data.frames?.[k]))add('small',text('Axes unknown · illustrative only','局部轴未知，纹向仅作示意'))
   const edits=row()
   action(edits,text('Undo','撤销'),()=>{items=history.pop();update();draw()},!history.length).id='undo'
   action(edits,text('Reset','恢复原样'),()=>change({}),!count).id='restore'
   action(edits,text('Compare','对比'),()=>{compare=true;showA=false;update();draw()},!count).id='compareLook'
   const persist=row()
   action(persist,text('Save draft','保存草稿'),()=>request('save'),!allowed||!count).id='saveLook'
   action(persist,text('Delete','删除草稿'),()=>{if(confirm(text('Delete saved draft?','删除已保存的本机草稿？')))request('delete')},!ready||!Object.keys(saved).length).id='deleteLook'
   action(persist,text('Agent','交给 Agent'),()=>{handover=true;update()},!count&&!shared).id='handover'
  }else{
   choices(text('Purpose','交接用途'),[['preference',text('Preference only','记录外观偏好')],['finish',text('Change finish','请求更改饰面')],['substrate',text('Change substrate','请求更换基材')]],purpose,v=>{purpose=v;message='';update()}).id='purpose'
   const area=add('textarea');area.readOnly=true;area.value=details();area.setAttribute('aria-label',text('Full request','完整要求'))
   const actions=row()
   action(actions,text('Copy','复制完整要求'),async()=>{
    try{await navigator.clipboard.writeText(area.value);message=text('Copied','已复制');update()}
    catch{area.focus();area.select();$('finishNote').textContent=text('Copy selected text manually','请手动复制选中文字')}
   },!count||!valid()).id='copyLook'
   action(actions,text('Allow agent to read','允许 Agent 读取本次要求'),()=>request('share'),!allowed||!count).id='shareLook'
   action(actions,text('Revoke','撤销共享'),()=>request('revoke'),!ready||!shared).id='revokeLook'
   action(actions,text('Back','返回试配'),()=>{handover=false;update()})
   add('p',shared?text('Agent can read the last shared snapshot. Local edits stay private.','Agent 可读取上次共享快照，本地修改不自动共享。'):text('Not shared','尚未共享'))
  }
  if(!online||!valid())add('small',text('Temporary preview only','仅临时预览，无法写回'))
  const note=add('small',message);note.id='finishNote';note.setAttribute('role','status')
  if(index>=0){
   const replacement=panel.querySelectorAll('button,select,input')[index]
   if(replacement?.tagName===focused.tagName&&replacement.textContent===focused.textContent)replacement.focus({preventScroll:true})
  }
 }
 async function leave(){
  if(!active)return true
  if(busy)return false
  if(dirty()){
   if(online&&ready&&valid()&&Object.keys(items).length&&confirm(text('Save before leaving?','离开前保存当前草稿？'))){
    if(!await request('save'))return false
   }else if(!confirm(text('Discard changes? Cancel to keep editing.','放弃修改？取消则继续试配。')))return false
  }
  active=compare=handover=false;panel.hidden=true;items={...saved}
  $('mode').disabled=$('clear').disabled=$('focus').disabled=false
  $('marks').hidden=false;$('ab').hidden=true;inspect.restore(previous)
  button.focus();return true
 }
 button.hidden=false
 button.onclick=()=>{
  if(active)return leave()
  previous=inspect.snapshot();active=true;purpose='preference';panel.hidden=false
  history=[];message='';ready=false;range='one'
  select(inspect.picks.at(-1)?.mesh||$('focus').value);draw()
  if(online)request('get')
  else if(data.archivedDraft){items={...data.archivedDraft};saved={...items};update();draw()}
 }
 window.addEventListener('beforeunload',e=>{if(active&&dirty()){e.preventDefault();e.returnValue=true}})
 new ResizeObserver(()=>{if(compare)update()}).observe(canvas)
 finishUI={select,update,controls,isolate,hide,active:()=>active,split,original:()=>compare&&!split()&&showA,
  style:r=>active&&items[r.part||r.id],leave}
 window.finishUI=finishUI
 return finishUI
}
