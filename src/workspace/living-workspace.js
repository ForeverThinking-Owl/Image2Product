// Imagine2Product Workspace 2.0 Client — Product-First Minimalist UI + Generalized Native WebGL 2 Studio PBR.
// Strictly connected to real LivingProductState, OCCT WASM GLB meshes, immutable DesignRevisions,
// candidates, reference images, host requests, and revision-bound PDF/STEP/GLB downloads.
import { CAMERA_VIEWS, createWebGL2StudioRenderer } from './workspace-webgl2.js'

const $ = id => document.getElementById(id)
const english=(sessionStorage.getItem('language')??navigator.language).startsWith('en')
const tr=(zh,en)=>english?en:zh
const brand=document.querySelector('.brand')
const brandName=tr(brand.getAttribute('aria-label'),'Imagine2Product')
brand.querySelector('span').textContent=brandName
brand.setAttribute('aria-label',brandName)
document.title=brandName
brand.title=tr('从一句话、一张图开始，创造你的产品。','From words or images to your own product.')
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
  $('go').title='Save request locally'
  $('cmd').setAttribute('aria-label','Describe an edit for your agent')
  $('reason').setAttribute('aria-label','Feedback')
  $('reason').placeholder='Optional changes or details to preserve'
  document.querySelector('.mat').setAttribute('aria-label','Materials and colors')
  for(const [id,title] of Object.entries({minus:'Zoom out',plus:'Zoom in',zoom:'Fit to window',full:'Focus mode · F',undo:'Older revision',redo:'Newer revision'}))$(id).title=title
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
let processes=[]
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

async function responseData(r){
  let data
  try{data=await r.json()}catch(cause){
    throw Object.assign(Error('HTTP_'+r.status,{cause}),{status:r.status,truncated:r.ok})
  }
  if(!r.ok||data?.ok===false)throw Object.assign(Error(data?.error||'HTTP_'+r.status),{status:r.status})
  if(!data||typeof data!=='object')throw Error('STATE_CHANGED')
  return data
}

