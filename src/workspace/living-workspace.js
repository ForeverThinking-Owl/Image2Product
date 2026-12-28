// Image2Product Workspace 2.0 Client — Product-First Minimalist UI + Generalized Native WebGL 2 Studio PBR.
// Strictly connected to real LivingProductState, OCCT WASM GLB meshes, immutable DesignRevisions,
// candidates, reference images, host requests, and revision-bound PDF/STEP/GLB downloads.
import { CAMERA_VIEWS, createWebGL2StudioRenderer } from './workspace-webgl2.js'

const $ = id => document.getElementById(id)
const english=(sessionStorage.getItem('language')??navigator.language).startsWith('en')
const tr=(zh,en)=>english?en:zh
document.querySelector('.brand').title=tr('从一句话、一张图开始，创造你的产品。','From words or images to your own product.')
const labels={
  '稍后':'Later','拒绝并反馈':'Reject and comment','确认拒绝':'Confirm rejection','确认保存为设计版本':'Save design revision',
  '已明确拒绝':'Rejected','返回':'Back','关闭':'Close','完成':'Done','重新加载页面':'Reload page','重新读取设计':'Reload design',
  '需要处理':'Action needed','预览并确认提交草稿':'Review draft','正在核对草稿':'Checking draft',
  '设计版本已核实。未授权生产。':'Design verified. Production is not authorized.',
  '明确拒绝本次预览':'Reject this preview','原因可留空。拒绝后将保留草稿。':'Optional feedback. The draft will be kept.',
  '未提供原因':'No reason provided','请稍候。完成前无需再次点击。':'Please wait. Do not click again.',
  '导出当前视图 PNG':'Download view as PNG','详细制作 PDF · 评审用':'Detailed PDF · review only',
  'STEP 工程实体':'STEP solids','GLB 三维模型':'GLB model','3MF 装配 · mm':'3MF assembly · mm',
  '二进制 STL · 逐件 / mm':'Binary STL · parts / mm','零件清单 CSV':'Parts CSV'
}
const labelFor=s=>english?(labels[s]??s):s
if(english){
  document.documentElement.lang='en'
  $('export').childNodes.forEach(n=>{if(n.nodeType===3&&n.textContent.trim())n.textContent='Export'})
  $('cmd').placeholder='Describe an edit for your agent'
  $('go').title='Send request'
  $('collapse').textContent='Collapse'
  for(const [id,t] of Object.entries({edit:'Parameters and checks',dimsToggle:'Dimensions',structure:'Parts and exploded view',light:'Light',ref:'Reference'}))$(id).dataset.tip=t
}
const q = s => document.querySelector(s)
const all = s => [...document.querySelectorAll(s)]

const ICONS = {
  undo: 'M8 5 3 10l5 5 M3 10h11a6 6 0 0 1 6 6v3',
  redo: 'M16 5l5 5-5 5 M21 10H10a6 6 0 0 0-6 6v3',
  arrow: 'M12 20V4m-7 7 7-7 7 7',
  down: 'm6 9 6 6 6-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  full: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M18 6 6 18',
  box: 'm12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5m-9 5v10',
  sliders: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  ruler: 'M2 15.5 15.5 2 22 8.5 8.5 22zM6 12l2 2m1-5 2.9 2.9M12 6l2 2',
  layers: 'm12 3 10 5-10 5L2 8z M2 12l10 5 10-5M2 16l10 5 10-5',
  sun: 'M16.4 12a4.4 4.4 0 1 1-8.8 0 4.4 4.4 0 1 1 8.8 0M12 1.5V4m0 16v2.5M1.5 12H4m16 0h2.5M4.6 4.6l1.8 1.8m11.2 11.2 1.8 1.8m0-14.8-1.8 1.8M6.4 17.6l-1.8 1.8',
  photo: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2zM3 17l5-5 4 4 3-3 6 6 M17 8a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0',
  sheet: 'M5 2h10l4 4v16H5zM14 2v6h5M9 12h6m-6 4h6',
  reset: 'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  check: 'M5 12l4 4L19 6',
  play: 'M6 4v16l14-8z',
  pause: 'M8 5v14m8-14v14'
}

const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${ICONS[name] || ICONS.box}"/></svg>`
all('[data-i]').forEach(el => {
  if (el.tagName === 'I') el.outerHTML = icon(el.dataset.i)
  else {
    el.innerHTML = icon(el.dataset.i)
    el.setAttribute('aria-label', el.dataset.tip || el.title || '')
  }
})

let renderer = null
try {
  renderer = createWebGL2StudioRenderer({ glCanvas: $('gl'), ovCanvas: $('ov') })
} catch (err) {
  console.error(err)
  $('problem').hidden = false
}

// Authoritative state mirror (never invents local revisions)
let projects = []
let viewed = null
let loadingEpoch = 0
let currentProjectId = null
let livingState = null
let activeCandidateFull = null
let featuresByPart = {}
let selectedFeatureCtx = null
let lastTimingTelemetry = {}
let revisionHistory = []
let historyCursor = -1 // -1 = no revision selected, 0 = latest HEAD
let referenceImages = []
let allMaterials = []
let currentPanel = ''
let tipTimer = null
let animFrame = 0
let expFrame = 0, explodeGoal=0
let spinFrame = 0
let busy = false

function showTip(msg, ms = 2600) {
  clearTimeout(tipTimer)
  $('tip').hidden = false
  $('tip').textContent = msg
  tipTimer = setTimeout(() => { $('tip').hidden = true }, ms)
}

async function apiGet(path) {
  const r = await fetch(`./${path}`)
  const data = await r.json()
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP_${r.status}`)
  return data
}

async function apiPost(path, payload) {
  if (!['stamp','state', 'mesh', 'select-candidate', 'review-limits'].includes(path) && (!viewed || viewed.readOnly)) throw new Error('预览只读，请先返回当前设计')
  const r = await fetch(`./${path}`, {
    signal:AbortSignal.timeout(180000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const data = await r.json()
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP_${r.status}`)
  return data
}

let subscription,stream,retryTimer,syncTimer,misses=0,seen='',dirty=false,reading=false,writes=0
let selectionLost=false
function disconnect(){
  stream?.close();stream=null
  clearTimeout(retryTimer);clearTimeout(syncTimer)
  subscription=null;seen='';dirty=false
}
function queueSync(){
  dirty=true
  clearTimeout(syncTimer)
  syncTimer=setTimeout(sync,25)
}
async function sync(){
  if(!dirty||document.hidden||reading||writes||!viewed)return
  if(dialog.open||viewed.readOnly||reviewing||trialReset){
    if(trialReset)showTip(tr('外部有更改，试色保留。请核对后再应用。','External change. Your trial is preserved. Check before applying.'),6000)
    $('rev').textContent=tr('有更新 · 返回当前设计','Update available')
    return
  }
  const source=viewed,epoch=loadingEpoch,project_id=currentProjectId
  reading=true;dirty=false
  try{
    const res=await apiPost('state',{project_id})
    if(source!==viewed||epoch!==loadingEpoch)return
    if(dialog.open||writes||reviewing||trialReset){dirty=true;return}
    if(res.mesh_key===source.meshKey&&res.active_candidate_full?.status!=='COMMITTED'&&
      await refreshAppearance(source,res,res))return
    if(!source.draft&&res.state.current_revision?.revision_sha256===source.pin&&
       res.active_candidate_full?.status==='COMMITTED'){
      livingState=res.state;updateHeader();return
    }
    const id=renderer.partList[renderer.selectedIndex]?.id
    const targeted=!!selectedFeatureCtx?.feature_id||scopeIds.length>1
    showTip(tr('模型更新中，请稍候','Updating geometry…'))
    await loadProject(project_id,{background:true})
    const idx=renderer.partList.findIndex(p=>p.id===id)
    if(id&&!targeted&&idx>=0&&source.candidateId===viewed?.candidateId)selectPart(idx)
    else if(id){
      selectionLost=true;updateSelectionChip()
      showTip(tr('原选区已失效，请重选','Selection expired. Select again.'),6000)
    }
  }catch(err){
    if(project_id===currentProjectId&&!writes&&!dialog.open){
      if(err instanceof TypeError||err.name==='TimeoutError'){
        showTip(tr('同步已中断，重连后将读取最新状态','Sync interrupted. Reconnecting…'))
        clearTimeout(syncTimer)
        syncTimer=setTimeout(queueSync,3500)
      }else problem(err)
    }
  }finally{reading=false;if(dirty&&!dialog.open&&!trialReset)queueSync()}
}
function subscribe(key){
  if(subscription===key)return
  disconnect();subscription=key;misses=0
  function expired(){
    disconnect()
    showTip(tr('工作区连接已断开，请从宿主重新打开','Connection lost. Reopen from your agent.'),30000)
  }
  async function poll(){
    if(key!==subscription)return
    if(!document.hidden){
      try{
        const {stamp}=await apiPost('stamp',{project_id:currentProjectId})
        if(key!==subscription)return
        if(stamp!==seen){seen=stamp;queueSync()}
        misses=0
      }catch{if(++misses>=6)return expired()}
    }
    retryTimer=setTimeout(poll,Math.min(30000,4000*2**misses))
  }
  if(!window.EventSource)return poll()
  const client=stream=new EventSource('./events?'+key)
  let epoch,last=-1
  client.addEventListener('expired',expired)
  client.onmessage=e=>{
    if(client!==stream)return
    const data=JSON.parse(e.data)
    if(data.project_id!==currentProjectId)return
    misses=0
    if(data.type==='resync'||epoch!==data.epoch){last=-1;epoch=data.epoch}
    if(data.seq<=last)return
    last=data.seq
    if(data.type==='resync'||data.stamp!==seen){seen=data.stamp;queueSync()}
  }
  client.onerror=()=>{
    if(client===stream&&(++misses>=3||client.readyState===2)){client.close();stream=null;poll()}
  }
}
window.addEventListener('online',()=>{seen='';queueSync()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueSync()})
window.addEventListener('pagehide',disconnect)
window.addEventListener('pageshow',e=>{if(e.persisted)loadProject(currentProjectId).catch(problem)})
async function refreshAppearance(source,result,snapshot){
  const res=snapshot??await apiPost('state',{project_id:currentProjectId})
  const c=res.active_candidate_full,head=res.state.current_revision,cmf=res.state.cmf_by_part
  if(viewed!==source||!c||c.candidate_id!==source.candidateId||head.revision!==source.revision||
      (head.revision_sha256??'')!==source.stamp.expected_revision_sha256||res.pending_limits||
      result.draft_seq!==res.draft_seq||result.draft_digest!==res.draft_digest||
      source.partIds.length!==Object.keys(cmf).length||source.partIds.some(id=>!cmf[id]))return false
  livingState=res.state
  activeCandidateFull=c
  source.review=livingState.visual_review
  source.stamp={...source.stamp,expected_draft_seq:res.draft_seq,expected_draft_digest:res.draft_digest}
  if(selectedFeatureCtx)Object.assign(selectedFeatureCtx,selectionVersion())
  const changed=Object.fromEntries(renderer.partList.filter(p=>JSON.stringify(p.cmf)!==JSON.stringify(cmf[p.id])).map(p=>[p.id,cmf[p.id]]))
  if(Object.keys(changed).length)renderer.updateCmfOnly(changed)
  updateHeader()
  if(c.pending_proposal&&livingState.pending_decisions?.length)$('rev').textContent=tr('待确认','Pending')
  if(!q('.mat').contains(document.activeElement)&&scopeIds.length<=1)renderMaterialSwatches()
  if(currentPanel&&!$('panel').contains(document.activeElement))showPanel(currentPanel)
  return true
}

