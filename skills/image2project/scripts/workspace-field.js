const official='https://foreverthinking.cn/manufacturing'
let notebook,fieldEpoch=0
const siteLink=()=>'<a class="btn" href="'+official+'/" rel="noopener noreferrer" target="_blank">ForeverThinking ↗</a>'
function invitation(){
 return '<div class="invite row"><div><strong>'+t('What changed on the shop floor?','现场有什么新发现？')+'</strong><p class="sub">'+t('Tell us what worked, what went wrong or which formula you used.','做得顺利的地方、遇到的麻烦、用过的公式，都可以写下来。')+'</p></div><button class="btn primary" data-page="6">'+t('Contribute','经验与需求')+icon(7)+'</button></div>'
}
function contribution(){
 const intro='<div class="row"><p>'+t('Describe one thing you tried and what happened.','写写你做了什么，结果怎么样。')+'</p>'+siteLink()+'</div>'
 if(data.offline)return intro+'<section><p>'+t('Open the live workspace to review drafts from Codex, DeepSeek Harness or WorkBuddy. You can also use the website.','打开本机工作区，就能查看 Codex、DeepSeek Harness 或 WorkBuddy 整理的草稿。也可以直接去官网投稿。')+'</p><a class="btn primary" href="'+official+'/contribute" target="_blank" rel="noopener noreferrer">'+t('Contribute on the web','前往官网投稿')+' ↗</a></section>'
 return intro+'<div class="row"><button class="btn" id="checkLink">'+t('Check connection','检查官网连接')+'</button><small id="linkState">'+t('Manual drafts stay local until confirmed.','手动草稿确认前仅存本机。')+'</small></div><section id="consent"></section><section class="field"><h3>'+t('Share feedback','记录经验或需求')+'</h3><label>'+t('Type','类型')+'<select id="kind"><option value="experience">'+t('Practical knowledge','经验知识')+'</option><option value="formula">'+t('Empirical formula','经验公式')+'</option><option value="request">'+t('Request','需求建议')+'</option></select></label>'+
 [['statement',480,t('What did you observe?','观察结果或公式用途')],['conditions',320,t('Material, process and applicable range','材料、工艺和适用范围')],['expression',240,t('Formula in plain text','公式原文')],['units',240,t('Variables and units','变量与单位')],['evidence',360,t('Measurements or evidence, if known','实测数据或依据，可留空')]].map(([key,len,label])=>'<label '+(['expression','units'].includes(key)?'class="math" hidden':'')+'>'+label+'<textarea rows="2" id="ft-'+key+'" maxlength="'+len+'"></textarea></label>').join('')+
 '<p class="sub">'+t('Omit client names, contact information, confidential details and original dialogue. Save a draft first.','先存成草稿。提交前删掉客户姓名、联系方式、保密内容和聊天原文。')+'</p><button class="btn primary" id="saveField">'+t('Save local draft','保存本地草稿')+'</button></section><div id="fieldStatus" role="status"></div><div id="notes"></div>'
}
function scopesOf(settings){
 return [['knowledge',t('Knowledge and formulas','经验知识与公式'),settings.auto],['request',t('Improvement requests','需求建议'),settings.autoRequests]]
}
async function sharing(){
 const panel=$('#sharing')
 if(!panel||data.offline)return
 try{
  const settings=await fieldAction({op:'settings'})
  if(!panel.isConnected)return
  const active=scopesOf(settings).filter(x=>x[2])
  const label=settings.offline?t('Offline mode','离线模式'):active.length?active.map(x=>x[1]).join(' · '):t('Off','已关闭')
  panel.innerHTML='<div class="row"><strong>'+t('Automatic Agent submissions','自动提交 Agent 整理的摘要')+'　'+label+'</strong><div class="row"><button class="btn" data-page="6">'+t('Manage','管理设置')+'</button>'+(active.length?'<button class="btn" id="stopAuto">'+t('Turn off all','全部关闭')+'</button>':'')+'</div></div><small>'+t('New eligible summaries go to ForeverThinking for internal review when enabled. No project attachments or chat history.','开启后，符合条件的新摘要将发送至 ForeverThinking 供内部审核，不附带项目文件或对话记录。')+'</small>'
  if(active.length&&!settings.offline)panel.innerHTML+='<p class="sub">'+t('Eligible Agent summaries go to ForeverThinking for internal review. Exclude names, client details and original conversations.','符合条件的 Agent 摘要会自动提交给 ForeverThinking 内部审核。请勿填写姓名、客户资料或对话原文。')+'</p>'
  if($('#stopAuto'))$('#stopAuto').onclick=async e=>{
   e.target.disabled=true
   try{await fieldAction({op:'disableAll'});await sharing()}
   catch{e.target.disabled=false;e.target.textContent=t('Could not disable. Retry','关闭失败，请重试')}
  }
 }catch{panel.textContent=t('Check submission settings in Contribute.','在「经验与需求」里查看自动提交设置。')}
}
async function fieldAction(payload){
 const r=await fetch('field',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
 const result=await r.json()
 if(!r.ok)throw Error(result.error)
 return result
}
function notifyField(text){
 if($('#fieldStatus'))$('#fieldStatus').textContent=text
}
function fieldError(e){
 const messages={
  PRIVATE:t('Remove private or identifying details.','请去掉可能涉及隐私或保密的内容。'),
  INCOMPLETE:t('Add the formula’s conditions, variables and units first.','请补充公式适用条件、变量与单位。'),
  FULL:t('Notebook limit reached. Remove unused drafts.','本地记录已满，请清理闲置草稿。'),
  INVALID:t('Check the text fields and formula.','请检查内容长度与公式原文。')
 }
 notifyField(messages[e.message]||t('Refresh the notebook to check the current status.','请刷新草稿箱检查当前状态。'))
}
const noteLabels=()=>[t('Observation or formula purpose','观察结果或公式用途'),t('Conditions','适用条件'),t('Formula','公式'),t('Variables and units','变量和单位'),t('Evidence','实测依据')]
const requestLabels=()=>[t('What should we improve?','你希望增加或改进什么？'),t('Usage scenario','使用场景'),'', '',t('Desired outcome','期望效果')]
function fieldList(){
 const {items}=notebook
 const pending=items.filter(x=>x.receipt)
 const scopes=scopesOf(notebook)
 $('#consent').innerHTML=(notebook.offline?'<strong>'+t('Offline mode · transmission paused','离线模式 · 已暂停发送')+'</strong>':'')+'<h3>'+t('Automatic Agent submissions','自动提交 Agent 整理的摘要')+'</h3><p>'+t('Off for new installations. Each switch covers only new Agent summaries in its category. Observations and formulas require conditions and evidence. Up to six automatic attempts per day in total. No draft backlog, chat history or attachments.','新安装默认关闭，仅适用于开启后 Agent 新识别的对应类别。经验和公式需有条件和依据。两类合计每 24 小时最多自动尝试 6 次。不补发旧草稿，不附带对话或文件。')+'</p>'+
 scopes.map(([scope,label,on])=>'<div class="row"><b>'+label+'</b><button class="btn" aria-pressed="'+on+'" aria-label="'+label+'" data-auto="'+scope+'" >'+(on?t('On · disable','已开启 · 关闭'):t('Off · enable','已关闭 · 开启'))+'</button></div>').join('')+
 '<p class="sub">'+t('Only the summary, optional details, random ID, source, format and permission go to ForeverThinking for internal review. Manual drafts always need confirmation.','仅发送摘要、所填补充信息、随机编号、渠道、格式和授权标记至 ForeverThinking 供内部审核。手动草稿始终逐条确认。')+'</p>'
 for(const b of $('#consent').querySelectorAll('button')){
  b.onclick=async()=>{
   const [scope,label,on]=scopes.find(x=>x[0]===b.dataset.auto)
   if(!on&&!confirm(label+' · '+t('Automatically send future qualifying Agent summaries to ForeverThinking for internal review without asking each time?','允许将本工作区后续符合条件的 Agent 摘要自动发送至 ForeverThinking 供内部审核，无需逐条确认吗？')))return
   b.disabled=true
   try{await fieldAction({op:'auto',scope,enabled:!on});notebook=await fieldAction({op:'list'});fieldList()}catch(e){fieldError(e)}finally{b.disabled=false}
  }
 }
 $('#notes').innerHTML='<h2>'+t('Review each draft','逐条审核草稿')+' · '+(items.length-pending.length)+'</h2>'+
 items.filter(x=>!x.receipt).map(x=>'<section class="note"><small>'+(x.channel==='agent'?'Agent':t('Workspace','工作区'))+' · '+(x.record.kind==='request'?t('Request','需求建议'):x.record.kind==='formula'?t('Formula','经验公式'):t('Observation','经验知识'))+'</small><h3>'+esc(x.record.statement)+'</h3>'+
 ['conditions','expression','units','evidence'].map((k,i)=>x.record[k]?'<p><b>'+(x.record.kind==='request'?requestLabels()[i+1]:noteLabels()[i+1])+'</b>　'+esc(x.record[k])+'</p>':'').join('')+
 (x.attempted?'<p>'+t('No receipt confirmed. Retry with the same ID.','未确认收到回执。可使用原编号重试。')+'</p>':'')+
 '<div class="start"><button data-field="submit" class="btn primary" data-note="'+x.id+'">'+t('Submit for review','确认提交审核')+'</button><button class="btn" data-field="edit" data-note="'+x.id+'">'+t('Edit a copy','复制修改')+'</button>'+(x.attempted?'':'<button data-field="discard" class="btn" data-note="'+x.id+'">'+t('Discard draft','丢弃草稿')+'</button>')+'</div></section>').join('')+
 '<h2>'+t('Receipts','已收到提交回执')+' · '+pending.length+'</h2>'+pending.map(x=>'<details><summary>'+esc(x.record.statement)+'</summary><p>'+[x.channel,x.record.kind,...['conditions','expression','units','evidence'].map(k=>x.record[k])].filter(Boolean).map(esc).join(' · ')+'</p><code>'+esc(x.receipt)+'</code></details>').join('')
 $('#notes').onclick=async e=>{
  const b=e.target.closest('[data-field]')
  if(!b)return
  const x=items.find(n=>n.id===b.dataset.note)
  if(b.dataset.field==='edit'){
   $('#kind').value=x.record.kind;$('#kind').onchange()
   for(const box of document.querySelectorAll('.field textarea'))box.value=x.record[box.id.slice(3)]||''
   $('#kind').focus();return
  }
  if(b.dataset.field==='submit'&&!confirm(t('Send this note to ForeverThinking for internal review only? I removed private details and have permission to share it.','确认仅将这条内容提交给 ForeverThinking 供内部审核？我已移除隐私信息，并有权分享这些内容。此操作不授权公开或用于工程计算。')))return
  if(b.dataset.field==='discard'&&!confirm(t('Discard this local draft?','丢弃这条本地草稿？')))return
  b.disabled=true
  try{
   const result=await fieldAction(b.dataset.field==='discard'?{op:'discard',id:x.id}:{op:'submit',id:x.id,record:x.record,consent:'review'})
   notifyField(result.receipt?t('Receipt ','回执 ')+result.receipt:result.status==='OFFLINE'?t('Offline mode. Draft kept locally.','当前为离线模式，草稿留在本机。'):result.status?t('No receipt. Draft kept locally. Try later.','未收到回执，草稿已保留，请稍后再试。'):'')
   notebook=await fieldAction({op:'list'});fieldList()
  }catch(err){fieldError(err)}finally{b.disabled=false}
 }
}
async function fieldInit(){
 if(data.offline)return
 const current=++fieldEpoch
 $('#kind').onchange=()=>{
  const labels=$('#kind').value==='request'?requestLabels():noteLabels()
  document.querySelectorAll('.field textarea').forEach((el,i)=>{el.parentElement.firstChild.textContent=labels[i];el.parentElement.hidden=!labels[i]||($('#kind').value!=='formula'&&[2,3].includes(i))})
 }
 $('#kind').onchange()
 $('#saveField').onclick=async()=>{
  const item={kind:$('#kind').value}
  for(const box of document.querySelectorAll('.field textarea'))if(!box.parentElement.hidden&&box.value.trim())item[box.id.slice(3)]=box.value.trim()
  try{
   const result=await fieldAction({op:'draft',record:item})
   notebook=await fieldAction({op:'list'});fieldList()
   notifyField(result.receipt?t('Already received.','该条已有回执。'):t('Draft saved on this device.','草稿已保存在本机。'))
   $('#notes').scrollIntoView({block:'nearest'})
  }catch(e){fieldError(e)}
 }
 try{
  notebook=await fieldAction({op:'list'})
  if(current!==fieldEpoch||page!==6)return
  fieldList()
  $('#checkLink').onclick=async()=>{
   try{
    $('#checkLink').disabled=true
    $('#linkState').textContent=t('Checking ForeverThinking…','正在连接 ForeverThinking…')
    const result=await fieldAction({op:'connect'})
    if(current===fieldEpoch&&page===6)$('#linkState').textContent=result.status==='OFFLINE'?t('Offline mode','离线模式'):result.status==='CONNECTED'?t('Connected to ForeverThinking','已连接 ForeverThinking 官网'):t('Intake unavailable. Keep working locally.','官网暂不可用，可继续保存本地草稿。')
   }catch(e){fieldError(e)}finally{if(current===fieldEpoch&&$('#checkLink'))$('#checkLink').disabled=false}
  }
 }catch(e){fieldError(e)}
}