async function apiPost(path, payload, signal) {
  if (!['stamp','state', 'mesh', 'select-candidate', 'review-limits'].includes(path) && (!viewed || viewed.readOnly)) throw new Error('预览只读，请先返回当前设计')
  const r = await fetch(`./${path}`, {
    signal:signal??AbortSignal.timeout(180000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  return responseData(r)
}

// Stream events are invalidations. Only a successfully rendered snapshot advances applied.
let composing=false,channel,dirty=false,writes=0,selectionLost=false,sending=false
const protectedView=()=>composing||dialog.open||viewed?.readOnly||reviewing||trialReset||writes
function disconnect(){
  const c=channel
  channel=null;dirty=false
  if(!c)return
  clearTimeout(c.timer);clearTimeout(c.watchdog)
  c.stream?.close();c.read?.abort();c.release?.()
}
function schedule(c,ms){
  if(channel!==c)return
  clearTimeout(c.timer)
  c.timer=setTimeout(()=>sync(c),ms)
}
function queueSync(){
  dirty=true
  if(channel)schedule(channel,20)
}
// Keep HTTP/1.1 sockets available for reads and writes even across many tabs.
async function reserveStream(c){
  c.reserving=true
  try{
    for(let i=0;i<4&&channel===c;i++){
      const used=await navigator.locks.request('workspace-events-'+i,{ifAvailable:true},async lock=>{
        if(!lock||channel!==c)return false
        await new Promise(resolve=>{c.release=resolve;connect(c)})
        return true
      })
      if(used)return
    }
  }catch{ /* Continue bounded reconciliation when locks are unavailable. */ }
  finally{c.reserving=false;c.next=Date.now()+12000}
}
function connect(c){
  if(!window.EventSource||c.stream||Date.now()<c.next)return
  if(navigator.locks&&!c.release){
    if(!c.reserving)void reserveStream(c)
    return
  }
  const client=c.stream=new EventSource('./events?'+c.key)
  const current=()=>channel===c&&client===c.stream
  let epoch,last=-1
  const watch=ms=>{
    clearTimeout(c.watchdog)
    c.watchdog=setTimeout(()=>{
      if(!current())return
      client.close();c.stream=null;c.ready=false;c.next=Date.now()+1300
      schedule(c,0)
    },ms)
  }
  watch(3500)
  client.addEventListener('expired',()=>{
    if(current()){disconnect();showTip(tr('会话到期，请从宿主重新打开','Session expired. Reopen from your host.'),30000)}
  })
  client.addEventListener('live',()=>{if(current()&&c.ready)watch(22000)})
  client.onmessage=e=>{
    if(!current())return
    let data
    try{data=JSON.parse(e.data)}catch{return queueSync()}
    if(data.project_id!==currentProjectId||!data.epoch||!Number.isSafeInteger(data.seq))return
    const reset=data.type==='resync'
    if(reset){epoch=data.epoch;c.ready=true;last=-1}
    if(data.epoch!==epoch)return queueSync()
    watch(22000)
    if(data.seq<=last)return
    const gap=data.seq!==last+1
    last=data.seq
    if(c.meshStamp&&data.stamp&&data.stamp!==c.meshStamp)c.read?.abort()
    if(reset||gap||!data.stamp||c.read?.signal.aborted||data.stamp!==c.applied)queueSync()
  }
  client.onerror=()=>{
    if(!current())return
    if(c.ready)watch(3500)
    c.ready=false;schedule(c,700)
  }
}
async function sync(c){
  if(channel!==c||document.hidden)return
  // A stream slot may be unavailable. Keep the normal low-rate stamp check
  // alive during a long mesh read, even without a change notification.
  if(c.read){
    if(!c.meshStamp)return
    const pending=c.read
    try{
      const {stamp}=await apiPost('stamp',{project_id:currentProjectId},AbortSignal.timeout(4000))
      if(channel===c&&c.read===pending&&stamp!==c.meshStamp){dirty=true;pending.abort()}
    }catch{ /* The final stamp check still fences this response. */ }
    if(channel===c&&c.read===pending)schedule(c,2600)
    return
  }
  connect(c)
  const source=viewed,generation=loadingEpoch,project_id=currentProjectId
  const current=()=>channel===c&&generation===loadingEpoch&&source===viewed
  const controller=c.read=new AbortController()
  const read=path=>apiPost(path,{project_id},AbortSignal.any([controller.signal,AbortSignal.timeout(4000)]))
  try{
    if(!livingState||writes)return
    if(c.blocked){
      if((await read('stamp')).stamp===c.blocked){dirty=false;return}
      if(!current())return
      c.blocked=null;dirty=true
    }
    if(!dirty){
      const {stamp}=await read('stamp')
      if(!current())return
      if(stamp===c.applied&&!dirty){c.errors=0;return}
      dirty=true
    }
    if(confirming&&!reviewing){
      const check=confirming
      if((await read('stamp')).stamp===check.observed)return
      const res=await read('state')
      if(!current()||check!==confirming||reviewing)return
      check.observed=res.stamp
      if(!previewValid(res,check)){
        confirming=null
        display(tr('预览已失效','Preview expired'),tr('设计或校核已改变，请重新预览。','Design or checks changed. Review again.'),[
          [tr('关闭','Close'),dismiss],[tr('重新预览','Review again'),async()=>{
            dismiss();await loadProject(project_id)
            if(!dialog.open)await confirmDraft()
          },'primary']])
      }
      return
    }
    if(protectedView()){
      if(c.applied&&!c.errors){
        const {stamp}=await read('stamp')
        if(stamp===c.applied||trialReset&&stamp===c.inboxStamp)return
      }
      if(!current())return
      if(trialReset&&livingState&&!composing&&!dialog.open){
        const inbox=await read('state')
        if(!current()||!trialReset||!livingState||inbox.blocked)return
        acceptMessages(inbox)
        livingState.workspace_messages=mergeWorkspaceMessages(livingState.workspace_messages,inbox.state.workspace_messages)
        requestMode()
        c.inboxStamp=inbox.stamp
      }
      $('rev').textContent=tr('有更新 · 请先完成当前操作','Update pending · Finish this action')
      return
    }
    dirty=false
    const res=await read('state')
    if(!current())return
    if(protectedView()){dirty=true;return}
    if(res.blocked){showBlocked(res);return}
    if(source&&res.mesh_key===source.meshKey&&res.active_candidate_full?.status!=='COMMITTED'&&
        await refreshAppearance(source,res,res)){
      // The existing meshes are still authoritative.
    }else if(source&&!source.draft&&source.candidateId===res.active_candidate_full?.candidate_id&&res.state.current_revision?.revision_sha256===source.pin&&
        res.active_candidate_full?.status==='COMMITTED'){
      acceptSnapshot(res);updateHeader();reviewLimits(res)
      renderMaterialSwatches(true)
      if(currentPanel)showPanel(currentPanel)
    }else{
      if(!current())return
      await loadProject(project_id,{background:true,snapshot:res})
      if(channel!==c||loadingEpoch!==generation+1||dirty||!viewed||viewed===source)return
    }
    if(channel===c){c.applied=res.stamp;c.errors=0}
  }catch(err){
    if(channel!==c||controller.signal.aborted)return
    if([401,403,404,410].includes(err.status)||['SESSION_EXPIRED','ACCESS_DENIED','HTTP_403','HTTP_404','NOT_FOUND'].includes(err.message)){
      disconnect();showTip(tr('没有访问权限，请从宿主重新打开','Access denied. Reopen from your host.'),30000);return
    }
    if(!retryable(err)){
      c.blocked=c.meshStamp??c.applied
      dirty=false
      showTip(err.message,15000);return
    }
    dirty=true;c.errors++
    showTip(err.message==='STATE_CHANGED'?tr('设计正在更新，将重新读取','Design changing. Reading again…'):
      tr('同步中断，正在重试。持续离线请从宿主重新打开','Sync interrupted. Retrying. Reopen from host if offline.'))
  }finally{
    c.read=null;c.meshStamp=null
    const pending=dirty&&viewed&&!protectedView()
    schedule(c,c.errors?Math.min(15000,900*2**(c.errors-1))+Math.random()*250:
      pending?25:(c.ready?2600:1100)+Math.random()*300)
  }
}
function subscribe(key){
  if(channel?.key===key)return
  disconnect()
  const c=channel={key,next:0,errors:0,ready:false}
  connect(c);schedule(c,850)
}
function resumeSync(){
  if(document.hidden)return
  wakeLoad?.()
  if(channel){channel.errors=0;schedule(channel,0)}
}
window.addEventListener('online',resumeSync)
document.addEventListener('visibilitychange',resumeSync)
let suspendedKey
window.addEventListener('pagehide',()=>{suspendedKey=channel?.key;disconnect()})
window.addEventListener('pageshow',e=>{if(e.persisted&&suspendedKey){subscribe(suspendedKey);queueSync()}})
let bindingView,askSelected=false,compareCmf=false,followUp
const notices=new Map()
const seenAnswers=new Map()
function answerVersion(item){
  const v=Number(item?.answer_version)
  return Number.isSafeInteger(v)&&v>0?v:(item?.answer_text?1:0)
}
function answerSignature(item){
  return JSON.stringify([answerVersion(item),item.answer_text??'',item.clarification_options??null,item.proposal?.hash??null])
}
function mergeWorkspaceMessages(prevList,nextList){
  if(!Array.isArray(nextList))return prevList??[]
  if(!Array.isArray(prevList)||!prevList.length)return nextList
  const byId=new Map(prevList.map(m=>[m.request_id,m]))
  return nextList.map(item=>{
    const prev=byId.get(item?.request_id)
    if(prev?.answer_text){
      const prevVer=answerVersion(prev),nextVer=answerVersion(item)
      if(!item?.answer_text||nextVer<prevVer)return {...item,answer_text:prev.answer_text,answer_version:prevVer,
        clarification_options:prev.clarification_options,proposal:prev.proposal}
    }
    return item
  })
}
function needsAttention(item){
  if(!item||item.outcome==='CANCELLED'||item.decision_status==='ANSWERED'&&item.revision_sha256)return false
  return ['REVIEW_REQUEST_EVIDENCE_MANUALLY','REAUTHORIZE','RECONCILE'].includes(item.next_action)||
    ['CLAIM_EXPIRED','REFERENCE_EXPIRED','AUTHORIZATION_LOST','BINDING_REVOKED','SEND_TIMEOUT'].includes(item.delivery_reason)
}
function requestMode(){
  const b=bindingView,active=b?.status==='ACTIVE'&&b.online,part=renderer?.selectedIndex>=0
  const mode=active&&!(part&&compareCmf&&!b.propose)?({embedded:tr('需点击','Click required'),schedule:tr('定时','Scheduled')}[b.mode]??tr('自动接单','Connected')):
    b?.status==='PAUSED'?tr('已暂停 · 手动','Paused · Manual'):tr('手动续接','Manual')
  const intent=compareCmf&&part?tr('比较 CMF','Compare CMF'):!part||askSelected||active&&!b.edit?tr('只读咨询','Ask only'):tr('选区修改','Edit selection')
  const msgs=livingState?.workspace_messages??[]
  const attention=msgs.findLast(needsAttention)
  const last=msgs.at(-1)
  const notice=notices.size?tr('查看答复 ','Replies ')+notices.size:
    attention?requestStatus(attention).split(' · ')[0]:
    last&&!['DONE','FAILED'].includes(last.status)&&last.outcome!=='CANCELLED'?requestStatus(last).split(' · ')[0]:''
  $('requestMode').textContent=[mode,intent,notice].filter(Boolean).join(' · ')
  $('requestMode').title=$('requestMode').textContent
}
function reply(item){
  const current=notices.get(item.request_id)
  if(current&&answerVersion(current)>answerVersion(item))item=current
  notices.delete(item.request_id)
  requestMode()
  const sid=currentProjectId
  const ver=answerVersion(item)
  const actions=[[tr('关闭','Close'),dismiss]]
  if(notices.size){
    const next=notices.values().next().value
    actions.push([tr('下一条答复 (','Next reply (')+notices.size+')',()=>reply(next),'primary'])
  }
  for(const choice of item.clarification_options??[])actions.push([choice,()=>{
    if(currentProjectId!==sid||$('cmd').value.trim())return showTip(tr('请先保留当前输入','Save your current input first'))
    dismiss()
    followUp=item
    $('cmd').value=choice;inputGeneration++;$('cmd').focus()
    showTip(tr('可补充说明后发送','Add details, then send'))
  }])
  const header=[tr('宿主答复','Host reply'),item.request_id?.slice(0,8),ver>1?'v'+ver:''].filter(Boolean).join(' · ')
  const statusLine=tr('状态：宿主已答复 · 已展示（关闭后可从标题菜单再次查看）','Status: Host replied · Shown (reopen anytime from the title menu)')
  display(header,[item.answer_text,...(item.clarification_options??[]),statusLine].filter(Boolean).join('\n'),actions)
}
$('requestMode').onclick=()=>{if(notices.size)reply(notices.values().next().value);else $('title').click()}
const seen=new Map()
function acceptMessages(res){
  const pid=currentProjectId
  const resPid=res?.state?.project_id??res?.project_id
  if(resPid&&pid&&resPid!==pid)return
  const initial=!livingState
  if(JSON.stringify(bindingView)!==JSON.stringify(res.binding))hideMenu()
  bindingView=res.binding
  const fresh=[]
  for(const item of res.state?.workspace_messages??[]){
    if(!item?.answer_text)continue
    const key=pid+':'+item.request_id
    const ver=answerVersion(item)
    const sig=answerSignature(item)
    const prev=seenAnswers.get(key)
    if(prev&&(ver<prev.version||(ver===prev.version&&prev.signature===sig)))continue
    seenAnswers.set(key,{version:ver,signature:sig})
    if(initial)continue
    notices.set(item.request_id,item)
    fresh.push(item.answer_text)
  }
  requestMode()
  if(fresh.length===1)showTip(tr('收到答复 · ','Reply · ')+fresh[0].slice(0,160),8000)
  else if(fresh.length>1)showTip(tr('收到 '+fresh.length+' 条答复 · ',fresh.length+' new replies · ')+fresh.join(' · ').slice(0,160),8000)
  if(!['ACTIVE','PAUSED'].includes(bindingView?.status))return
  const project_id=currentProjectId,token=bindingView.token
  for(const [request_id,stamp] of res.seen??[]){
    if(seen.get(request_id)===stamp)continue
    seen.set(request_id,stamp)
    requestAnimationFrame(()=>{
      if(currentProjectId!==project_id||bindingView?.token!==token||seen.get(request_id)!==stamp){
        if(seen.get(request_id)===stamp)seen.delete(request_id)
        return
      }
      apiPost('binding',{project_id,token,action:'seen',request_id,stamp}).catch(()=>seen.delete(request_id))
    })
  }
}
function bindingMenu(m,pid){
  const b=bindingView
  if(!b||viewed?.readOnly)return
  const mode={session:tr('当前会话','Current session'),task:tr('专用任务','Dedicated task'),
    schedule:tr('定时巡检','Scheduled check'),embedded:tr('嵌入式点击','Embedded click')}[b.mode]
  const status={ACTIVE:tr('已绑定','Connected'),UNBOUND:tr('未绑定','Unbound'),
    PAUSED:tr('已暂停','Paused'),OTHER:tr('由其他连接管理','Managed elsewhere')}[b.status]
  const title=mode+' · '+status+(b.online?'':tr(' · 离线',' · Offline'))
  const info=[title,b.destination,b.edit?tr('可咨询及修改选区草稿','Questions and selected draft edits'):tr('只读咨询','Questions only'),b.propose&&tr('允许提交 CMF 建议','CMF proposals enabled'),
    b.cost,b.intervalMs&&tr('在线时每隔 ','While online, every ')+b.intervalMs/1000+' s',b.cwd,
    tr('仅处理绑定后的新请求。解绑不会撤销已写入的修改。','New requests only. Disconnecting leaves saved edits intact.')].filter(Boolean).join('\n')
  const action=(key,text,id)=>[text,async()=>{
    dismiss()
    if(pid!==currentProjectId||b.token!==bindingView?.token)return
    try{await apiPost('binding',{project_id:pid,token:b.token,action:key,request_id:id});queueSync()}
    catch(e){showTip(e.message,6000)}
  }]
  makeMenuItem(m,title,()=>{
    const list=[[tr('关闭','Close'),dismiss]]
    if(b.canBind&&b.online)list.push(action('bind',tr('授权并绑定','Authorize and connect')))
    if(b.status==='ACTIVE')list.push(action('pause',tr('暂停','Pause')))
    if(b.status==='PAUSED'&&b.online)list.push(action('resume',tr('恢复','Resume')))
    if(b.canRelease||['ACTIVE','PAUSED'].includes(b.status))list.push(action('unbind',tr('解绑','Disconnect')))
    display(title,info,list)
  })
  for(const row of livingState?.workspace_messages??[]){
    if(!row.bound||!['SAVED','PROCESSING','RECEIVED'].includes(row.status))continue
    makeMenuItem(m,tr('核对或取消 · ','Check or cancel · ')+row.request_id.slice(0,8),()=>
      display(requestStatus(row),row.message,[[tr('关闭','Close'),dismiss],
        action('reconcile',tr('核对写入','Check write'),row.request_id),action('cancel',tr('取消未写入请求','Cancel unapplied request'),row.request_id)]))
  }
}
function acceptSnapshot(res){
  const old=livingState
  acceptMessages(res)
  $('rev').removeAttribute('title')
  livingState=res.state
  livingState.workspace_messages=mergeWorkspaceMessages(old?.workspace_messages,livingState.workspace_messages)
  activeCandidateFull=res.active_candidate_full;requestMode()
  revisionHistory=res.history||[];referenceImages=res.reference_images||[]
  processes=res.processes??[]
  allMaterials=res.materials||[];availableFormats=res.formats??[]
  // A late platform ACK cannot change a completed action or dismiss an open menu.
  const menuRows=state=>JSON.stringify(state?.workspace_messages?.map(row=>
    ['DONE','FAILED'].includes(row.status)?{...row,delivery:undefined}:row))
  if(res.blocked||old?.state_digest!==livingState.state_digest||menuRows(old)!==menuRows(livingState))hideMenu()
}
async function refreshAppearance(source,result,snapshot){
  const res=snapshot??await apiPost('state',{project_id:currentProjectId})
  const c=res.active_candidate_full,head=res.state.current_revision,cmf=res.state.cmf_by_part
  if(viewed!==source||!c||c.candidate_id!==source.candidateId||head.revision!==source.revision||
      (head.revision_sha256??'')!==source.stamp.expected_revision_sha256||
      result.draft_seq!==res.draft_seq||result.draft_digest!==res.draft_digest||
      source.partIds.length!==Object.keys(cmf).length||source.partIds.some(id=>!cmf[id]))return false
  // Message-only updates must not replace open controls or discard unsent process fields.
  const samePanel=source.stamp.expected_draft_digest===res.draft_digest&&
    source.stamp.expected_draft_seq===res.draft_seq&&
    JSON.stringify([livingState.cmf_options,livingState.cmf_basis])===JSON.stringify([res.state.cmf_options,res.state.cmf_basis])
  acceptSnapshot(res)
  if(!source.draft&&c.status!=='COMMITTED'){source.draft=true;historyCursor=-1}
  source.review=livingState.visual_review
  source.stamp={...source.stamp,expected_draft_seq:res.draft_seq,expected_draft_digest:res.draft_digest}
  if(selectedFeatureCtx)Object.assign(selectedFeatureCtx,selectionVersion())
  const changed=Object.fromEntries(renderer.partList.filter(p=>JSON.stringify(p.cmf)!==JSON.stringify(cmf[p.id])).map(p=>[p.id,cmf[p.id]]))
  if(Object.keys(changed).length)renderer.updateCmfOnly(changed)
  updateHeader();reviewLimits(res)
  if(!res.pending_limits&&c.pending_proposal&&livingState.pending_decisions?.length)$('rev').textContent=tr('待确认','Pending')
  if(!samePanel||Object.keys(changed).length)renderMaterialSwatches(true)
  if(currentPanel)showPanel(currentPanel)
  return true
}

// Serialize each write with its readback. Never rebase a queued click onto a new draft.
let writeTail=Promise.resolve()
function applyEdit(path, changes) {
  const identity=()=>JSON.stringify([currentProjectId,viewed?.candidateId,viewed?.stamp])
  const expected=identity()
  writes++
  const pending=writeTail.then(()=>{
    if(identity()!==expected)throw Error('STALE_DRAFT_CONFLICT')
    return editAndRead(path,changes)
  }).finally(()=>{writes--;if(dirty)queueSync()})
  writeTail=pending.catch(()=>{})
  return pending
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
    // Failed edits can also change the pending review without moving the draft.
    if (source === viewed){
      try{
        const updated=result?.appearance_only&&source.draft&&await refreshAppearance(source,result)
        if(!updated&&viewed===source)await loadProject(currentProjectId,{liveDraft:true,retain:true})
      }
      catch(err){throw Error([editError?.message,err.message,'请重新读取设计'].filter(Boolean).join(' · '))}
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
  requestMode()
  const chip = $('selChip')
  const label=text=>{chip.textContent=text;chip.title=text;chip.setAttribute('aria-label',text)}
  if(renderer?.selectedIndex>=0)selectionLost=false
  if (!renderer || renderer.selectedIndex < 0) {
    chip.hidden = false
    label(selectionLost?tr('请重选','Reselect'):tr('整件咨询','Ask only'))
    return
  }
  const part = renderer.partList[renderer.selectedIndex]
  if (!part) { chip.hidden = true; return }
  chip.hidden = false
  label((askSelected?tr('只读 · ','Ask · '):'')+(scopeIds.length>1?scopeIds.length+tr(' 个零件',' parts'):selectedFeatureCtx?.feature_id ? `${part.id}::${selectedFeatureCtx.feature_id}` : part.id))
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
    $('viewName').textContent = tr('自由视角','Free view')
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

let trialEpoch=0,trialReset,trialReview,cmfOpen=false,scopeIds=[],availableFormats=[]
function resolveTrial(){
  if(!trialReset)return false
  display(tr('试色尚未应用','Unapplied trial'),tr('继续前请处理试色。应用后请重新核对草稿。','Resolve the trial first. Review the draft again after applying.'),[
    [tr('继续编辑','Keep editing'),()=>{dismiss();q('.mat details').open=true}],
    [tr('放弃试色','Discard'),()=>{trialReset();dismiss();renderMaterialSwatches()}],
    [tr('核对并应用到草稿','Review and apply to draft'),()=>{dismiss();trialReview.click()},'primary']])
  return true
}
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
  panel.ontoggle=()=>{if(panel.isConnected){cmfOpen=panel.open;renderer.render();if(!cmfOpen)resolveTrial()}}
  if(!selected){
    add(panel,'p',tr('点选模型或从结构列表选择零件','Pick a part or use the structure list.'))
    return panel
  }
  const params=activeCandidateFull.parameters,base=structuredClone(livingState.cmf_by_part[selected.id])
  const before=structuredClone(livingState.cmf_by_part)
  let effective=before
  const fields=['material_id','color_hex','finish','roughness','metalness','surface_pattern','clearcoat','clearcoat_roughness','grain_angle_deg','grain_scale_mm','grain_seed']
  const options=renderer.partList.filter(p=>params.parts_spec.some(s=>s.id===p.id)||params.part_patches?.[p.id]?.shape)
  if(!options.includes(selected)){
    add(panel,'p',tr('连接件由宿主处理','Ask the host to edit generated hardware.'))
    return panel
  }
  const info=add(panel,'p'),scope=add(panel,'div')
  const targets=new Set(scopeIds.includes(selected.id)?scopeIds:[selected.id])
  const controls=[]
  const button=(parent,text,handler)=>{
    const b=add(parent,'button',text)
    b.type='button';b.onclick=handler;return b
  }
  const field=(parent,text,type,value)=>{
    const el=add(add(parent,'label',text),'input')
    el.dataset.focus=JSON.stringify([selected.id,type,text])
    el.type=type;el.value=value;return el
  }
  const group=options.filter(p=>base.role&&base.role!=='PART'&&p.cmf.role===base.role)
  const list=add(panel,'div');list.className='choices'
  for(const p of options){
    const check=field(list,p.id,'checkbox',p.id)
    check.checked=targets.has(p.id);check.disabled=p===selected
    controls.push(check)
    check.onchange=()=>{
      if(basis){check.checked=!check.checked;showTip(tr('请先取消方案再更换选区','Discard this option before changing selection'));return}
      check.checked?targets.add(p.id):targets.delete(p.id);describe();preview();if(!trialReset)renderMaterialSwatches()}
  }
  if(group.length>1)button(scope,tr('同角色','Same role')+' · '+group.length,()=>{
    if(basis)return showTip(tr('请先取消方案','Discard the option first'))
    for(const c of controls)if(group.some(p=>p.id===c.value)){c.checked=true;targets.add(c.value)}
    describe();preview();if(!trialReset)renderMaterialSwatches()
  })
  const describe=()=>{
    scopeIds=[...targets]
    requestMode()
    renderer.setScope(scopeIds)
    $('selChip').textContent=targets.size>1?(askSelected?tr('只读 · ','Ask · '):'')+targets.size+tr(' 个零件',' parts'):selectedFeatureCtx?.feature_id?selected.id+'::'+selectedFeatureCtx.feature_id:selected.id
    if(targets.size===1)updateSelectionChip()
    else{
      $('selChip').title=scopeIds.join(', ')
      $('selChip').setAttribute('aria-label',$('selChip').textContent+' · '+scopeIds.join(', '))
    }
    if(currentPanel==='structure')all('#list .item').forEach((el,i)=>el.classList.toggle('on',targets.has(renderer.partList[i]?.id)))
    const value=effective[selected.id]
    const mixed=targets.size>1&&[...targets].some(id=>fields.some(k=>effective[id][k]!==value[k]))
    const src=value.source
    const source=typeof src==='string'?src:src?.publisher
    info.textContent=[targets.size+tr(' 件',targets.size===1?' part':' parts'),mixed?tr('混合','Mixed'):value.name??value.material_id,
      value.color_hex,value.thickness_mm?value.thickness_mm+' mm':tr('规格待核','Check spec'),value.finish,
      value.density_kg_m3&&value.density_kg_m3+' kg/m³',source,trialReset&&tr('试样中','Trial')].filter(Boolean).join(' · ')
  }
  describe()
  const changes={},more=add(panel,'details')
  more.className='more-colors'
  add(more,'summary',tr('更多颜色','More colors'))
  const chips=add(more,'div');chips.className='chips'
  const hex=field(panel,'HEX','text',base.color_hex),native=field(panel,tr('自定义','Custom'),'color',base.color_hex)
  const row=add(panel,'div');row.className='chips'
  const channels=['R','G','B'].map(k=>field(row,k,'number',''))
  for(const c of channels){c.min=0;c.max=255;c.style.width='54px'}
  const error=add(panel,'p');error.setAttribute('role','alert')
  const preview=()=>{
    if(!Object.keys(changes).length&&!menu.value&&!error.textContent)return
    trialEpoch++
    const material=allMaterials.find(m=>m.id===menu.value)
    trialReset=()=>{trialReset=null;renderer.updateCmfOnly(before);updateHeader();if(dirty)queueSync()}
    $('rev').textContent=tr('试色 · 未应用','Trial · Not applied')
    effective={...before}
    for(const id of targets){
      const original=before[id],spec=params.parts_spec.find(p=>p.id===id)
      const replacing=material&&original.material_id!==material.id
      const next=replacing?{...material,material_id:material.id,role:original.role}:structuredClone(original)
      const defaults=allMaterials.find(m=>m.id===next.material_id)
      const inherited={...defaults,...(!material&&!params.part_patches?.[id]?.material_id&&!spec?.material_id?params.default_cmf:{}),
        ...(spec&&(spec.material_id??params.material_id??'UNSPECIFIED')===next.material_id?spec.cmf:{})}
      if(replacing)Object.assign(next,inherited)
      for(const [k,v] of Object.entries(changes))next[k]=v===null?inherited[k]:v
      effective[id]=next
    }
    const sample=effective[selected.id]
    if(!error.textContent)color(sample.color_hex,false)
    for(const [k,el] of Object.entries(sliders)){
      el.value=sample[k]??(k==='roughness'?1:0)
      numbers[k].value=el.value
    }
    renderer.updateCmfOnly(effective)
    describe()
  }
  function color(value,write=true){
    if(!/^#[a-f0-9]{6}$/i.test(value)){error.textContent=tr('请输入六位 HEX','Use #RRGGBB');preview();return}
    error.textContent=''
    hex.value=value.toUpperCase();native.value=value
    channels.forEach((c,i)=>c.value=parseInt(value.slice(1+i*2,3+i*2),16))
    if(write){changes.color_hex=hex.value;preview()}
  }
  color(base.color_hex,false)
  hex.oninput=()=>color(hex.value)
  native.oninput=()=>color(native.value)
  for(const c of channels)c.oninput=()=>{
    if(channels.some(c=>!c.value||!c.validity.valid)){error.textContent=tr('RGB 须为 0–255 整数','RGB must be integers 0–255');preview();return}
    color('#'+channels.map(c=>(+c.value).toString(16).padStart(2,'0')).join(''))
  }
  for(const mat of palette){
    const b=button(chips,'',()=>color(mat.color_hex))
    b.dataset.hex=mat.color_hex;b.style.backgroundColor=mat.color_hex;b.title=mat.color_hex;b.setAttribute('aria-label',mat.color_hex)
  }
  const sliders={},numbers={},advanced=add(panel,'details')
  panel.append(more)
  add(advanced,'summary',tr('表面试样 · 仅视觉','Visual finish'))
  for(const [name,patch] of [['Matte',{roughness:.85}],['Gloss',{roughness:.15}],['Brushed',{surface_pattern:'brushed_metal',roughness:.38}],['Paint',{clearcoat:.4}],['Oil',{clearcoat:.16,roughness:.52}]]){
    button(advanced,tr(({Matte:'哑光',Gloss:'亮光',Brushed:'拉丝',Paint:'喷涂',Oil:'油饰'})[name],name),()=>{Object.assign(changes,patch);preview()})
  }
  for(const [key,label] of Object.entries({roughness:'粗糙度',metalness:'金属度',clearcoat:'清漆',clearcoat_roughness:'清漆粗糙度',grain_angle_deg:'纹向 °'})){
    const el=sliders[key]=field(advanced,tr(label,key),'range','0')
    el.min=0;el.max=key==='grain_angle_deg'?360:1;el.step=key==='grain_angle_deg'?1:.01
    el.value=base[key]??(key==='roughness'?1:0)
    const number=numbers[key]=add(el.parentNode,'input')
    number.type='number';number.min=el.min;number.max=el.max;number.step=el.step;number.value=el.value
    number.setAttribute('aria-label',tr(label,key))
    number.dataset.focus=JSON.stringify([selected.id,'numeric',key])
    el.oninput=()=>{changes[key]=+el.value;preview()}
    number.oninput=()=>{if(number.value&&number.validity.valid){changes[key]=+number.value;preview()}}
    button(el.parentNode,tr('继承','Inherit'),()=>{changes[key]=null;preview()})
  }
  const physical=add(panel,'details')
  add(physical,'summary',tr('更换材料 · 须重新校核','Material change · recheck required'))
  const menu=add(physical,'select')
  menu.setAttribute('aria-label',tr('材料规格','Material specification'))
  add(menu,'option',tr('保留原材料','Keep material')).value=''
  const family=field(physical,tr('材料族','Family'),'search','')
  const families=add(physical,'datalist');families.id='families';family.setAttribute('list',families.id)
  family.setAttribute('aria-label',tr('材料族','Family'))
  const search=field(physical,tr('筛选名称或规格','Filter material'),'search','')
  const groupOf=m=>m.family??m.material_family??m.surface_pattern??tr('其他 / 待核','Other / verify')
  for(const f of new Set(allMaterials.map(groupOf)))add(families,'option',f).value=f
  for(const mat of allMaterials)add(menu,'option',[mat.name,mat.id,mat.thickness_mm?mat.thickness_mm+' mm':tr('规格待核','Check spec'),mat.color_source==='PLACEHOLDER'?tr('占位灰','Placeholder'):''].join(' ')).value=mat.id
  search.oninput=family.oninput=()=>{
    for(const op of Array.from(menu.options).slice(1))op.hidden=(family.value&&groupOf(allMaterials.find(m=>m.id===op.value))!==family.value)||!op.text.toLowerCase().includes(search.value.toLowerCase())
  }
  menu.onchange=()=>{
    for(const k of Object.keys(changes))delete changes[k]
    error.textContent='';basis=null
    if(!menu.value){trialReset?.();renderMaterialSwatches()}else preview()
  }
  add(physical,'p',tr('换料将重置本次视觉试样。','Changing material resets this trial.'))
  const process=add(panel,'details')
  add(process,'summary',tr('制造工艺 · 单件','Manufacturing · one part'))
  const prior=activeCandidateFull.part_manufacturing_overrides?.[selected.id]??{}
  const edits={}
  for(const [k,title] of Object.entries({process_id:tr('工艺 ID','Process ID'),temper:tr('状态','Temper'),surface_treatment:tr('表面处理','Treatment'),coating_thickness_um:tr('涂层 μm','Coating μm')})){
    const el=field(process,title,k==='coating_thickness_um'?'number':'search',prior[k]??'')
    if(k==='process_id'){
      const list=add(process,'datalist');list.id='processes'
      el.setAttribute('list',list.id)
      for(const id of processes)add(list,'option',id).value=id
    }
    el.oninput=()=>{
      const value=el.value.trim()
      if(value)edits[k]=el.type==='number'?Number(value):value
      else delete edits[k]
    }
  }
  button(process,tr('核对工艺','Review process'),()=>{
    if(resolveTrial())return
    if(targets.size!==1||!Object.keys(edits).length)return showTip(tr('只选一件并填写新参数','Select one part and enter a change'))
    const changes={...edits},source=viewed
    display(tr('制造工艺','Manufacturing'),selected.id+' · '+JSON.stringify(changes),[[tr('取消','Cancel'),dismiss],
      [tr('应用到草稿','Apply to draft'),async()=>{
        if(source!==viewed||!panel.isConnected||targets.size!==1)throw Error('STALE_DRAFT_CONFLICT')
        const result=await applyEdit('manufacturing',{part_id:selected.id,...changes})
        dismiss()
        if(!result.unchanged)await recheck([selected.id],result)
      },'primary']])
  })
  button(panel,tr('重新校核选区','Recheck selection'),()=>{if(!resolveTrial())return recheck([...targets])})
  let basis
  if(referenceImages.length){
    const label=add(panel,'label',tr('提案引用图像摘要（不发送文件）','Reference hash only (no files)'))
    const refs=add(label,'select');refs.id='cmf-image'
    add(refs,'option',tr('不引用','None')).value=''
    for(const a of referenceImages)add(refs,'option',a.sha256.slice(0,16)).value=a.sha256
  }
  const suggestions=livingState.cmf_options
  const compare=button(panel,tr('请求 CMF 方案','Request CMF options'),()=>{
    if(resolveTrial())return
    compareCmf=true;askSelected=false;updateSelectionChip()
    if(!$('cmd').value)$('cmd').value=tr('请为选区比较三种外观方案，说明依据和风险，先不要修改草稿。','Compare three CMF options for the selection with sources and risks. Keep the draft unchanged.')
    $('cmd').focus()
  })
  compare.title=tr('由宿主提供建议，无自动连接时请手动续接','Ask the host. Continue manually without a connected receiver.')
  if(suggestions?.stale)add(panel,'p',tr('建议已过期，请由宿主重新比较','Suggestions expired. Ask the host to compare again.'))
  if(!referenceImages.length)add(panel,'p',tr('未附参考图，可手动调整','No reference attached. Edit manually.'))
  for(const item of suggestions?.options??[]){
    if(!item.part_ids.includes(selected.id)||item.part_ids.some(id=>!targets.has(id))||item.part_ids.some(id=>!controls.some(c=>c.value===id)))continue
    const prefix=item.image_sha256?tr('参考图 · ','Reference · '):tr('宿主建议 · ','Agent · ')
    const card=button(panel,prefix+item.reason,()=>{
      if(item.part_ids.some(id=>!targets.has(id))){error.textContent=tr('请重新选择目标','Select targets again');return}
      if(item.material_id&&!allMaterials.some(m=>m.id===item.material_id)){error.textContent=tr('材料缺失','Material unavailable');return}
      error.textContent=''
      basis=suggestions.basis
      targets.clear()
      for(const c of controls){c.checked=item.part_ids.includes(c.value);if(c.checked)targets.add(c.value)}
      menu.value=item.material_id??''
      for(const k of Object.keys(changes))delete changes[k]
      Object.assign(changes,item.cmf)
      if(changes.color_hex)color(changes.color_hex,false)
      preview()
      showTip([item.source,item.subject,item.region,item.method,item.assumptions,item.preserve,item.verify].filter(Boolean).join(' · '),9000)
    })
    card.className='proposal'
    const swatch=item.cmf.color_hex??allMaterials.find(m=>m.id===item.material_id)?.color_hex
    if(swatch)card.style.borderInlineStart='10px solid '+swatch
    add(card,'small',[item.part_ids.join(', '),swatch,item.material_id??tr('仅视觉','Visual only'),item.source,item.region,item.method,item.assumptions,item.preserve,item.verify].filter(Boolean).join(' · '))
  }
  if(suggestions?.options?.length&&!panel.querySelector('.proposal'))add(panel,'p',tr('当前选区无适用方案','No options for this selection'))
  panel.restore=(prior,material,proposal,offerId)=>{
    if(proposal&&offerId!==suggestions?.request_id)return
    menu.value=material;basis=proposal
    Object.assign(changes,prior)
    if(changes.color_hex)color(changes.color_hex,false)
    cmfOpen=panel.open=true
    preview()
  }
  const cancel=()=>{trialReset?.();renderMaterialSwatches()}
  const actions=add(panel,'div');actions.className='cmf-actions'
  button(actions,tr('取消','Cancel'),cancel)
  panel.onkeydown=e=>{if(e.key==='Escape'){cmfOpen=false;cancel()}}
  trialReview=button(actions,tr('核对更改','Review changes'),()=>{
    if(error.textContent||(!menu.value&&!Object.keys(changes).length))return
    const ids=[...targets],source=viewed,mat=allMaterials.find(m=>m.id===menu.value)
    cancelTrial=cancel
    const affected=Object.entries(params.connections??{}).filter(([,v])=>v.parts.some(id=>targets.has(id))).map(([k])=>k)
    const stock=ids.map(id=>id+' · Z '+(options.find(p=>p.id===id)?.size?.[2]??'?')+' mm')
    const warning=mat?tr('材料更换将使相关校核失效。须核对规格、连接及工艺，几何厚度不自动改变。','Recheck stock, interfaces and process. Thickness will not change automatically.'):''
    const delta=ids.map(id=>id+' · '+fields.filter(k=>before[id][k]!==effective[id][k]).map(k=>k+' '+(before[id][k]??'—')+' → '+(effective[id][k]??'—')).join(', ')).join('\n')
    display(tr('核对草稿','Review draft'),[ids.length+' · '+ids.join(', '),delta,mat?base.material_id+' → '+mat.id+' '+(mat.thickness_mm??'?')+' mm':'',mat?stock.join(', '):'',mat?tr('连接 ','Connections ')+(affected.join(', ')||tr('未声明','Not declared')):'',warning].join('\n'),
      [[tr('取消','Cancel'),dismiss],[tr('应用到草稿','Apply to draft'),async()=>{
        if(source!==viewed||!panel.isConnected||ids.length!==scopeIds.length||!ids.every(id=>scopeIds.includes(id)))throw Error('STALE_DRAFT_CONFLICT')
        const started=performance.now()
        trialReset?.();cancelTrial=null
        progress('正在应用颜色')
        let result
        try{
          result=await applyEdit('local-edit',{local_op:{op:'set_appearance',target:ids.length===1?{part_id:ids[0]}:{part_ids:ids},cmf:changes,...(basis?{cmf_basis:basis,cmf_request_id:suggestions.request_id}:{}),...(mat?{material_id:mat.id}:{})}})
        }catch(err){
          if(err.message.includes('STALE_DRAFT_CONFLICT')){
            reviewing=false
            const next=q('.mat > details')
            const same=next?.restore&&viewed?.candidateId===source.candidateId&&
              scopeIds.length===ids.length&&ids.every(id=>scopeIds.includes(id))
            if(same)next.restore(changes,menu.value,basis,suggestions?.request_id)
            display(tr('草稿已更改','Draft changed'),[err.message,ids.join(', '),JSON.stringify(changes),menu.value,
              same?tr('已保留试色。请核对新值后再应用。','Trial kept. Review new values before applying.'):tr('请重新选择目标','Select targets again'),
              ...ids.map(id=>id+' '+(livingState?.cmf_by_part?.[id]?.color_hex??'—'))].join('\n'),
              [[tr('关闭','Close'),dismiss]])
            return
          }
          throw err
        }
        lastTimingTelemetry.last_appearance_ms=performance.now()-started
        reviewing=false;dismiss();renderMaterialSwatches()
        if(result.rebuild_required)await recheck(ids,result)
      },'primary']])
  })
  trialReview.className='primary'
  return panel
}
function renderMaterialSwatches(preserve=true) {
  const priorFocus=preserve&&q('.mat').dataset.context===bufferKey()&&q('.mat').contains(document.activeElement)?document.activeElement.dataset.focus:null
  if(!preserve||renderer?.selectedIndex<0)scopeIds=[]
  trialReset?.()
  const box = q('.mat')
  box.dataset.context=bufferKey()
  box.innerHTML = ''
  if (!viewed || viewed.readOnly) return
  const colors = new Set()
  const palette = []
  for (const mat of allMaterials) {
    const color = mat.color_hex?.toLowerCase()
    if (!colors.has(color)) { colors.add(color); palette.push(mat) }
  }
  const selected=renderer?.partList[renderer.selectedIndex]
  if(!selected)scopeIds=[]
  const panel=appearancePanel(box,selected,palette)
  box.append(panel)
  if(priorFocus)all('.mat input').find(el=>el.dataset.focus===priorFocus)?.focus({preventScroll:true})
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
  const name = viewed?.name || brandName
  $('productName').textContent = name
  $('productName').title = name
  $('rev').textContent = !viewed ? '未预览' : viewed.previewCandidateId ? tr('候选预览','Preview') : viewed.draft ? tr('草稿','Draft') : 'R' + viewed.revision
  $('undo').disabled = !viewed || historyCursor >= revisionHistory.length - 1
  $('redo').disabled = historyCursor <= 0
  $('cmd').disabled = !viewed || viewed.readOnly
  $('go').disabled = sending || $('cmd').disabled
  $('review').hidden=!viewed?.draft||viewed.readOnly
  $('review').textContent=tr('预览','Review')
  $('cmd').placeholder = viewed?.readOnly ? tr('预览只读，请先返回当前设计','Read-only. Return to the active draft.') : tr('记录修改请求，等待宿主读取','Save a request for your agent')
  document.title = name === brandName ? name : `${name} · ${brandName}`
}

let loadingController,wakeLoad
function pauseLoad(signal,attempt){
  return new Promise(resolve=>{
    const done=()=>{
      clearTimeout(timer);signal.removeEventListener('abort',done)
      if(wakeLoad===done)wakeLoad=null
      resolve()
    }
    const timer=setTimeout(done,Math.min(15000,150*2**attempt))
    wakeLoad=done
    signal.addEventListener('abort',done,{once:true})
  })
}
function retryable(err){
  if([401,403,404,410].includes(err.status))return false
  return err.truncated||err.status>=500||err instanceof TypeError||err.name==='TimeoutError'||/^(STATE_CHANGED|PROJECT_BUSY|STALE_CANDIDATE|HTTP_5\d\d)$/.test(err.message)
}
function showBlocked(res){
  acceptSnapshot(res)
  channel.blocked=channel.applied=res.stamp
  viewed=null;selectedFeatureCtx=null;selectionLost=true
  renderer?.setMeshData({})
  closePanel();updateSelectionChip();updateHeader();renderMaterialSwatches(false)
  $('rev').textContent=tr('请明确通孔或盲孔 · 点标题查看历史','Choose through or blind · History in title')
  $('rev').title=res.blocked
  showTip(tr('请让宿主用明确的通孔或盲孔深度新建候选。点标题查看历史或重试。','Ask the host for a new candidate with explicit through holes or blind depths. Open title for history or retry.'),30000)
}
let pendingReview,deferredReview
function reviewLimits(res,force=false){
  const review=pendingReview=res.pending_limits
  if(!review){deferredReview=null;return}
  $('rev').textContent=tr('上限待处理 · 点标题','Limits pending · Open title')
  if(dialog.open||!force&&deferredReview===review.id)return
  const project_id=currentProjectId
  const summary=review.changes.map(c=>c.key+'  '+(c.previous_mm??'—')+' → '+c.proposed_mm+' mm  ('+c.quote+')')
  const affected=review.affected.map(c=>c.id+'  '+c.dimensions_mm.join(' × ')+' mm '+(c.exceeds_limit?tr('需调整尺寸','Resize required'):''))
  const decide=async accept=>{
    if(currentProjectId!==project_id||pendingReview!==review)throw Error('STATE_CHANGED')
    progress('正在核对上限')
    await apiPost('review-limits',{project_id,review_id:review.id,accept})
    reviewing=false;dismiss()
    return loadProject(project_id)
  }
  deferredReview=review.id
  display(tr('确认修改尺寸上限？','Change limits?'),[tr('上限变更将作废旧预览，保留已提交版本。','Changing limits invalidates previews. Saved revisions remain unchanged.'),...summary,...affected].join('\n'),
    [[tr('稍后','Later'),dismiss],[tr('保留原上限','Keep limits'),()=>decide(false)],[tr('确认变更','Confirm changes'),()=>decide(true),'primary']])
}
async function loadProject(projectId, { revisionSha = null, previewCandidateId = null, liveDraft = false,background=false,snapshot=null,retain=false,attempt=0 } = {}) {
  if (!projectId||(!background&&resolveTrial())) return
  if(!background)composing=false
  if(currentProjectId!==projectId||revisionSha||previewCandidateId){
    cancelAnimationFrame(expFrame);explodeGoal=0;$('collapse').hidden=true;renderer?.setExplode(0)
  }
  if(!background){
    loadingController?.abort()
    disconnect()
    loadingController=new AbortController()
  }
  if(currentProjectId!==projectId){clearTimeout(tipTimer);$('tip').hidden=true;$('tip').textContent='';selectionLost=!!$('cmd').value;askSelected=false;compareCmf=false;followUp=null;bindingView=null;seen.clear();seenAnswers.clear();notices.clear()}
  else if(!background&&!retain&&$('cmd').value&&renderer?.selectedIndex>=0)selectionLost=true
  const epoch = ++loadingEpoch
  // Never carry a hit or an array index across meshes, even when their IDs match.
  const previous=viewed
  if(!background&&!retain){
    pendingReview=null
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
    renderer?.setMeshData({})
    updateSelectionChip()
    updateHeader()
    renderMaterialSwatches()
    if (currentPanel) $('panel').hidden = true
  }
  const signal=background?channel.read?.signal:loadingController.signal
  const fetchPart=async(path,data)=>{
    for(let i=0;;i++){
      try{return await apiPost(path,data,AbortSignal.any([signal,AbortSignal.timeout(180000)]))}
      catch(err){
        if(epoch!==loadingEpoch||signal.aborted)return
        if(background||!retryable(err))throw err
        if(i>=2)$('rev').textContent=tr('连接中断 · 点标题重试','Disconnected · Retry in title menu')
        await pauseLoad(signal,i)
        if(epoch!==loadingEpoch||signal.aborted)return
      }
    }
  }
  const stRes = snapshot??await fetchPart('state', { project_id: projectId })
  if (epoch !== loadingEpoch) return
  if(!stRes)return
  if(stRes.blocked&&!revisionSha){
    subscribe(stRes.subscription);showBlocked(stRes);return
  }
  if(background){channel.meshStamp=stRes.stamp;schedule(channel,2600)}
  subscribe(stRes.subscription)
  const head = stRes.state.current_revision
  const candidate=stRes.active_candidate_full
  const useDraftMesh = !revisionSha && !previewCandidateId && candidate &&
    (liveDraft || candidate.last_local_failure?.blocking || candidate.status !== 'COMMITTED' || candidate.committed_revision_sha256 !== head?.revision_sha256)
  const candidateId = previewCandidateId || (useDraftMesh && candidate.candidate_id)
  const pin = revisionSha || head?.revision_sha256
  if (renderer && (pin || candidateId)) {
    const mesh = await fetchPart('mesh', {
      project_id: projectId,
      ...(candidateId ? { candidate_id: candidateId, preview_candidate: !!previewCandidateId, live_draft: !!useDraftMesh }
                      : { revision_sha256: pin })
    })
    if (!mesh||epoch !== loadingEpoch||signal.aborted) return
    if(!revisionSha&&!previewCandidateId){
      const latest=await apiPost('stamp',{project_id:projectId},AbortSignal.any([signal,AbortSignal.timeout(4000)]))
      if(epoch!==loadingEpoch||signal.aborted)return
      if(latest.stamp!==stRes.stamp){
        if(background){dirty=true;return}
        if(attempt<3)return loadProject(projectId,{revisionSha,previewCandidateId,liveDraft,retain,attempt:attempt+1})
        throw Error('STATE_CHANGED')
      }
    }
    const sameDraft = mesh.candidate_id === candidate?.candidate_id &&
      mesh.draft_seq === stRes.draft_seq && mesh.draft_digest === stRes.draft_digest
    if (candidateId ? mesh.candidate_id !== candidateId || mesh.revision !== head.revision ||
        mesh.revision_sha256 !== (head.revision_sha256 ?? '') || (useDraftMesh && !sameDraft)
      : mesh.revision_sha256 !== pin){
      if(!background&&attempt<3)return loadProject(projectId,{revisionSha,previewCandidateId,liveDraft,retain,attempt:attempt+1})
      throw Error('STATE_CHANGED')
    }
    // Resolve IDs from the live interaction only after the final await. Never
    // replay an index or hit from the start of a mesh request.
    const primary=(background||retain)&&renderer.partList[renderer.selectedIndex]?.id
    const targets=scopeIds.length?[...scopeIds]:primary?[primary]:[]
    const feature=selectedFeatureCtx&&selectedFeatureCtx.status!=='PART_ONLY'
    if(background||retain){
      if(previous!==viewed||background&&protectedView()){dirty=true;return}
      selectedFeatureCtx=null;pressPt=null;historyCursor=-1
    }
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
    acceptSnapshot(stRes)
    featuresByPart = mesh.features_by_part || {}
    if(revisionSha)referenceImages = mesh.references ?? []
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
    if(background||retain){
      const keep=primary&&!feature&&previous.candidateId===viewed.candidateId&&
        targets.every(id=>partIds.includes(id))&&!viewed.readOnly
      if(keep)renderer.setSelectedIndex(renderer.partList.findIndex(p=>p.id===primary))
      else if(primary||targets.length||($('cmd').value&&previous?.candidateId!==viewed.candidateId)){
        selectionLost=true
        showTip(tr('原选区已失效，请重选','Selection expired. Select again.'),6000)
      }
      updateSelectionChip()
    }
    if (!candidateId) historyCursor = revisionHistory.findIndex(row => row.sha256 === pin)
    updateHeader()
    if(viewed.draft&&!viewed.readOnly&&livingState.pending_decisions?.some(d=>d.preview_sha256===activeCandidateFull.pending_proposal?.preview_sha256))$('rev').textContent=tr('待确认','Pending')
    renderMaterialSwatches(background||retain)
    updateZoomLabel()
  }else {acceptSnapshot(stRes);updateHeader()}
  if(!background&&channel)channel.applied=stRes.stamp
  if(!revisionSha&&!previewCandidateId)reviewLimits(stRes)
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
  if(!m.childElementCount)return
  m.hidden = false
  const r = anchor.getBoundingClientRect()
  m.style.left = `${Math.max(10, Math.min(innerWidth - m.offsetWidth - 10, anchor.id === 'export' ? r.right - m.offsetWidth : r.left))}px`
  m.style.top = anchor.id === 'view' ? 'auto' : `${r.bottom + 10}px`
  m.style.bottom = anchor.id === 'view' ? `${innerHeight - r.top + 9}px` : 'auto'
}

async function recheck(ids,result){
  try{
    if(result&&(result.draft_seq!==viewed.stamp.expected_draft_seq||result.draft_digest!==viewed.stamp.expected_draft_digest))throw Error('STALE_DRAFT_CONFLICT')
    showTip(tr('正在校核…','Checking…'))
    const check=await applyEdit('recheck',{part_ids:ids})
    showTip([tr('几何','Geometry'),check.geometry,tr('装配','Assembly'),check.assembly??'UNVERIFIED',tr('工程','Engineering'),check.engineering,
      ...check.results.map(r=>'DFM '+r.part_id+' '+(r.process_id??'?')+' '+(r.checks&&r.process_id?r.status:tr('待核','Pending')))].join(' · '),15000)
  }catch(err){showTip(tr('校核待完成 · ','Checks pending · ')+err.message,15000)}
}
function renderUndoActions(){
  const list=$('undoActions')
  if(!list)return
  list.replaceChildren()
  for(const e of (activeCandidateFull?.edit_log??[]).filter(x=>!x.undone&&x.target&&(x.op==='set_appearance'||x.op==='assign_material')).reverse()){
    makeMenuItem(list,(e.op==='assign_material'?tr('撤销工艺 · ','Undo process · '):tr('撤销改色 · ','Undo appearance · '))+(e.target.part_ids?.join(', ')??e.target.part_id)+' · '+e.op_id,async()=>{
      if(resolveTrial())return
      const result=await applyEdit('local-edit',{local_op:{op:'selective_undo',target_op_id:e.op_id}})
      if(result.rebuild_required)await recheck(e.target.part_ids??[e.target.part_id],result)
      renderMaterialSwatches();renderUndoActions()
    })
  }
}
// Unsaved parameter text belongs to this tab and this specific candidate.
const buffers=new Map()
const bufferKey=()=>JSON.stringify([currentProjectId,viewed?.candidateId])
function showPanel(kind) {
  const focus=document.activeElement
  const focusKey=focus?.dataset.context===bufferKey()?focus.dataset.key:null
  const caret=focusKey&&[focus.selectionStart,focus.selectionEnd,focus.selectionDirection]
  const refHash=$('inner')?.querySelector('select')?.selectedOptions[0]?.value
  const scroll=$('inner')?.scrollTop??0
  if(currentPanel!==kind)hideMenu()
  currentPanel = kind
  const panel = $('panel')
  panel.hidden = false
  all('.tools button:not(#dimsToggle)').forEach(b => b.classList.toggle('on', b.id === kind))
  if (renderer) renderer.setPanelOpen(true)

  const titles = {
    edit: tr('参数与工程状态','Parameters and checks'),
    structure: tr('零件结构与拆解','Parts and exploded view'),
    light: tr('场景光照','Lighting'),
    ref: tr('项目参考图','References')
  }
  panel.innerHTML = `<h3>${titles[kind]}<button id="closePanel" class="close" aria-label="${tr('关闭','Close')}">${icon('close')}</button></h3><div id="inner"></div>`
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
      <small>${tr('模型包络 (W × D × H) · 非实物测量','Model envelope (W × D × H) · Not measured')}</small>
      <p style="font-weight:600;margin-top:2px">${dims}</p>
      ${bodyEnv ? `<small>主体包络 (不含突出件): ${bodyEnv.join(' × ')} mm</small><br>` : ''}
      <small>状态: ${comp} · ${$('rev').textContent}</small>
      <hr>
      <div id="paramFields"></div>
      <button id="applyParams" class="dark apply-btn">${tr('应用并重建几何','Apply and rebuild')}</button>
      <hr>
      <small>工程验证: 几何 ${livingState?.verification_status?.active_candidate_geometry ?? '-'} · 工程 ${livingState?.verification_status?.active_candidate_engineering ?? '-'}</small>
    `
    const risks=livingState.pending_decisions.filter(d=>d.kind==='DFM_RISK_MITIGATION_APPROVAL')
    panelLine(root,'small',tr('制造证据 ','Manufacturing evidence ')+livingState.dfm_evidence_records.length+
      tr(' · 待处理风险 ',' · Open risks ')+risks.length)
    for(const msg of assemblyLines(activeCandidateFull?.geometry_check?.assembly))panelLine(root,'p',msg)
    reviewPanel(root)
    const undoActions=document.createElement('div')
    undoActions.id='undoActions';root.append(undoActions)
    renderUndoActions()
    for(const [key,entries] of buffers){
      const [project,id]=JSON.parse(key)
      if(project!==currentProjectId||key===bufferKey())continue
      const note=document.createElement('details')
      panelLine(note,'summary',tr('已保留未提交输入','Unsaved input kept')+' · '+id)
      panelLine(note,'p',[...entries].map(([k,e])=>k+' '+e.value).join(', '))
      makeMenuItem(note,tr('保留并查看当前候选','Keep and view current candidate'),()=>{note.open=false})
      makeMenuItem(note,tr('放弃这些输入','Discard these inputs'),()=>{buffers.delete(key);note.remove()})
      root.append(note)
    }
    const pf = $('paramFields')
    if (!numericParams.length) {
      pf.innerHTML = '<small>当前为特征驱动自定义产品，下方可记录选区和请求，请由宿主 Agent 处理。</small>'
      $('applyParams').hidden = true
    } else {
      const key=bufferKey(),edits=buffers.get(key)??new Map()
      const checkConflict=()=>{
        const conflicts=[...edits].filter(([k,e])=>activeCandidateFull.parameters[k]!==e.base)
        $('applyParams').disabled=!!conflicts.length
        pf.querySelector('[role=alert]')?.remove()
        if(!conflicts.length)return
        const alert=document.createElement('div')
        alert.setAttribute('role','alert')
        alert.textContent=tr('输入与最新值冲突','Local and remote values conflict')+' · '+
          conflicts.map(([k,e])=>k+' '+e.value+' / '+(activeCandidateFull.parameters[k]??'—')).join(', ')
        const reset=document.createElement('button')
        reset.textContent=tr('冲突项使用最新值','Use latest values for conflicts')
        reset.onclick=()=>{
          for(const [k] of conflicts)edits.delete(k)
          if(!edits.size)buffers.delete(key)
          showPanel('edit')
        }
        alert.append(reset);pf.append(alert)
      }
      for (const [k, v] of numericParams) {
        const lbl = document.createElement('label')
        const title=document.createElement('span')
        title.textContent=k
        const input=document.createElement('input')
        input.inputMode='decimal'
        input.dataset.context=key
        input.oncompositionstart=()=>{composing=true}
        input.oncompositionend=()=>{composing=false;if(dirty)queueSync()}
        input.dataset.key=k
        input.dataset.initial=String(v)
        const pending=edits.get(k)
        if(pending?.value===String(v))edits.delete(k)
        input.value=edits.get(k)?.value??v
        input.oninput=()=>{
          if(input.value===String(v))edits.delete(k)
          else edits.set(k,{base:edits.get(k)?.base??v,value:input.value})
          if(edits.size)buffers.set(key,edits)
          else buffers.delete(key)
          checkConflict()
        }
        lbl.append(title,input,k.endsWith('_mm')?' mm':' ×')
        pf.append(lbl)
      }
      if(!edits.size)buffers.delete(key)
      checkConflict()
      $('inner').scrollTop=scroll
      const next=Array.from(pf.querySelectorAll('input')).find(i=>i.dataset.key===focusKey)
      if(next){next.focus({preventScroll:true});next.setSelectionRange(...caret)}
      $('applyParams').onclick = async () => {
        if (busy||resolveTrial()) return
        if($('applyParams').disabled||!pf.isConnected||key!==bufferKey())return
        if([...pf.querySelectorAll('input')].some(i=>!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(i.value)||!Number.isFinite(Number(i.value))))return showTip(tr('请填写有效数字','Enter valid numbers'))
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
    const geometry=viewed?.readOnly?viewed.geometry:livingState?.verification_status?.active_candidate_geometry
    const parts = renderer ? renderer.partList : []
    root.innerHTML = `
      <small>${parts.length} ${tr('个显示件 · 几何','parts · Geometry')} ${geometry??tr('未验证','Unverified')}</small>
      <label for="explodeChk">${tr('拆解视图','Exploded view')}<input type="checkbox" id="explodeChk" ${explodeGoal ? 'checked' : ''}></label>
      <div id="list"></div>
      <small>${tr('点击零件高亮并绑定自然语言修改上下文','Select a part to target your edit request.')}</small>
    `
    $('explodeChk').onchange = e => {
      if(renderer.dimsOn){e.target.checked=false;return showTip('请先退出尺寸标注')}
      animateExplode(e.target.checked ? 1 : 0)
    }
    const listEl = $('list')
    parts.forEach((p, idx) => {
      const b = makeMenuItem(listEl, p.id, () => {
        if(!b.isConnected||b.dataset.context!==bufferKey())return
        const current=renderer.partList.findIndex(part=>part.id===p.id)
        if(current>=0)selectPart(current,true)
      }, null, scopeIds.length>1?scopeIds.includes(p.id):idx === renderer.selectedIndex)
      b.dataset.context=bufferKey()
      b.dataset.partId=p.id
      if(focus?.dataset.context===bufferKey()&&focus.dataset.partId===p.id)b.focus({preventScroll:true})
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
      referenceImages.forEach((m,i)=>picker.add(new Option((i+1)+' · '+(m.original_name??m.sha256.slice(0,12)),m.sha256)))
      if(referenceImages.some(m=>m.sha256===refHash))picker.value=refHash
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
  if (review?.findings){
    const counts=rows=>rows.length+tr(' 项 · 待处理 ',' findings · Open ')+rows.filter(f=>f.status!=='MATCH').length
    if(sha)panelLine(root,'p',tr('本图 ','This image ')+counts(review.findings.filter(f=>f.image_sha256===sha)))
    panelLine(root,'p',tr('项目 ','Project ')+counts(review.findings))
  }
  else if (review?.next==='OBSERVE_REFERENCES') panelLine(root,'p',tr('请让宿主查看原图并记录特征。','Ask the host to record observations from the source.'))
  else panelLine(root,'p',tr('请让宿主对照原图和当前草稿的两个整机视角。','Compare the reference with two whole draft views.'))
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

function selectPart(idx,explicit=false) {
  if (!renderer||resolveTrial()) return
  selectedFeatureCtx=null
  renderer.setSelectedFeature(null)
  const clear=idx<0||renderer.selectedIndex===idx
  selectionLost=clear&&(!explicit||idx>=0&&!!$('cmd').value)
  scopeIds=[]
  renderer.setSelectedIndex(clear?-1:idx)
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
  const pid=currentProjectId
  for(const item of (livingState?.workspace_messages??[]).toReversed()){
    const text=tr('请继续处理项目 '+pid+' 中的工作区请求 '+item.request_id+'，先核对目标，再展示结果，等待我决定。',
      'Continue workspace request '+item.request_id+' in project '+pid+'. Check the target, show the result and wait for my decision.')
    const attention=needsAttention(item)
    const closed=item.bound||item.paired||['DONE','FAILED'].includes(item.status)||item.outcome==='CANCELLED'||!!(item.delivery&&item.delivery!=='BLOCKED')
    const suffix=item.answer_text?tr(' · 查看答复',' · View reply'):attention?tr(' · 核对或处理',' · Review action'):closed?'':tr(' · 复制续接提示',' · Copy prompt')
    makeMenuItem(m,requestStatus(item)+suffix,async()=>{
      if(item.answer_text)return reply(item)
      if(attention&&item.bound&&['SAVED','PROCESSING','RECEIVED'].includes(item.status)&&bindingView?.token){
        const b=bindingView
        const runAction=(key,label)=>[label,async()=>{
          dismiss()
          if(pid!==currentProjectId||b.token!==bindingView?.token)return
          try{await apiPost('binding',{project_id:pid,token:b.token,action:key,request_id:item.request_id});queueSync()}
          catch(e){showTip(e.message,6000)}
        }]
        return display(requestStatus(item),item.message||'',[[tr('关闭','Close'),dismiss],
          runAction('reconcile',tr('核对写入','Check write')),
          runAction('cancel',tr('取消未写入请求','Cancel unapplied request'))])
      }
      if(closed&&!attention)return showTip(requestStatus(item),7000)
      if(attention&&item.next_action==='REAUTHORIZE')return display(requestStatus(item),[item.message||'',tr('请先重新授权连接并核对请求状态，勿重复提交。','Reauthorize the connection and check request status before resubmitting.')].filter(Boolean).join('\n'),[[tr('关闭','Close'),dismiss]])
      try{await navigator.clipboard.writeText(text);showTip(tr('已复制，请粘贴到原宿主会话','Copied. Paste in the original host session.'))}
      catch{display(tr('手动复制','Copy manually'),text,[[tr('关闭','Close'),dismiss]])}
    })
  }
  bindingMenu(m,pid)
  if(renderer?.selectedIndex>=0&&!viewed?.readOnly&&bindingView?.propose)makeMenuItem(m,tr('比较 CMF 方案','Compare CMF options'),()=>{
    compareCmf=true;askSelected=false;updateSelectionChip();$('cmd').focus()
  })
  if(renderer?.selectedIndex>=0&&!viewed?.readOnly)makeMenuItem(m,askSelected?tr('切换到选区修改','Switch to edit selection'):tr('切换到选区咨询 · 只读','Switch to ask about selection · Read only'),()=>{
    compareCmf=false;askSelected=!askSelected;updateSelectionChip()
  })
  if(pendingReview&&!viewed?.readOnly)makeMenuItem(m,tr('处理尺寸上限','Review limits'),()=>reviewLimits({pending_limits:pendingReview},true))
  makeMenuItem(m,tr('重新同步','Retry sync'),()=>{
    if(wakeLoad)return resumeSync()
    if(!channel||!livingState)return currentProjectId?loadProject(currentProjectId):boot()
    channel.blocked=null;channel.errors=0;queueSync()
  })
  if(viewed&&!viewed.readOnly)makeMenuItem(m,tr('整件咨询 · 只读','Ask about the whole design · Read only'),()=>selectPart(-1,true))
  makeMenuItem(m,tr('English','中文'),()=>{
    if(resolveTrial())return
    if($('cmd').value||buffers.size||renderer?.selectedIndex>=0)
      return showTip(tr('请先处理输入并清除选区，再切换语言','Finish your input and clear the selection before switching language.'),6500)
    sessionStorage.setItem('language',tr('en','zh'));location.reload()
  })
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
      const entry=makeMenuItem(m, `候选: ${c.candidate_id}`, async () => {
        showTip(`正在加载候选 ${c.candidate_id} 三维几何…`, 6000)
        await loadProject(currentProjectId, { previewCandidateId: c.candidate_id })
        showTip(`预览候选 ${c.candidate_id}（未覆盖正式 Revision）`)
      }, c.candidate_id === livingState.active_candidate?.candidate_id ? 'check' : 'layers')
      if(c.preview_blocked){
        entry.disabled=true;entry.title=c.preview_blocked
        entry.append(tr(' · 请先指定孔深',' · Specify hole depth first'))
      }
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

let reviewing=false, returnTo, cancelTrial,confirming
function previewValid(res,decision){
  const c=res.active_candidate_full
  return c?.preview_current&&c.candidate_id===decision.candidate_id&&
    c.pending_proposal?.decision_id===decision.decision_id&&c.pending_proposal.preview_sha256===decision.preview_sha256
}
const dialog=$('decision')
function dismiss(){
  if(reviewing)return
  confirming=null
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
  $('rev').textContent=tr('需要处理','Action needed')
  display('需要处理',(error.message==='STALE_DRAFT_CONFLICT'?tr('草稿已在其他窗口或宿主中改变，请重新读取后核对。','The draft changed elsewhere. Read it again before continuing.')+' · ':'')+(error.message||String(error)),[['关闭',dismiss],['重新读取设计',async()=>{
    await loadProject(currentProjectId)
    if(!$('decisionText').textContent.startsWith('上限变更'))dismiss()
  },'primary'],['重新加载页面',()=>location.reload()]])
}
function progress(text){
  reviewing=true
  $('rev').textContent=labelFor(text)
  display(text,'请稍候。完成前无需再次点击。')
}
$('review').onclick=()=>confirmDraft().catch(problem)
async function confirmDraft(){
  if(reviewing||resolveTrial())return
  if(!viewed?.draft||viewed.readOnly)throw Error(tr('请刷新当前草稿','Reload the current draft'))
  const source=viewed, project_id=currentProjectId
  const { stamp, candidateId:candidate_id,partIds }=source
  const base={project_id,candidate_id,...stamp}
  const valid=()=>{
    if(source!==viewed||source.stamp!==stamp||currentProjectId!==project_id)throw Error('视图已改变，请重新核对')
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
  const snapshot=await apiPost('state',{project_id})
  if(!previewValid(snapshot,decision))throw Error('PREVIEW_CHANGED')
  valid()
  confirming={...decision,observed:snapshot.stamp}
  const changes=preview.changes?.parts??[]
  const failures=preview.dfm_failures??[]
  const text=[candidate_id+tr(' · 草稿 ',' · Draft ')+stamp.expected_draft_seq+' · '+stamp.expected_draft_digest,
    preview.bounds_mm.join(' × ')+' mm　'+preview.part_ids.length+tr(' 件',' parts'),
    tr('闭合实体 ','Closed solids ')+preview.solid_status,
    ...assemblyLines(preview.assembly),
    tr('外观变更 ','Appearance changes ')+(preview.changes?.appearance?.length??0),
    ...(preview.changes?.appearance??[]).slice(0,8).map(({id,before,after})=>id+' · '+['color_hex','roughness','metalness','material_id','finish'].filter(k=>before[k]!==after[k]).map(k=>k+' '+(before[k]??'—')+' → '+(after[k]??'—')).join(' · ')),
    tr('几何变更件 ','Geometry changes ')+changes.length+'　'+changes.slice(0,6).join('、')+(changes.length>6?'…':''),
    ...(activeCandidateFull.edit_log??[]).filter(e=>!e.undone).slice(-2).map(e=>e.summary),
    tr('工程校核 ','Engineering checks ')+(preview.engineering_status??tr('未完成','Incomplete')),
    ...(failures.length?[tr('制造检查失败 ','Manufacturing checks failed ')+failures.length,...failures.slice(0,5).map(f=>f.part_id+' · '+f.check_id)]:[]),
    tr('预览 ','Preview ')+preview.preview_sha256.slice(0,16),tr('仅保存设计，不授权生产。','Save design only. No production authorization.')].filter(Boolean).join('\n')
  async function decide(approve){
    valid()
    confirming=null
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
    const status=approve?tr('已保存 R','Saved R')+receipt.revision:'已明确拒绝'
    $('rev').textContent=status
    display(status,approve?tr('已核对保存版本。校核范围见检查记录，未授权生产。','Saved revision verified. See check records for coverage. Production is not authorized.'):receipt.reason||'未提供原因',[['完成',dismiss]])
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
  if (!viewed||resolveTrial()) return
  const identity=viewIdentity()
  if (viewed.readOnly) makeMenuItem(m, '返回当前设计', () => loadProject(currentProjectId))
  if (viewed.draft) {
    makeMenuItem(m,tr('草稿 PNG','Draft PNG'),()=>captureView(identity,'draft-'+viewed.stamp.expected_draft_digest),'photo')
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
    if(kind==='pdf'&&!availableFormats.includes(kind))makeMenuItem(m,tr('PDF 组件不可用','PDF components unavailable'),()=>{}).disabled=true
    else makeMenuItem(m,target+labelFor(label),()=>download(kind),'download')
  const selected=renderer?.partList[renderer.selectedIndex]?.id
  if(selected)makeMenuItem(m,target+selected+' · STL / mm',()=>download('stl',selected),'download')
  m.insertAdjacentHTML('beforeend', '<hr>')
  makeMenuItem(m, '导出当前视图 PNG',()=>captureView(identity,'R'+viewed.revision+'-'+viewed.pin.slice(0,10)),'photo')
})
function viewIdentity(){
  return JSON.stringify([currentProjectId,loadingEpoch,trialEpoch,viewed?.pin,viewed?.draft,selectionVersion()])
}
async function captureView(identity,label){
    if (!renderer||resolveTrial()) return
    const current=()=>viewed&&identity===viewIdentity()&&!trialReset
    if(!current())throw Error('STALE_DRAFT_CONFLICT')
    if(!viewed.readOnly){
      const res=await apiPost('state',{project_id:currentProjectId})
      if(!current()||res.blocked||res.active_candidate_full?.candidate_id!==viewed.candidateId||
        res.draft_digest!==viewed.stamp.expected_draft_digest||res.draft_seq!==viewed.stamp.expected_draft_seq||
        (res.state.current_revision.revision_sha256??'')!==viewed.stamp.expected_revision_sha256){
        queueSync();throw Error(tr('设计已改变，请重新打开导出菜单','Design changed. Reopen Export.'))
      }
    }
    renderer.captureSnapshotCanvas().toBlob(blob => {
      if(!current()||!blob)return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `Imagine2Product-${label}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    })
}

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

let inputGeneration=0
$('cmd').addEventListener('input',()=>inputGeneration++)
const retries=new Map()
function deliveryText(state){
  switch(state){
    case 'RESERVED': case 'SENDING': return tr('已保存，正在联系执行端。若长时间未接单请先核对','Saved. Contacting agent. Check status before retrying.')
    case 'SUBMITTED': return tr('已提交，等待宿主回执','Submitted. Waiting for host acknowledgement.')
    case 'ACCEPTED': return tr('宿主已接收，等待接单','Host acknowledged. Waiting for claim.')
    case 'REVOKED': return tr('连接已解绑，请先核对状态再继续','Connection revoked. Check status before continuing.')
    case 'EXPIRED': return tr('引用已过期，请核对后取消或重新选择','Expired. Check before cancelling or reselecting.')
    case 'CLAIM_EXPIRED': return tr('接单已过期，请先核对写入结果，勿重复提交','Claim expired. Reconcile before resubmitting.')
    case 'AUTHORIZATION_LOST': return tr('授权已失效，请重新授权连接并先核对状态','Authorization lost. Reauthorize and check status.')
    case 'SEND_TIMEOUT': return tr('发送超时，结果待核对，请勿重复提交','Send timed out. Reconcile before resubmitting.')
    case 'WAIT_IDLE': return tr('宿主忙，等待空闲','Waiting for idle host')
    case 'BLOCKED': return tr('未能投递，请核对连接与目标','Delivery blocked. Check the connection and target.')
    case 'UNKNOWN': return tr('投递结果待核对，请勿重复提交','Delivery uncertain. Check before resubmitting.')
  }
}
function requestStatus(item){
  const id=item.request_id
  const op=activeCandidateFull?.edit_log?.find(e=>e.request_id===id)
  const c=item.selection_context
  const stale=c?.candidate_id!==viewed?.candidateId||c?.draft_digest!==viewed?.stamp?.expected_draft_digest
  const status={RECEIVED:tr('已接收','Received'),PROCESSING:tr('处理中','Processing'),DONE:tr('已处理','Done'),FAILED:tr('处理失败','Failed'),AWAITING_CONFIRMATION:tr('待确认','Pending confirmation')}
  const proof=activeCandidateFull?.request_results?.[id]
  const msg=item.next_action==='REVIEW_REQUEST_EVIDENCE_MANUALLY'?tr('请求凭据需人工核对','Review request evidence manually'):
    item.outcome==='CANCELLED'?tr('已取消','Cancelled'):
    item.decision_status==='REJECTED'?tr('用户已拒绝 · 草稿已写入','User rejected · Draft written'):
    item.decision_status==='ANSWERED'&&item.revision_sha256?tr('已确认保存 R','Confirmed R')+item.revision:
    item.decision_status==='SUPERSEDED'?tr('预览已失效 · 需重新核对','Preview superseded · Review again'):
    item.next_action==='REAUTHORIZE'||item.delivery_reason==='AUTHORIZATION_LOST'?deliveryText('AUTHORIZATION_LOST'):
    item.delivery_reason==='REFERENCE_EXPIRED'?deliveryText('EXPIRED'):
    item.delivery_reason==='CLAIM_EXPIRED'?deliveryText('CLAIM_EXPIRED'):
    item.delivery_reason==='BINDING_REVOKED'?deliveryText('REVOKED'):
    item.delivery_reason==='SEND_TIMEOUT'?deliveryText('SEND_TIMEOUT'):
    item.next_action==='RECONCILE'?deliveryText('UNKNOWN'):
    item.next_action==='WAIT_FOR_IDLE'?deliveryText('WAIT_IDLE'):
    item.next_action==='CLICK_TO_SEND'?tr('等待宿主点击继续','Click in host to continue'):
    item.next_action==='WAIT_FOR_SCHEDULE'?tr('已排队，等待定时检查','Queued for scheduled check'):
    item.status==='PROCESSING'&&item.progress_text?status.PROCESSING+' · '+item.progress_text:
    item.outcome==='PROPOSAL_SAVED'?tr('方案已保存 · 草稿未改','Options saved · Draft unchanged'):
    item.outcome==='CONSULTATION_ANSWERED'?tr('咨询已答复 · 无改动','Answered · No changes'):
    item.status==='AWAITING_CONFIRMATION'&&!item.proof_hash?tr('需人工核对旧记录','Check legacy record manually'):
    ['FAILED','AWAITING_CONFIRMATION'].includes(item.status)?status[item.status]:
    (item.outcome??proof?.outcome)==='SATISFIED'?tr('已满足 · 无改动','Already satisfied · No change'):
    op||proof?tr('已写草稿','Draft written')+' '+(op?.op_id??proof.op_id):
    item.status==='DONE'?status.DONE:stale?tr('草稿已变化，请重新核对选区','Draft changed. Check selection'):
    status[item.status]??deliveryText(item.delivery)??tr('已保存到本机，等待宿主读取','Saved locally. Waiting for host')
  const tail=[item.delivery_reason,item.next_action&&item.next_action!==item.delivery_reason?item.next_action:'',id.slice(0,8),c?.part_ids?.join(', ')??c?.part_id??tr('整件','Whole design')].filter(Boolean)
  return [msg,...tail].join(' · ')
}
// Save an annotated request for the host agent.
$('cmdForm').onsubmit = async e => {
  e.preventDefault()
  const text = $('cmd').value.trim()
  if (!text || !viewed || viewed.readOnly) return
  if(resolveTrial())return
  if(selectionLost)return showTip(tr('请重新选择目标','Select the target again'))
  const part = renderer.partList[renderer.selectedIndex]
  const hit = selectedFeatureCtx
  if(hit&&hit.exploded!==undefined&&Boolean(hit.exploded)!==Boolean(renderer.explode))return showTip(tr('拆解状态已变，请重选','Exploded view changed. Select again.'))
  const ctx = {...selectionVersion(),project_id:currentProjectId,scope:part?'part':'product'}
  if(!part||askSelected||bindingView?.status==='ACTIVE'&&!bindingView.edit)ctx.intent='consultation'
  if(part&&compareCmf){ctx.intent='cmf';if($('cmf-image')?.value)ctx.image_sha256=$('cmf-image').value}
  if (hit && (hit.part_id !== part?.id || !['PART_ONLY', 'RESOLVED'].includes(hit.status) ||
      Object.keys(selectionVersion()).some(k => hit[k] !== ctx[k]) ||
      (hit.status === 'RESOLVED' && (hit.feature_id !== hit.feature?.feature_id ||
        !featuresByPart[part.id]?.features?.includes(hit.feature))))) {
    return showTip('选区不明确或已变化，请重新选择目标')
  }
  if(scopeIds.length&&(!part||!scopeIds.includes(part.id)))return showTip(tr('请重新选择目标','Select the target again'))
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
  sending=true;$('go').disabled=true
  const payload={project_id:currentProjectId,message:text,selection_context:ctx}
  if(followUp)payload.parent_request_id=followUp.request_id
  const selectionKey=()=>JSON.stringify([viewIdentity(),renderer.partList[renderer.selectedIndex]?.id,
    selectedFeatureCtx?.feature_id,scopeIds,selectionLost,askSelected,compareCmf,$('cmf-image')?.value])
  const atSend=selectionKey()
  const inputAtSend=inputGeneration
  let request_id=''
  try{
    // Persist only the opaque ID and a fingerprint, never the user's text.
    // An unresolved delivery is checked by ID before assigning a new intent.
    const key='i2p-pending-'+payload.project_id
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))
    const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
    let pending=retries.get(key),known
    try{pending??=JSON.parse(sessionStorage.getItem(key))}catch{}
    const clear=()=>{retries.delete(key);try{sessionStorage.removeItem(key)}catch{}}
    if(pending){
      request_id=pending.id
      known=(await apiPost('state',{project_id:payload.project_id})).state.workspace_messages.find(m=>m.request_id===request_id)
      if(currentProjectId!==payload.project_id)return
      if(known){
        clear()
        queueSync()
        if(known.message!==text||known.selection_context.intent!==ctx.intent||known.selection_context.candidate_id!==ctx.candidate_id||
          JSON.stringify(known.selection_context.part_ids??known.selection_context.part_id)!==JSON.stringify(ctx.part_ids??ctx.part_id)||
          known.selection_context.feature_id!==ctx.feature_id)
          return showTip(requestStatus(known)+tr(' · 如需另发，请再次发送',' · Send again for a new request'),7000)
      }else if(pending.hash!==hash){
        clear()
        return showTip(tr('未查到原请求，目标或内容已改变。核对后再次发送新请求。','Previous request not found. Check changes and send again as a new request.'),8000)
      }
    }
    request_id=pending?.id??crypto.randomUUID()
    if(!known){
      if(inputGeneration!==inputAtSend||atSend!==selectionKey())
        return showTip(tr('选区或输入已改变，请核对后再次发送','Selection or input changed. Check and send again.'))
      retries.set(key,{id:request_id,hash})
      try{sessionStorage.setItem(key,JSON.stringify({id:request_id,hash}))}catch{}
    }
    showTip(tr('正在记录请求…','Saving request locally…'), 3000)
    const receipt=known||await apiPost('chat',{...payload,request_id})
    clear()
    if(currentProjectId!==payload.project_id)return
    followUp=null
    if(inputAtSend===inputGeneration&&compareCmf){compareCmf=false;requestMode()}
    if(inputAtSend===inputGeneration&&$('cmd').value.trim()===text)$('cmd').value=''
    queueSync()
    if(known)return showTip(requestStatus(known)+tr(' · 另发请重新输入',' · Re-enter to send a new request'),7000)
    if(notices.has(receipt.request_id))return
    if(receipt.delivery)return showTip(deliveryText(receipt.delivery),7000)
    showTip(tr('已保存到本机，等待宿主读取。点标题复制续接提示 ','Saved locally. Waiting for host. Click title to copy prompt. ')+(receipt.selection_context?.part_ids?.join(', ')??receipt.selection_context?.part_id??tr('整件','Whole design'))+' · '+receipt.request_id,7000)
  } catch (err) {
    if(!retryable(err)&&err.name!=='SyntaxError'){
      const key='i2p-pending-'+payload.project_id
      if(retries.get(key)?.id===request_id){retries.delete(key);try{sessionStorage.removeItem(key)}catch{}}
    }
    showTip(tr('请先核对本机请求状态，再重试 ','Check local status before retry ')+request_id+' · '+err.message, 7000)
  } finally { sending=false;$('go').disabled=!viewed||viewed.readOnly }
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
    if(resolveTrial()){pressPt=null;endPtr(e);return}
    const picked = renderer.pickAt(e.clientX, e.clientY, featuresByPart)
    if (picked) {
      renderer.setSelectedIndex(picked.index)
      scopeIds=[]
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
      selectPart(renderer.selectedIndex)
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
    const requested=new URLSearchParams(location.search).get('project')
    const list=async()=>{
      const result=await responseData(await fetch('./projects',{signal:AbortSignal.timeout(5000)}))
      projects=result.projects??result
    }
    if(requested)void list().catch(()=>{})
    else {
      loadingController?.abort()
      const signal=(loadingController=new AbortController()).signal
      for(let i=0;!signal.aborted;i++){
        try{await list();break}catch(err){
          if(!retryable(err))throw err
          await pauseLoad(signal,i)
        }
      }
      if(signal.aborted)return
    }
    const wanted=requested||projects[0]?.project_id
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