async function applyEdit(path, changes) {
  writes++
  try{return await editAndRead(path,changes)}
  finally{writes--;if(dirty)queueSync()}
}
async function editAndRead(path, changes) {
  const source = viewed
  if (!source || source.readOnly) throw Error('预览只读，请先返回当前设计')
  let editError,result
  try {
    return result=await apiPost(path, {
      ...changes, ...(changes.local_op?.op==='move_feature'?{local_op:{...changes.local_op,selection_context:selectedFeatureCtx}}:{}), ...source.stamp, project_id: currentProjectId, candidate_id: source.candidateId
    })
  } catch(err){
    editError=err
    throw err
  } finally {
    const id=renderer?.partList[renderer.selectedIndex]?.id
    // Failed edits can also change the pending review without moving the draft.
    if (source === viewed){
      try{
        const updated=result?.appearance_only&&source.draft&&await refreshAppearance(source,result)
        if(!updated&&viewed===source)await loadProject(currentProjectId,{liveDraft:true})
      }
      catch(err){throw Error([editError?.message,err.message,'请重新读取设计'].filter(Boolean).join(' · '))}
      const idx=renderer.partList.findIndex(p=>p.id===id)
      if(viewed!==source&&idx>=0&&source.candidateId===viewed?.candidateId&&source.revision===viewed.revision)selectPart(idx)
    }
  }
}

function stopMotion() {
  cancelAnimationFrame(spinFrame)
  spinFrame = 0
  animFrame = 0
}

function hideMenu() {
  $('menu').hidden = true
}

function animateExplode(target) {
  if (!renderer) return
  explodeGoal=target
  $('collapse').hidden=!target
  if($('explodeChk'))$('explodeChk').checked=Boolean(target)
  cancelAnimationFrame(expFrame)
  const start = performance.now()
  const from = renderer.explode
  const step = now => {
    const t = Math.min(1, (now - start) / 360)
    const ease = t * t * (3 - 2 * t)
    renderer.setExplode(from + (target - from) * ease)
    if (t < 1) expFrame = requestAnimationFrame(step)
    else expFrame = 0
  }
  expFrame = requestAnimationFrame(step)
}

function closePanel() {
  $('panel').hidden = true
  currentPanel = ''
  all('.tools button:not(#dimsToggle)').forEach(b => b.classList.remove('on'))
  if (renderer) {
    renderer.setPanelOpen(false)
    renderer.render()
  }
}

function updateSelectionChip() {
  const chip = $('selChip')
  if(renderer?.selectedIndex>=0)selectionLost=false
  if (!renderer || renderer.selectedIndex < 0) {
    chip.hidden = false
    chip.textContent = selectionLost?tr('请重选','Reselect'):tr('整件','Whole design')
    return
  }
  const part = renderer.partList[renderer.selectedIndex]
  if (!part) { chip.hidden = true; return }
  chip.hidden = false
  chip.textContent = selectedFeatureCtx?.feature_id ? `${part.id}::${selectedFeatureCtx.feature_id}` : part.id
}

function animateView(key) {
  if (!renderer || !CAMERA_VIEWS[key]) return
  stopMotion()
  const target = CAMERA_VIEWS[key]
  renderer.cam.zoom = 1.0
  $('viewName').textContent = target.label
  const fromYaw = renderer.cam.yaw
  const fromPitch = renderer.cam.pitch
  const dYaw = Math.atan2(Math.sin(target.yaw - fromYaw), Math.cos(target.yaw - fromYaw))
  const t0 = performance.now()
  const dur = 400
  const tick = now => {
    const u = Math.min(1, (now - t0) / dur)
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2
    renderer.cam.yaw = fromYaw + dYaw * e
    renderer.cam.pitch = fromPitch + (target.pitch - fromPitch) * e
    renderer.render()
    updateZoomLabel()
    if (u < 1) animFrame = requestAnimationFrame(tick)
    else animFrame = 0
  }
  animFrame = requestAnimationFrame(tick)
}

function toggleAutoOrbit() {
  if (!renderer) return
  if (spinFrame) {
    stopMotion()
    $('viewName').textContent = '自由视角'
    return
  }
  let last = performance.now()
  $('viewName').textContent = '环绕展示'
  const turn = now => {
    renderer.cam.yaw -= (now - last) * 0.00032
    last = now
    renderer.render()
    spinFrame = requestAnimationFrame(turn)
  }
  spinFrame = requestAnimationFrame(turn)
}

function updateZoomLabel() {
  if (!renderer) return
  $('zoom').textContent = `${Math.round(100 / renderer.cam.zoom)}%`
}

let trialReset,cmfOpen=false,scopeIds=[]
function appearancePanel(box,selected,palette){
  const add=(parent,tag,text)=>{
    const el=document.createElement(tag)
    if(text!=null)el.textContent=text
    parent.append(el)
    return el
  }
  const panel=document.createElement('details')
  panel.open=cmfOpen
  add(panel,'summary',tr('外观与材料','Appearance & materials'))
  panel.ontoggle=()=>{if(panel.isConnected){cmfOpen=panel.open;renderer.render();if(!cmfOpen&&(trialReset||scopeIds.length>1)){trialReset?.();renderMaterialSwatches()}}}
  if(!selected){
    add(panel,'p',tr('点选模型或从结构列表选择零件','Pick a part or use the structure list.'))
    return panel
  }
  const params=activeCandidateFull.parameters,base=selected.cmf
  const options=renderer.partList.filter(p=>params.parts_spec.some(s=>s.id===p.id)||params.part_patches?.[p.id]?.shape)
  if(!options.includes(selected)){
    add(panel,'p',tr('连接件由宿主处理','Ask the host to edit generated hardware.'))
    return panel
  }
  const info=add(panel,'p'),scope=add(panel,'div')
  const targets=new Set([selected.id])
  const controls=[]
  const button=(parent,text,handler)=>{
    const b=add(parent,'button',text)
    b.type='button';b.onclick=handler;return b
  }
  const field=(parent,text,type,value)=>{
    const el=add(add(parent,'label',text),'input')
    el.type=type;el.value=value;return el
  }
  const group=options.filter(p=>base.role&&base.role!=='PART'&&p.cmf.role===base.role)
  const list=add(panel,'div');list.className='choices'
  for(const p of options){
    const check=field(list,p.id,'checkbox',p.id)
    check.checked=p===selected;check.disabled=p===selected
    controls.push(check)
    check.onchange=()=>{check.checked?targets.add(p.id):targets.delete(p.id);describe();preview()}
  }
  if(group.length>1)button(scope,tr('同角色','Same role')+' · '+group.length,()=>{
    for(const c of controls)if(!c.checked&&group.some(p=>p.id===c.value))c.click()
  })
  const describe=()=>{
    scopeIds=[...targets]
    $('selChip').textContent=targets.size>1?targets.size+tr(' 个零件',' parts'):selectedFeatureCtx?.feature_id?selected.id+'::'+selectedFeatureCtx.feature_id:selected.id
    $('selChip').title=scopeIds.join(', ')
    const mixed=options.some(p=>targets.has(p.id)&&['material_id','color_hex','finish','roughness','metalness'].some(k=>p.cmf[k]!==base[k]))
    const explicit=params.part_patches?.[selected.id]?.material_id??params.parts_spec.find(p=>p.id===selected.id)?.material_id
    info.textContent=[targets.size+tr(' 件',targets.size===1?' part':' parts'),mixed?tr('混合','Mixed'):base.material_id,
      explicit?tr('零件指定','Part override'):tr('继承','Inherited'),base.thickness_mm?base.thickness_mm+' mm':tr('规格未知','Spec unknown'),base.finish??'—'].join(' · ')
  }
  describe()
  const changes={},chips=add(panel,'div');chips.className='chips'
  const hex=field(panel,'HEX','text',base.color_hex),native=field(panel,tr('自定义','Custom'),'color',base.color_hex)
  const row=add(panel,'div');row.className='chips'
  const channels=['R','G','B'].map(k=>field(row,k,'number',''))
  for(const c of channels){c.min=0;c.max=255;c.style.width='54px'}
  const error=add(panel,'p');error.setAttribute('role','alert')
  const preview=()=>{
    if(!Object.keys(changes).length&&!menu.value)return
    const material=allMaterials.find(m=>m.id===menu.value)
    const before=Object.fromEntries(options.map(p=>[p.id,livingState.cmf_by_part[p.id]]))
    trialReset=()=>{trialReset=null;renderer.updateCmfOnly(before);if(dirty)queueSync()}
    renderer.updateCmfOnly(Object.fromEntries(options.map(({id})=>[id,targets.has(id)?{...(material??before[id]),...changes}:before[id]])))
    describe()
  }
  function color(value,write=true){
    if(!/^#[a-f0-9]{6}$/i.test(value)){error.textContent=tr('请输入六位 HEX','Use #RRGGBB');return}
    error.textContent=''
    hex.value=value.toUpperCase();native.value=value
    channels.forEach((c,i)=>c.value=parseInt(value.slice(1+i*2,3+i*2),16))
    if(write){changes.color_hex=hex.value;preview()}
  }
  color(base.color_hex,false)
  hex.oninput=()=>color(hex.value)
  native.oninput=()=>color(native.value)
  for(const c of channels)c.oninput=()=>{
    if(channels.some(c=>!c.value||!c.validity.valid)){error.textContent=tr('RGB 须为 0–255 整数','RGB must be integers 0–255');return}
    color('#'+channels.map(c=>(+c.value).toString(16).padStart(2,'0')).join(''))
  }
  for(const mat of palette){
    const b=button(chips,'',()=>color(mat.color_hex))
    b.style.backgroundColor=mat.color_hex;b.title=mat.color_hex;b.setAttribute('aria-label',mat.color_hex)
  }
  const advanced=add(panel,'details')
  add(advanced,'summary',tr('表面试样 · 仅视觉','Visual finish'))
  for(const [name,patch] of [['Matte',{roughness:.85}],['Gloss',{roughness:.15}],['Brushed',{surface_pattern:'brushed_metal',roughness:.38}],['Paint',{clearcoat:.4}],['Oil',{clearcoat:.16,roughness:.52}]]){
    button(advanced,tr(({Matte:'哑光',Gloss:'亮光',Brushed:'拉丝',Paint:'喷涂',Oil:'油饰'})[name],name),()=>{Object.assign(changes,patch);preview()})
  }
  for(const [key,label] of Object.entries({roughness:'粗糙度',metalness:'金属度',clearcoat:'清漆',clearcoat_roughness:'清漆粗糙度',grain_angle_deg:'纹向 °'})){
    const el=field(advanced,tr(label,key),'range','0')
    el.min=0;el.max=key==='grain_angle_deg'?360:1;el.step=key==='grain_angle_deg'?1:.01
    el.value=base[key]??(key==='roughness'?1:0)
    el.oninput=()=>{changes[key]=+el.value;preview()}
  }
  const physical=add(panel,'details')
  add(physical,'summary',tr('更换材料 · 须重新校核','Material change · recheck required'))
  const menu=add(physical,'select')
  menu.setAttribute('aria-label',tr('材料规格','Material specification'))
  add(menu,'option',tr('保留原材料','Keep material')).value=''
  for(const mat of allMaterials)add(menu,'option',[mat.id,mat.thickness_mm?mat.thickness_mm+' mm':tr('规格待核','Check spec'),mat.color_hex==='#aaaaaa'?tr('占位灰','Placeholder'):''].join(' ')).value=mat.id
  menu.onchange=()=>{if(!menu.value&&!Object.keys(changes).length)trialReset?.();else preview()}
  let basis
  const suggestions=livingState.cmf_options
  if(suggestions?.stale)add(panel,'p',tr('建议已过期，请由宿主重新比较','Suggestions expired. Ask the host to compare again.'))
  if(!referenceImages.length)add(panel,'p',tr('未附参考图，可手动调整','No reference attached. Edit manually.'))
  for(const item of suggestions?.options??[]){
    if(!item.part_ids.includes(selected.id))continue
    const prefix=item.image_sha256?tr('参考图 · ','Reference · '):tr('宿主建议 · ','Agent · ')
    button(panel,prefix+item.reason,()=>{
      basis=suggestions.basis
      targets.clear()
      for(const c of controls){c.checked=item.part_ids.includes(c.value);if(c.checked)targets.add(c.value)}
      menu.value=item.material_id??''
      for(const k of Object.keys(changes))delete changes[k]
      Object.assign(changes,item.cmf)
      if(changes.color_hex)color(changes.color_hex,false)
      describe();preview()
      showTip([item.source,item.subject,item.region,item.method,item.assumptions,item.preserve,item.verify].filter(Boolean).join(' · '),9000)
    })
  }
  const cancel=()=>{trialReset?.();renderMaterialSwatches()}
  const actions=add(panel,'div');actions.className='cmf-actions'
  button(actions,tr('取消','Cancel'),cancel)
  panel.onkeydown=e=>{if(e.key==='Escape'){cmfOpen=false;cancel()}}
  button(actions,tr('核对更改','Review changes'),()=>{
    if(error.textContent||(!menu.value&&!Object.keys(changes).length))return
    const ids=[...targets],source=viewed,mat=allMaterials.find(m=>m.id===menu.value)
    cancelTrial=cancel
    const warning=mat?tr('材料更换将使相关校核失效。须核对规格、连接及工艺，几何厚度不自动改变。','Recheck stock, interfaces and process. Thickness will not change automatically.'):''
    display(tr('核对草稿','Review draft'),[ids.length+' · '+ids.join(', '),JSON.stringify(changes),mat?base.material_id+' → '+mat.id+' '+(mat.thickness_mm??'?')+' mm':'',warning].join('\n'),
      [['取消',dismiss],[tr('应用到草稿','Apply to draft'),async()=>{
        if(source!==viewed)throw Error('STALE_DRAFT_CONFLICT')
        trialReset?.();cancelTrial=null
        progress('正在应用颜色')
        await applyEdit('local-edit',{local_op:{op:'set_appearance',target:ids.length===1?{part_id:ids[0]}:{part_ids:ids},cmf:changes,...(basis?{cmf_basis:basis}:{}),...(mat?{material_id:mat.id}:{})}})
        reviewing=false;dismiss();renderMaterialSwatches()
      },'primary']])
  }).className='primary'
  return panel
}
function renderMaterialSwatches() {
  scopeIds=[]
  trialReset?.()
  const box = q('.mat')
  box.innerHTML = ''
  if (!viewed || viewed.readOnly) return
  const colors = new Set()
  const palette = []
  for (const mat of allMaterials) {
    const color = mat.color_hex?.toLowerCase()
    if (!colors.has(color)) { colors.add(color); palette.push(mat) }
  }
  const selected=renderer?.partList[renderer.selectedIndex]
  const current=selected?.cmf
  const panel=appearancePanel(box,selected,palette)
  box.append(panel)
  const editable=selected&&activeCandidateFull
  if(!editable)return
  palette.slice(0,5).forEach(mat=>{
    const b=document.createElement('button')
    b.setAttribute('aria-label',mat.name)
    b.title=mat.name
    b.dataset.materialId=mat.id
    b.style.backgroundColor=mat.color_hex||'#8a929a'
    b.setAttribute('aria-pressed',String(current?.color_hex?.toLowerCase()===mat.color_hex?.toLowerCase()))
    b.onclick=()=>{
      if(!selected)return showTip('请先选择要修改的零件')
      if(!viewed||viewed.readOnly)return showTip('请返回当前设计')
      const source=viewed
      const {parts_spec,part_patches}=activeCandidateFull.parameters
      if(!parts_spec.some(p=>p.id===selected.id)&&!part_patches?.[selected.id])return showTip('连接件请通过宿主修改')
      renderer.previewColor({id:selected.id,color:mat.color_hex})
      cancelTrial=()=>renderer.previewColor(null)
      const apply=async()=>{
        if(viewed!==source||renderer.partList[renderer.selectedIndex]!==selected)throw Error('选区已变化')
        cancelTrial();cancelTrial=null
        progress('正在应用颜色')
        const t=performance.now()
        await applyEdit('local-edit',{local_op:{op:'set_appearance',target:{part_id:selected.id},color_hex:mat.color_hex}})
        lastTimingTelemetry.last_appearance_ms=performance.now()-t
        reviewing=false;dismiss()
        showTip('已更新所选件颜色，未更换物理材料')
      }
      display('试色 · '+selected.id,mat.color_hex+'　仅改变所选件颜色。保留材料和表面参数。更换物理材料需由宿主重新校核。',[['取消',dismiss],['应用到所选件',apply,'primary']])
    }
    box.append(b)
  })
}

function assemblyLines(a){
  const lines=[tr('装配','Assembly')+' '+(a?.status??'UNVERIFIED')]
  if(!a)return lines
  lines.push(tr('未验证接口','Unchecked interfaces')+' '+a.unchecked_interfaces)
  for(const r of a.relations??[]){
    const axis=r.axes?.map(a=>a.point_mm.join(',')+' / '+a.direction.join(',')).join(' ↔ ')
    lines.push([r.parts.join(' ↔ '),r.status,r.reason,axis,
      r.offset_mm==null?'':tr('轴偏差 ','Axis offset ')+r.offset_mm+' mm',
      tr('接触 ','Contact ')+r.contact_mm2+' mm²'].filter(Boolean).join(' · '))
  }
  return lines
}
function updateHeader() {
  const name = viewed?.name || 'Image2Product'
  $('productName').textContent = name
  $('productName').title = name
  $('rev').textContent = !viewed ? '未预览' : viewed.previewCandidateId ? tr('候选预览','Preview') : viewed.draft ? tr('草稿','Draft') : 'R' + viewed.revision
  $('undo').disabled = !viewed || historyCursor >= revisionHistory.length - 1
  $('redo').disabled = historyCursor <= 0
  $('cmd').disabled = $('go').disabled = !viewed || viewed.readOnly
  $('review').hidden=!viewed?.draft||viewed.readOnly
  $('review').textContent=tr('预览','Review')
  $('cmd').placeholder = viewed?.readOnly ? tr('预览只读，请先返回当前设计','Read-only. Return to the active draft.') : tr('记录修改请求，交给宿主 Agent 处理','Send an edit request to your agent')
  document.title = name === 'Image2Product' ? name : `${name} · Image2Product`
}

async function loadProject(projectId, { revisionSha = null, previewCandidateId = null, liveDraft = false,background=false } = {}) {
  if (!projectId) return
  if(currentProjectId!==projectId||revisionSha||previewCandidateId){
    cancelAnimationFrame(expFrame);explodeGoal=0;$('collapse').hidden=true;renderer?.setExplode(0)
  }
  if(currentProjectId!==projectId){disconnect();selectionLost=false}
  const epoch = ++loadingEpoch
  // Never carry a hit or an array index across meshes, even when their IDs match.
  viewed = null
  selectedFeatureCtx = null
  pressPt = null
  livingState = activeCandidateFull = null
  featuresByPart = {}
  referenceImages = []
  revisionHistory = []
  historyCursor = -1
  currentProjectId = projectId
  hideMenu()
  if(!background)renderer?.setMeshData({})
  updateSelectionChip()
  updateHeader()
  renderMaterialSwatches()
  if (currentPanel) $('panel').hidden = true
  const stRes = await apiPost('state', { project_id: projectId })
  if (epoch !== loadingEpoch) return
  if (!revisionSha && !previewCandidateId && stRes.pending_limits) {
    const review=stRes.pending_limits
    const summary=review.changes.map(c=>`${c.key}  ${c.previous_mm??'未设'} → ${c.proposed_mm} mm  (${c.quote})`)
    const affected=review.affected.map(c=>`${c.id}  ${c.dimensions_mm.join(' × ')} mm ${c.exceeds_limit?'需调整尺寸':''}`)
    const decideLimit=async accept=>{
      if(epoch!==loadingEpoch)throw Error('视图已改变')
      progress('正在核对上限')
      await apiPost('review-limits',{project_id:projectId,review_id:review.id,accept})
      reviewing=false;dismiss()
      return loadProject(projectId)
    }
    display('确认修改尺寸上限？',['上限变更将作废旧预览，保留已提交版本。',...summary,...affected].join('\n'),
      [['稍后',()=>{dismiss();showTip('请刷新后处理上限变更')}],['保留原上限',()=>decideLimit(false)],['确认变更',()=>decideLimit(true),'primary']])
    return
  }
  subscribe(stRes.subscription)
  livingState = stRes.state
  activeCandidateFull = stRes.active_candidate_full
  revisionHistory = stRes.history || []
  referenceImages = stRes.reference_images || []
  allMaterials = stRes.materials || []

  const head = livingState.current_revision
  const useDraftMesh = !revisionSha && !previewCandidateId && activeCandidateFull &&
    (liveDraft || activeCandidateFull.last_local_failure?.blocking || activeCandidateFull.status !== 'COMMITTED' || activeCandidateFull.committed_revision_sha256 !== head?.revision_sha256)
  const candidateId = previewCandidateId || (useDraftMesh && activeCandidateFull.candidate_id)
  const pin = revisionSha || head?.revision_sha256
  if (renderer && (pin || candidateId)) {
    const mesh = await apiPost('mesh', {
      project_id: projectId,
      ...(candidateId ? { candidate_id: candidateId, preview_candidate: !!previewCandidateId, live_draft: !!useDraftMesh }
                      : { revision_sha256: pin })
    })
    if (epoch !== loadingEpoch) return
    const sameDraft = mesh.candidate_id === activeCandidateFull?.candidate_id &&
      mesh.draft_seq === stRes.draft_seq && mesh.draft_digest === stRes.draft_digest
    if (candidateId ? mesh.candidate_id !== candidateId || mesh.revision !== head.revision ||
        mesh.revision_sha256 !== (head.revision_sha256 ?? '') || (useDraftMesh && !sameDraft)
      : mesh.revision_sha256 !== pin) throw Error('设计已变化，请刷新模型')
    const partIds = Object.keys(mesh.cmf_by_part ?? {})
    try {
      renderer.setMeshData({
        trisByPart: mesh.meshes, frames:mesh.frames,cmfByPart: mesh.cmf_by_part,
        boundsMm: mesh.bounds_mm, bodyEnvelopeMm: mesh.body_envelope_mm
      })
      renderer.assertRendered(partIds)
    } catch (err) {
      renderer.setMeshData({})
      throw err
    }
    featuresByPart = mesh.features_by_part || {}
    referenceImages = mesh.references ?? []
    viewed = {
      meshKey:stRes.mesh_key,previewCandidateId, candidateId: mesh.candidate_id, partIds, pin, revision: mesh.revision,
      review:mesh.visual_review,geometry:mesh.geometry_status,assembly:mesh.assembly,engineering:mesh.engineering_checks,stale:mesh.checks_stale,
      name: previewCandidateId || mesh.display_name || mesh.candidate_id,
      bodyEnvelope: mesh.body_envelope_mm,
      draft: !!candidateId, readOnly: !!(previewCandidateId || revisionSha || !sameDraft),
      stamp: {
        expected_revision: mesh.revision, expected_revision_sha256: mesh.revision_sha256,
        expected_draft_seq: mesh.draft_seq, expected_draft_digest: mesh.draft_digest
      }
    }
    if (!candidateId) historyCursor = revisionHistory.findIndex(row => row.sha256 === pin)
    updateHeader()
    if(viewed.draft&&!viewed.readOnly&&livingState.pending_decisions?.some(d=>d.preview_sha256===activeCandidateFull.pending_proposal?.preview_sha256))$('rev').textContent=tr('待确认','Pending')
    renderMaterialSwatches()
    updateZoomLabel()
  }
  if (currentPanel) showPanel(currentPanel)
  if(dirty)queueSync()
}

function makeMenuItem(target, label, fn, ic = null, active = false) {
  const b = document.createElement('button')
  b.className = 'item' + (active ? ' on' : '')
  if (ic) b.innerHTML = icon(ic)
  b.append(document.createTextNode(labelFor(label)))
  b.onclick = async () => {
    hideMenu()
    try { await fn() } catch (err) { showTip(err.message, 6000) }
  }
  target.append(b)
  return b
}

function openMenu(anchor, fill) {
  const m = $('menu')
  const same = !m.hidden && m.dataset.id === anchor.id
  hideMenu()
  if (same) return
  m.dataset.id = anchor.id
  m.innerHTML = ''
  fill(m)
  m.hidden = false
  const r = anchor.getBoundingClientRect()
  m.style.left = `${Math.max(10, Math.min(innerWidth - m.offsetWidth - 10, anchor.id === 'export' ? r.right - m.offsetWidth : r.left))}px`
  m.style.top = anchor.id === 'view' ? 'auto' : `${r.bottom + 10}px`
  m.style.bottom = anchor.id === 'view' ? `${innerHeight - r.top + 9}px` : 'auto'
}

function showPanel(kind) {
  currentPanel = kind
  const panel = $('panel')
  panel.hidden = false
  hideMenu()
  all('.tools button:not(#dimsToggle)').forEach(b => b.classList.toggle('on', b.id === kind))
  if (renderer) renderer.setPanelOpen(true)

  const titles = {
    edit: '参数与工程状态',
    structure: '零件结构与拆解',
    light: '场景光照',
    ref: '项目参考图'
  }
  panel.innerHTML = `<h3>${titles[kind]}<button id="closePanel" class="close" aria-label="关闭">${icon('close')}</button></h3><div id="inner"></div>`
  $('closePanel').onclick = closePanel
  const root = $('inner')

  if (kind === 'edit') {
    if (!viewed) {
      root.textContent = '请先载入三维预览'
      return
    }
    const dims = renderer.bounds.size.join(' × ') + ' mm'
    const bodyEnv = viewed.bodyEnvelope
    if (viewed.readOnly) {
      root.textContent = `${ $('rev').textContent } · 只读 · 整体包络 ${dims}`
      const checks=viewed.engineering??[]
      panelLine(root,'p',`${viewed.candidateId} · #${viewed.stamp.expected_draft_seq} · ${viewed.stamp.expected_draft_digest}`)
      panelLine(root,'p',`几何 ${viewed.geometry??'未检查'} · 工程 ${!checks.length?'未检查':viewed.stale?'已过期':checks.length+' 项'}`)
      for(const msg of assemblyLines(viewed.assembly))panelLine(root,'p',msg)
      for (const check of checks) {
        panelLine(root,'p',[check.target,check.check_id,check.status].join(' · '))
        if (check.note) panelLine(root,'small',check.note)
        if (check.declared_connections!=null) panelLine(root,'small',`已检查连接 ${check.checked_connections} / ${check.declared_connections}`)
        for (const failure of check.failures??[]) panelLine(root,'p',`${failure.target} · ${failure.metric} · ${failure.status}`)
        for (const [id,value] of Object.entries(check.load_cases??{}))
          panelLine(root,'p',`${id} · ${value.status} · ${value.min_edge_mm} mm`)
      }
      reviewPanel(root)
      return
    }
    const comp = livingState?.completion_state?.label || 'In Progress'
    const numericParams = Object.entries(activeCandidateFull?.parameters ?? {})
      .filter(([k,v])=>Number.isFinite(v) && (/_(mm|scale)$/.test(k)))

    root.innerHTML = `
      <small>模型包络 (W × D × H) · 非实物测量</small>
      <p style="font-weight:600;margin-top:2px">${dims}</p>
      ${bodyEnv ? `<small>主体包络 (不含突出件): ${bodyEnv.join(' × ')} mm</small><br>` : ''}
      <small>状态: ${comp} · ${$('rev').textContent}</small>
      <hr>
      <div id="paramFields"></div>
      <button id="applyParams" class="dark apply-btn">应用并重建几何</button>
      <hr>
      <small>工程验证: 几何 ${livingState?.verification_status?.active_candidate_geometry ?? '-'} · 工程 ${livingState?.verification_status?.active_candidate_engineering ?? '-'}</small>
    `
    for(const msg of assemblyLines(activeCandidateFull?.geometry_check?.assembly))panelLine(root,'p',msg)
    reviewPanel(root)
    for(const e of (activeCandidateFull?.edit_log??[]).filter(x=>!x.undone&&x.op==='set_appearance').reverse()){
      makeMenuItem(root,'撤销改色 · '+(e.target.part_ids?.join(', ')??e.target.part_id)+' · '+e.op_id,async()=>{
        await applyEdit('local-edit',{local_op:{op:'selective_undo',target_op_id:e.op_id}})
      })
    }
    const pf = $('paramFields')
    if (!numericParams.length) {
      pf.innerHTML = '<small>当前为特征驱动自定义产品，下方可记录选区和请求，请由宿主 Agent 处理。</small>'
      $('applyParams').hidden = true
    } else {
      for (const [k, v] of numericParams) {
        const lbl = document.createElement('label')
        const title=document.createElement('span')
        title.textContent=k
        const input=document.createElement('input')
        input.type='number'
        input.step='any'
        input.dataset.key=k
        input.dataset.initial=String(v)
        input.value=v
        lbl.append(title,input,k.endsWith('_mm')?' mm':' ×')
        pf.append(lbl)
      }
      $('applyParams').onclick = async () => {
        if (busy) return
        const changes = {}
        pf.querySelectorAll('input[data-key]').forEach(inp => {
          const val = Number(inp.value)
          if (Number.isFinite(val)&&val!==Number(inp.dataset.initial)) changes[inp.dataset.key] = val
        })
        if(!Object.keys(changes).length)return showTip('参数未变化')
        busy = true
        showTip('正在通过 OCCT WASM 重建草稿…', 10000)
        try {
          await applyEdit('update-param', { changes })
          showTip("已更新草稿，请在导出菜单确认提交")
        } catch (err) {
          problem(err)
        } finally {
          busy = false
        }
      }
    }
  } else if (kind === 'structure') {
    const parts = renderer ? renderer.partList : []
    root.innerHTML = `
      <small>${parts.length} 个显示件 · 几何 ${viewed?.geometry??'未验证'}</small>
      <label for="explodeChk">拆解视图<input type="checkbox" id="explodeChk" ${explodeGoal ? 'checked' : ''}></label>
      <div id="list"></div>
      <small>点击零件高亮并绑定自然语言修改上下文</small>
    `
    $('explodeChk').onchange = e => {
      if(renderer.dimsOn){e.target.checked=false;return showTip('请先退出尺寸标注')}
      animateExplode(e.target.checked ? 1 : 0)
    }
    const listEl = $('list')
    parts.forEach((p, idx) => {
      const b = makeMenuItem(listEl, p.id, () => selectPart(idx), null, idx === renderer.selectedIndex)
      const sz = document.createElement('small')
      sz.textContent = p.size.join('×')
      b.append(sz)
    })
  } else if (kind === 'light') {
    const envs = renderer ? renderer.envNames : ['摄影棚', '室内漫射', '阴天自然光']
    envs.forEach((name, idx) => {
      makeMenuItem(root, name, () => {
        renderer.setEnv(idx)
        showPanel('light')
        showTip(`光照环境 · ${name}`)
      }, renderer && renderer.envIndex === idx ? 'check' : 'sun', renderer && renderer.envIndex === idx)
    })
  } else if (kind === 'ref') {
    if (referenceImages.length > 0) {
      const picker=document.createElement('select')
      picker.setAttribute('aria-label','参考图 / Reference')
      picker.style.maxWidth='100%'
      referenceImages.forEach((m,i)=>picker.add(new Option((i+1)+' · '+(m.original_name??m.sha256.slice(0,12)),i)))
      picker.hidden=referenceImages.length===1
      root.append(picker)
      const details=document.createElement('div')
      root.append(details)
      picker.onchange=()=>{
        const ref=referenceImages[picker.selectedIndex]
        const img=document.createElement('img')
        img.style.width='100%'
        img.alt='参考图不可用 / Reference unavailable'
        img.src=`./reference-image/${encodeURIComponent(currentProjectId)}/${encodeURIComponent(ref.stored_name)}`
        details.replaceChildren(img)
        panelLine(details,'small','SHA-256 · '+ref.sha256.slice(0,16))
        reviewPanel(details,ref.sha256)
      }
      picker.onchange()
    } else {
      root.innerHTML = '<small>当前项目未附加原始参考图片。</small>'
    }
  }
}

function panelLine(root,tag,text) {
  const el=document.createElement(tag)
  el.textContent=text
  el.style.overflowWrap='anywhere'
  root.append(el)
}

function reviewPanel(root,sha) {
  if (!referenceImages.length) return
  const review=viewed?.review
  const labels={HOST_REVIEWED:'宿主已复核 / Host reviewed',HOST_REVIEW_WITH_GAPS:'有差异 / Open findings',
    STALE:'已过期，请重新对照 / Stale',MATCH:'吻合',DEVIATION:'偏差',UNMODELED:'未建模',UNCERTAIN:'不确定'}
  root.append(document.createElement('hr'))
  panelLine(root,'strong',labels[review?.status]??'视觉未复核 / Not reviewed')
  if (review?.findings) panelLine(root,'p',`共 ${review.findings.length} 项 · 待处理 ${review.open} 项`)
  else if (review?.next==='OBSERVE_REFERENCES') panelLine(root,'p','请让宿主查看原图并记录特征。')
  else panelLine(root,'p','请让宿主对照原图和当前草稿的两个整机视角。')
  const rows=(review?.findings??[]).toSorted((a,b)=>Number(a.status==='MATCH')-Number(b.status==='MATCH'))
  for (const row of rows) {
    if (sha && row.image_sha256!==sha) continue
    const item=document.createElement('details')
    item.open=row.status!=='MATCH'
    item.className='finding'
    panelLine(item,'summary',[labels[row.status],row.target,row.feature||row.field].filter(Boolean).join(' · '))
    panelLine(item,'small',typeof row.observed==='string'?row.observed:JSON.stringify(row.observed))
    panelLine(item,'p',row.difference+' → '+row.action)
    if(row.part_ids.length) panelLine(item,'small',row.part_ids.join(', '))
    root.append(item)
  }
}

function selectPart(idx) {
  if (!renderer) return
  selectedFeatureCtx=null
  renderer.setSelectedFeature(null)
  renderer.setSelectedIndex(renderer.selectedIndex === idx ? -1 : idx)
  updateSelectionChip()
  renderMaterialSwatches()
  if (currentPanel === 'structure') showPanel('structure')
}

$('collapse').onclick=()=>animateExplode(0)
function toggleDims() {
  if(explodeGoal||renderer?.explode>0)return showTip('请先收拢后查看装配尺寸')
  if (!renderer) return
  const next = !renderer.dimsOn
  renderer.setDimsOn(next)
  if (next) closePanel()
  $('dimsToggle').classList.toggle('on', next)
  $('dimsToggle').setAttribute('aria-pressed', String(next))
}

function toggleSolo() {
  hideMenu()
  closePanel()
  document.body.classList.toggle('solo')
  if (renderer) renderer.render()
}

// Header dropdown: Revisions + Candidates + Projects
$('title').onclick = () => openMenu($('title'), m => {
  const latest=livingState?.workspace_messages?.at(-1)
  if(latest)makeMenuItem(m,tr('最近请求','Latest request'),()=>showTip(requestStatus(latest),7000))
  makeMenuItem(m,tr('English','中文'),()=>{sessionStorage.setItem('language',tr('en','zh'));location.reload()})
  if (revisionHistory.length) {
    revisionHistory.forEach((r, i) => {
      makeMenuItem(m, `R${r.revision}  ${r.sha256.slice(0, 8)}`, async () => {
        await loadProject(currentProjectId, { revisionSha: r.sha256 })
        showTip(`查看历史版本 R${r.revision}`)
      }, i === historyCursor ? 'check' : null, i === historyCursor)
    })
  }
  const cands = livingState?.candidates_summary ?? []
  if (!viewed || viewed.readOnly) makeMenuItem(m, tr('返回当前设计','Back to active design'), () => loadProject(currentProjectId))
  if (viewed?.previewCandidateId) {
    const preview=viewed
    const project_id=currentProjectId
    makeMenuItem(m,'选用候选 '+preview.previewCandidateId,async()=>{
      if (viewed!==preview || currentProjectId!==project_id) return
      renderer.assertRendered(preview.partIds)
      await apiPost('select-candidate',{project_id,candidate_id:preview.previewCandidateId,
        previous_candidate_id:livingState.active_candidate?.candidate_id??null,...preview.stamp})
      if (viewed === preview) await loadProject(project_id)
    })
  }
  if (cands.length > 1 || (cands.length && !livingState.active_candidate)) {
    m.insertAdjacentHTML('beforeend', '<hr>')
    cands.forEach(c => {
      makeMenuItem(m, `候选: ${c.candidate_id}`, async () => {
        showTip(`正在加载候选 ${c.candidate_id} 三维几何…`, 6000)
        await loadProject(currentProjectId, { previewCandidateId: c.candidate_id })
        showTip(`预览候选 ${c.candidate_id}（未覆盖正式 Revision）`)
      }, c.candidate_id === livingState.active_candidate?.candidate_id ? 'check' : 'layers')
    })
  }
  if (projects.length > 1) {
    m.insertAdjacentHTML('beforeend', '<hr>')
    projects.forEach(p => {
      makeMenuItem(m, `项目: ${p.brief.slice(0, 18)}`, () => loadProject(p.project_id), p.project_id === currentProjectId ? 'check' : 'box')
    })
  }
})

// Undo / Redo across real immutable Revision History
function showRevision(index) {
  const row = revisionHistory[index]
  if (row) loadProject(currentProjectId, { revisionSha: row.sha256 }).catch(err => showTip(err.message, 6000))
}
$('undo').onclick = () => showRevision(historyCursor + 1)
$('redo').onclick = () => showRevision(historyCursor - 1)

let reviewing=false, returnTo, cancelTrial
const dialog=$('decision')
function dismiss(){
  if(reviewing)return
  cancelTrial?.()
  cancelTrial=null
  dialog.close()
  if(dirty)queueSync()
  if(returnTo?.isConnected)returnTo.focus()
}
dialog.oncancel=e=>{e.preventDefault();dismiss()}
function display(title,detail,actions=[],reason=false){
  dialog.classList.toggle('trial',!!cancelTrial)
  $('decisionTitle').textContent=labelFor(title)
  $('decisionText').textContent=labelFor(detail)
  $('reason').hidden=!reason
  const box=$('decisionActions')
  box.replaceChildren()
  for(const [label,action,style] of actions){
    const b=document.createElement('button')
    b.textContent=labelFor(label)
    b.className=style??''
    b.onclick=async()=>{
      if(reviewing)return
      try{await action()}catch(err){problem(err)}
    }
    box.append(b)
  }
  if(!dialog.open){
    returnTo=document.activeElement?.closest('#menu')?$('export'):document.activeElement
    dialog.showModal()
  }
  box.firstElementChild?.focus()
}
function problem(error){
  reviewing=false
  $('rev').textContent='需要处理'
  display('需要处理',(error.message==='STALE_DRAFT_CONFLICT'?tr('草稿已在其他窗口或宿主中改变，请重新读取后核对。','The draft changed elsewhere. Read it again before continuing.')+' · ':'')+(error.message||String(error)),[['关闭',dismiss],['重新读取设计',async()=>{
    await loadProject(currentProjectId)
    if(!$('decisionText').textContent.startsWith('上限变更'))dismiss()
  },'primary'],['重新加载页面',()=>location.reload()]])
}
function progress(text){
  reviewing=true
  $('rev').textContent=text
  display(text,'请稍候。完成前无需再次点击。')
}
$('review').onclick=()=>confirmDraft().catch(problem)
async function confirmDraft(){
  if(reviewing)return
  if(!viewed?.draft||viewed.readOnly)throw Error('请刷新当前草稿')
  const source=viewed, project_id=currentProjectId
  const { stamp, candidateId:candidate_id,partIds }=source
  const base={project_id,candidate_id,...stamp}
  const valid=()=>{
    if(source!==viewed||currentProjectId!==project_id)throw Error('视图已改变，请重新核对')
    renderer.assertRendered(partIds)
  }
  valid()
  const failure=activeCandidateFull.last_local_failure
  if(failure?.blocking){
    display('先处理失败的修改',[failure.op,failure.target?.part_id,failure.reason||failure.error,'放弃仅清除本次失败请求，不会保存设计。'].filter(Boolean).join('\n'),
      [['稍后',dismiss],['放弃失败的修改',async()=>{
        valid()
        progress('正在核对')
        await apiPost('discard-failure',{...base,discard_failure_request_id:failure.request_id})
        await loadProject(project_id,{liveDraft:true})
        reviewing=false
        display('已处理','请重新打开预览，核对剩余修改。',[['返回',dismiss]])
      },'reject']])
    return
  }
  progress('正在核对草稿')
  const preview=await apiPost('preview-draft',base)
  valid()
  if(preview.candidate_id!==candidate_id)throw Error('候选已改变')
  renderer.assertRendered(preview.part_ids)
  if(!Array.isArray(preview.bounds_mm)||preview.bounds_mm.length!==3||
    !preview.bounds_mm.every((v,i)=>Number.isFinite(v)&&Math.abs(v-renderer.bounds.size[i])<=1e-5))
    throw Error('预览和 STEP 复核的整体包络不一致，请刷新模型')
  const decision={...base,preview_sha256:preview.preview_sha256,decision_id:preview.decision_id}
  const changes=preview.changes?.parts??[]
  const failures=preview.dfm_failures??[]
  const text=[candidate_id+' · 草稿 '+stamp.expected_draft_seq+' · '+stamp.expected_draft_digest,
    preview.bounds_mm.join(' × ')+' mm　'+preview.part_ids.length+' 件',
    tr('闭合实体 ','Closed solids ')+preview.solid_status,
    ...assemblyLines(preview.assembly),
    tr('外观变更 ','Appearance changes ')+(preview.changes?.appearance?.length??0),
    ...(preview.changes?.appearance??[]).slice(0,8).map(({id,before,after})=>id+' · '+['color_hex','roughness','metalness','material_id','finish'].filter(k=>before[k]!==after[k]).map(k=>k+' '+(before[k]??'—')+' → '+(after[k]??'—')).join(' · ')),
    tr('几何变更件 ','Geometry changes ')+changes.length+'　'+changes.slice(0,6).join('、')+(changes.length>6?'…':''),
    ...(activeCandidateFull.edit_log??[]).filter(e=>!e.undone).slice(-2).map(e=>e.summary),
    '工程校核 '+(preview.engineering_status??'未完成'),
    ...(failures.length?['制造检查失败 '+failures.length+' 项',...failures.slice(0,5).map(f=>f.part_id+' · '+f.check_id)]:[]),
    '预览 '+preview.preview_sha256.slice(0,16),tr('仅保存设计，不授权生产。','Save design only. No production authorization.')].filter(Boolean).join('\n')
  async function decide(approve){
    valid()
    const selected=renderer.partList[renderer.selectedIndex]
    const reason=$('reason').value
    progress(approve?'正在保存':'正在记录反馈')
    let error
    try{
      await apiPost(approve?'commit-draft':'reject-draft',approve?{...decision,confirmed:true}:
        {...decision,reason,selection_context:selected?{part_id:selected.id,feature_id:selectedFeatureCtx?.feature_id}:null})
    }catch(e){error=e}
    if(source!==viewed||project_id!==currentProjectId)throw Error('视图已改变，请核对原项目')
    try{await loadProject(project_id)}catch(e){throw Error([error?.message,e.message,'请回读状态，勿重复提交'].filter(Boolean).join(' · '))}
    const receipt=(approve?livingState?.decision_records:livingState?.decision_feedback)?.find(r=>
      (r.decision_ref??r.decision_id)===decision.decision_id && r.preview_sha256===preview.preview_sha256)
    if(!receipt)throw error??Error('结果尚未核实，请刷新')
    reviewing=false
    const status=approve?'已保存 R'+receipt.revision:'已明确拒绝'
    $('rev').textContent=status
    display(status,approve?'设计版本已核实。未授权生产。':receipt.reason||'未提供原因',[['完成',dismiss]])
  }
  reviewing=false
  $('rev').textContent=tr('待确认','Pending')
  $('reason').value=''
  const present=()=>display(tr('待确认 · R','Pending · R')+(stamp.expected_revision+1),text,[
    ['稍后',dismiss],['拒绝并反馈',()=>display('明确拒绝本次预览','原因可留空。拒绝后将保留草稿。',[['返回',present],['确认拒绝',()=>decide(false),'reject']],true),'reject'],
    ['确认保存为设计版本',()=>decide(true),'primary']])
  present()
}

// Export dropdown: Real PDF Package, STEP, GLB, PNG, BOM CSV
$('export').onclick = () => openMenu($('export'), m => {
  if (!currentProjectId) return
  if (!viewed) return
  if (viewed.readOnly) makeMenuItem(m, '返回当前设计', () => loadProject(currentProjectId))
  if (viewed.draft) {
    if(revisionHistory.length) makeMenuItem(m,'另有草稿 · 查看并下载 R'+revisionHistory[0].revision,()=>loadProject(currentProjectId,{revisionSha:revisionHistory[0].sha256}))
    if (!viewed.readOnly) makeMenuItem(m, '预览并确认提交草稿', () => confirmDraft().catch(problem))
    return
  }
  if(activeCandidateFull&&activeCandidateFull.status!=='COMMITTED')
    makeMenuItem(m,'另有未保存的草稿 · 仅导出 R'+viewed.revision,()=>loadProject(currentProjectId,{liveDraft:true}))
  const suffix = '?revision=' + encodeURIComponent(viewed.pin)
  const target='R'+viewed.revision+' · '
  const download=(kind,id)=>window.open('./download/'+encodeURIComponent(currentProjectId)+'/'+kind+suffix+(id?'&part='+encodeURIComponent(id):''),'_blank')
  for(const [kind,label] of Object.entries({pdf:'详细制作 PDF · 评审用',step:'STEP 工程实体',glb:'GLB 三维模型','3mf':'3MF 装配 · mm',stl:'二进制 STL · 逐件 / mm',csv:'零件清单 CSV'}))
    makeMenuItem(m,target+labelFor(label),()=>download(kind),'download')
  const selected=renderer?.partList[renderer.selectedIndex]?.id
  if(selected)makeMenuItem(m,target+selected+' · STL / mm',()=>download('stl',selected),'download')
  m.insertAdjacentHTML('beforeend', '<hr>')
  makeMenuItem(m, '导出当前视图 PNG', () => {
    if (!renderer) return
    const revision = viewed.revision
    renderer.captureSnapshotCanvas().toBlob(blob => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `image2product-R${revision}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    })
  }, 'photo')
})

// Left floating icon rail
for (const id of ['edit', 'structure', 'light', 'ref']) {
  $(id).onclick = () => {
    if (currentPanel === id) closePanel()
    else showPanel(id)
  }
}
$('dimsToggle').onclick = toggleDims

// Footer view, zoom, focus mode
$('view').onclick = () => openMenu($('view'), m => {
  Object.entries(CAMERA_VIEWS).forEach(([k, v]) => {
    makeMenuItem(m, v.label, () => animateView(k), $('viewName').textContent === v.label ? 'check' : 'box')
  })
  m.insertAdjacentHTML('beforeend', '<hr>')
  makeMenuItem(m, spinFrame ? '停止环绕' : '自动环绕', toggleAutoOrbit, spinFrame ? 'pause' : 'play')
})
$('minus').onclick = () => { if (renderer) { renderer.cam.zoom = Math.min(2.4, renderer.cam.zoom * 1.15); renderer.render(); updateZoomLabel() } }
$('plus').onclick = () => { if (renderer) { renderer.cam.zoom = Math.max(0.34, renderer.cam.zoom / 1.15); renderer.render(); updateZoomLabel() } }
$('zoom').onclick = () => { if (renderer) { renderer.cam.zoom = 1.0; renderer.render(); updateZoomLabel() } }
$('full').onclick = toggleSolo
$('exit').onclick = toggleSolo

function selectionVersion() {
  const stamp = viewed?.stamp
  return {
    candidate_id: viewed?.candidateId, draft_seq: stamp?.expected_draft_seq,
    draft_digest: stamp?.expected_draft_digest, revision: stamp?.expected_revision, revision_sha256: stamp?.expected_revision_sha256
  }
}

const retries=new Map()
function requestStatus(item){
  const id=item.request_id
  const op=activeCandidateFull?.edit_log?.find(e=>e.request_id===id)
  const c=item.selection_context
  const stale=c?.candidate_id!==viewed?.candidateId||c?.draft_digest!==viewed?.stamp?.expected_draft_digest
  const status={RECEIVED:tr('已接收','Received'),PROCESSING:tr('处理中','Processing'),DONE:tr('已处理','Done'),FAILED:tr('处理失败','Failed'),AWAITING_CONFIRMATION:tr('待确认','Pending confirmation')}
  const msg=op?tr('已应用','Applied')+' '+op.op_id:stale?tr('草稿已变化，请重新核对选区','Draft changed. Check selection'):status[item.status]??tr('已保存，等待宿主读取','Saved, waiting for agent')
  return msg+' · '+id
}
// Save an annotated request for the host agent.
$('cmdForm').onsubmit = async e => {
  e.preventDefault()
  const text = $('cmd').value.trim()
  if (!text || !viewed || viewed.readOnly) return
  if(selectionLost)return showTip(tr('请重新选择目标','Select the target again'))
  const part = renderer.partList[renderer.selectedIndex]
  const hit = selectedFeatureCtx
  const ctx = {...selectionVersion(),project_id:currentProjectId,scope:part?'part':'product'}
  if (hit && (hit.part_id !== part?.id || !['PART_ONLY', 'RESOLVED'].includes(hit.status) ||
      Object.keys(selectionVersion()).some(k => hit[k] !== ctx[k]) ||
      (hit.status === 'RESOLVED' && (hit.feature_id !== hit.feature?.feature_id ||
        !featuresByPart[part.id]?.features?.includes(hit.feature))))) {
    return showTip('选区不明确或已变化，请重新选择目标')
  }
  if(part&&scopeIds.length>1){
    if(!scopeIds.includes(part.id))return showTip(tr('请核对选区','Check your selection'))
    ctx.part_ids=[...scopeIds];ctx.scope='parts'
  }else if (part) ctx.part_id = part.id
  if (hit&&!ctx.part_ids) {
    ctx.status=hit.status
    ctx.feature_id = hit.feature_id
    ctx.face_frame = hit.face_frame
    ctx.hit_world_mm = hit.hit_model_mm
    ctx.hit_display_mm = hit.hit_world_mm
    ctx.hit_model_mm = hit.hit_model_mm
    ctx.hit_normal = hit.hit_normal
  }
  if($('go').disabled)return
  $('go').disabled=true
  const payload={project_id:currentProjectId,message:text,selection_context:ctx}
  const key=JSON.stringify(payload)
  if(!retries.has(key))retries.set(key,crypto.randomUUID())
  $('cmd').blur()
  showTip('正在记录请求…', 3000)
  try {
    const receipt=await apiPost('chat',{...payload,request_id:retries.get(key)})
    retries.delete(key)
    if(currentProjectId!==payload.project_id)return
    if ($('cmd').value.trim() === text) $('cmd').value = ''
    showTip(tr('已保存，等待宿主读取。回到宿主说“处理最新请求” ','Saved. Ask the agent to process the latest request. ')+(receipt.selection_context?.part_ids?.join(', ')??receipt.selection_context?.part_id??tr('整件','Whole design'))+' · '+receipt.request_id,7000)
  } catch (err) {
    showTip(tr('记录失败，请核对选区后重试 ','Check selection and retry ')+err.message, 4500)
  } finally { $('go').disabled=!viewed||viewed.readOnly }
}

// Canvas pointer orbit / zoom / pick
const glc = $('gl')
const pointers = new Map()
let pressPt = null
let lastPinch = 0
glc.addEventListener('pointerdown', e => {
  stopMotion()
  pointers.set(e.pointerId, [e.clientX, e.clientY])
  try { glc.setPointerCapture(e.pointerId) } catch {}
  glc.classList.add('dragging')
  pressPt = pointers.size === 1 ? [e.clientX, e.clientY] : null
})
glc.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId) || !renderer) return
  const prev = pointers.get(e.pointerId)
  const cur = [e.clientX, e.clientY]
  pointers.set(e.pointerId, cur)
  if (pressPt && Math.hypot(cur[0] - pressPt[0], cur[1] - pressPt[1]) > 4) {
    pressPt = null
    $('viewName').textContent = '自由视角'
  }
  if (pointers.size === 1) {
    renderer.cam.yaw -= (cur[0] - prev[0]) * 0.0072
    renderer.cam.pitch = Math.max(-1.570795, Math.min(1.570795, renderer.cam.pitch + (cur[1] - prev[1]) * 0.0058))
    renderer.render()
  } else if (pointers.size === 2) {
    const pts = [...pointers.values()]
    const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1])
    if (lastPinch > 0 && d > 0) {
      renderer.cam.zoom = Math.max(0.34, Math.min(2.4, renderer.cam.zoom * lastPinch / d))
      renderer.render()
      updateZoomLabel()
    }
    lastPinch = d
  }
})
const endPtr = e => {
  pointers.delete(e.pointerId)
  if (pointers.size < 2) lastPinch = 0
  if (pointers.size === 0) glc.classList.remove('dragging')
}
glc.addEventListener('pointerup', e => {
  if (pressPt && viewed && e.detail < 2 && !document.body.classList.contains('solo') && renderer) {
    const picked = renderer.pickAt(e.clientX, e.clientY, featuresByPart)
    if (picked) {
      renderer.setSelectedIndex(picked.index)
      selectedFeatureCtx = {
        ...selectionVersion(), status: picked.feature_status, part_id: picked.id,
        feature_id: picked.feature?.feature_id ?? null, global_id: picked.feature?.global_id,
        feature: picked.feature, face_frame: picked.face_frame,
        hit_world_mm: picked.hit_world_mm, hit_model_mm: picked.hit_model_mm, hit_normal: picked.hit_normal,
        css_px: picked.css_px, dpr: picked.dpr, exploded: picked.exploded
      }
      if (picked.feature_status === 'RESOLVED' && picked.feature) {
        renderer.setSelectedFeature(selectedFeatureCtx)
        showTip(`已选中特征 · ${picked.id}::${picked.feature.feature_id} (Ø${picked.feature.diameter_mm} mm · 局部横轴已高亮)`)
      } else if (picked.feature_status === 'AMBIGUOUS') {
        selectedFeatureCtx.candidates = picked.feature_candidates
        renderer.setSelectedFeature(null)
        renderer.setAmbiguousFeatures(picked.feature_candidates)
        showTip(`存在多个对称候选特征 (${picked.feature_candidates.map(f => f.feature_id).join(', ')})，请精确点击目标孔`, 4000)
      } else {
        renderer.setSelectedFeature(null)
        showTip(`已选中零件 · ${picked.id} (${picked.size.join('×')} mm)`)
      }
      updateSelectionChip()
      renderMaterialSwatches()
      if (currentPanel === 'structure') showPanel('structure')
    } else if (renderer.selectedIndex >= 0) {
      selectedFeatureCtx = null
      renderer.setSelectedIndex(-1)
      updateSelectionChip()
      renderMaterialSwatches()
    }
  }
  pressPt = null
  endPtr(e)
})
glc.addEventListener('pointercancel', endPtr)
glc.addEventListener('wheel', e => {
  if (!renderer) return
  e.preventDefault()
  renderer.cam.zoom = Math.max(0.34, Math.min(2.4, renderer.cam.zoom * Math.exp(e.deltaY * 0.0012)))
  renderer.render()
  updateZoomLabel()
}, { passive: false })
glc.addEventListener('dblclick', () => { closePanel(); animateView('iso') })

document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#menu,#title,#view,#export')) hideMenu()
})
window.addEventListener('keydown', e => {
  if(dialog.open)return
  if(e.key==='Escape'&&!$('menu').hidden){hideMenu();return}
  if (e.key === 'Escape') { document.body.classList.remove('solo'); closePanel(); hideMenu(); $('cmd').blur(); stopMotion(); return }
  if (e.target.matches('input,select')) return
  if (e.key.toLowerCase() === 'f') toggleSolo()
})
const layoutObserver=new ResizeObserver(()=>renderer?.render())
for(const el of document.querySelectorAll('header,footer,.tools,.mat,#panel,#cmdForm'))layoutObserver.observe(el)
window.addEventListener('resize', () => { if (renderer) renderer.render() })

// Expose diagnostics hook for automated browser verification
window.__I2P_WORKSPACE__ = {
  version: '2.0',
  getDiagnostics: () => renderer ? renderer.getDiagnostics() : null,
  getState: () => livingState,
  getFeaturesByPart: () => featuresByPart,
  getSelectionContext: () => selectedFeatureCtx,
  getDraftMeta: () => ({ ...selectionVersion(), timing: lastTimingTelemetry }),
  projectWorldToClient: (worldPt, partId = null) => renderer ? renderer.projectWorldToClient(worldPt, partId) : null,
  pickAtClient: (x, y) => renderer ? renderer.pickAt(x, y, featuresByPart) : null,
  pickBoxClient: (x0, y0, x1, y1) => renderer ? renderer.pickBox(x0, y0, x1, y1, featuresByPart) : null,
  setView: k => animateView(k),
  setViewImmediate: (yaw, pitch, zoom = 1.0) => {
    if (!renderer) return
    stopMotion()
    renderer.cam.yaw = yaw
    renderer.cam.pitch = pitch
    renderer.cam.zoom = zoom
    renderer.render()
    updateZoomLabel()
  },
  setExplode: v => animateExplode(v),
  setExplodeImmediate: v => {cancelAnimationFrame(expFrame);explodeGoal=v;$('collapse').hidden=!v;if (renderer) renderer.setExplode(v) },
  setEnv: i => renderer && renderer.setEnv(i),
  setDims: v => { if (renderer && renderer.dimsOn !== v) toggleDims() },
  selectPart: i => selectPart(i),
  loadProject: (id, opts) => loadProject(id, opts),
  applyLocalEdit: (local_op, opts = {}) => applyEdit('local-edit', { local_op, ...opts }),
  commitDraft: confirmDraft
}

// Bootstrap from URL query `?project=<id>` or latest project
async function boot() {
  try {
    const list = await apiGet('projects')
    projects = list.projects || list || []
    const params = new URLSearchParams(location.search)
    const wanted = params.get('project') || projects[0]?.project_id
    if (wanted) {
      await loadProject(wanted)
    } else {
      $('productName').textContent = '暂无项目'
    }
  } catch (err) {
    showTip(`初始化失败: ${err.message}`, 5000)
  }
}
boot()
