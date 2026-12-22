function inspectionPanel(p,v){
 const items=v.evidence||[]
 const current=v===p.versions[0]
 const live=current&&!data.offline&&v.files.includes("measurements.csv")
 let html=''
 html+='<p class="sub">'+t('Local project · stored and calculated on this device','本地项目 · 在本机保存和计算')+'</p>'
 if(p.evidenceWarning)html+='<p class="danger">'+t('Some inspection records failed verification. Ask to reopen this inspection in the original chat.','部分检验记录没通过检查。请回到原对话，重新打开这次检验。')+'</p>'
 if(!items.length&&!v.files.includes('measurements.csv'))return html
 html+='<section><div class="row"><h2>'+t('Inspection records','检验记录')+'</h2><small>V'+v.number+' · '+t('No production release','未放行生产')+'</small></div>'
 if(v.files.includes('measurements.csv'))html+=anchor(v,'measurements.csv','btn',t('Measurement template','测量表模板'))
 for(const item of items){
  html+='<div class="evidenceRow"><div><b>'+esc(item.case)+' · '+esc(item.specimen)+' · #'+item.event+'</b><br><small>'+esc(item.mode)+' · '+esc(item.status)+' · '+esc(item.acquisitions.join(', '))+'</small></div><div class="row">'
  for(const [file,text] of [['inspection.html',t('Report','检验报告')],['inspection-results.csv',t('Readings','读数')],['findings.csv',t('Findings','问题')],['inspection-record.json',t('Record','记录')],['event.json',t('Event','事件')],['manifest.json',t('Hashes','校验清单')]]){
   const key=item.prefix+file
   html+='<a target="_blank" rel="noopener" href="'+esc(data.offline?data.local[key]:key)+'">'+text+'</a>'
  }
  html+='</div></div>'
 }
 if(live){
  const fields=[['case',t('Case ID','检验编号')],['specimen',t('Specimen ID','样件编号')],['acq',t('Acquisition ID','本次采集编号')],['operator',t('Operator code','操作员代号')],['instrument',t('Instrument','量具')],['source',t('Evidence source','数据来源')],['error_mm',t('Error bound (mm)','误差界（毫米）')],['error_source',t('Error source','误差依据')]]
  html+='<details><summary>'+t('Import measurement CSV','导入测量表 CSV')+'</summary><p class="sub">'+t('Use the current template. Completed readings stay in this local project.','请使用本版测量表，已填写的读数将保存在本地项目中。')+'</p><form id="measure"><div class="measureGrid">'
  html+='<label>'+t('Evidence','证据类别')+'<select name="mode"><option value="SIMULATED">'+t('Simulation','模拟')+'</option><option value="REPORTED">'+t('Reported','现场实测')+'</option></select></label>'
  html+='<label>'+t('Stage','检验阶段')+'<select name="stage"><option value="FIRST_ARTICLE">'+t('First article','首件')+'</option><option value="IN_PROCESS">'+t('In process','过程')+'</option><option value="FINAL">'+t('Final','终检')+'</option></select></label>'
  for(const [k,title] of fields)html+='<label>'+title+'<input name="'+k+'" required maxlength="240" autocomplete="off"></label>'
  html+='<label>'+t('Previous event (0 for new case)','上次事件号（新检验填 0）')+'<input name="expected" type="number" value="0" min="0" max="23" required></label><label>CSV<input type="file" name="csv" required accept=".csv"></label></div><button class="btn primary" type="submit">'+t('Review submission','核对提交')+'</button> <span role="status"></span></form></details>'
 }
 return html+'</section>'
}
function bindMeasurements(p,v){
 const form=$('#measure')
 if(!form)return
 form.onsubmit=async e=>{
  e.preventDefault()
  const values=new FormData(form), file=values.get('csv'), btn=form.querySelector('button'), status=form.querySelector('[role=status]')
  if(file.size>6*1024*1024){status.textContent=t('Split the table into smaller files.','请将测量表拆成较小的文件。');return}
  const acquisition={id:values.get('acq')}
  for(const k of ['operator','instrument','source','error_mm','error_source'])acquisition[k]=values.get(k)
  const item={project:p.id,pin:v.key.split('/')[1],case:values.get('case'),specimen:values.get('specimen'),mode:values.get('mode'),stage:values.get('stage'),expected:Number(values.get('expected')),acquisition,confirmed:true}
  if(!confirm([t('Save readings locally?','确认在本机保存读数？'),'V'+v.number,item.case,item.specimen,item.mode,acquisition.id].join(' · ')))return
  btn.disabled=true
  status.textContent=t('Verifying and saving…','正在核验并保存…')
  try{
   item.csv=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
   const response=await fetch('inspection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(item)})
   if(!response.ok)throw Error()
   const answer=await response.json()
   if(!answer.ok){status.textContent=String(answer.error)+' · '+t('Check saved events before retrying.','重试前请核对已保存的事件。');return}
   location.reload()
  }catch{status.textContent=t('Check revision, template, identifiers and prior events before retrying.','请核对图纸版本、模板、编号及已有事件后再重试。')}
  finally{btn.disabled=false}
 }
}
const reviewLenses=new Map()
function jointPanel(v,area,state){
 const model=v.collaboration
 if(!model)return v.collaborationWarning?'<p class="danger">'+t('Collaborative review unavailable. Check the archived report.','三方审核暂不可用，请核对归档报告。')+'</p>':''
 const stages={concept:t('Concept','概念设计'),scheme:t('Proposal','方案设计'),detail:t('Detail','详细设计'),process:t('Process','工艺设计'),delivery:t('Delivery','交付审核'),inspection:t('Inspection','实物检验')}
 const order=Object.keys(stages),selected=reviewLenses.get(v.key)||model.default_stage
 const focus=model.stages[selected],host=model.assessments[selected],plugin=model.plugin
 const names={
  RECONCILE_TARGET:t('Review the new product goals and missing inputs.','检查新产品的验收目标和缺失输入。'),
  HOST_REVIEW:t('In your original chat, ask whether the design meets your needs, how it will be used and what could go wrong.','在原对话里问一句「这件家具用起来合适吗？还有哪些风险？」'),
  REVISE_DESIGN:t('Discuss the proposed changes in your original chat.','回到原来的对话，确认要改哪些地方。'),
  CHECK_HOST_HISTORY:t('Restore the assessment history before adding a new review.','请先恢复已损坏的审阅记录。'),
  DISCUSS_FINDINGS:t('Ask about the remaining questions in the original chat.','回到原来的对话，把没说清楚的地方问清楚。'),
  COMPLETE_BRIEF:t('Complete the missing design inputs.','先补充生成方案所需的参数。'),
  CHECK_RECORDS:t('Check the project records and delivery status.','核对项目记录与交付状态。'),
  REVIEW_SPECIMENS:t('Review the latest specimen records separately.','请另行复核最新样件记录。'),
  CORRECT_AND_RETEST:t('Correct failed checks and recalculate the design.','先处理不满足项，再重新计算。'),
  SOURCE_EVIDENCE:t('Find sources for the missing inputs below.','为下方缺失的输入查找依据。'),
  CONFIRM_ASSUMPTIONS:t('Confirm the proposed values and review assumptions.','核实建议参数和适用条件。'),
  USER_REVIEW:t('Review this version with the user.','请用户复核当前版本。')}
 const outcomes={NO_CONCERN:t('No concerns reported','未提出异议'),REVISE:t('Revision suggested','建议修改'),DISCUSS:t('Discussion needed','待讨论'),PENDING:t('Waiting for a review','等待检查'),UNAVAILABLE:t('Record unavailable','记录不可用')}
 const terms={
   total_load_N:t('Distributed load including self weight (N)','含自重的分布总载荷（N）'),deflection_limit_mm:t('Deflection limit (mm)','允许挠度（mm）'),
   material_confirmation:t('Actual material grade and lot','实际材料等级与批次'),fit_limits:t('Mating tolerances','配合公差'),
   selected_method_and_limits:t('Connection method and fit limits','连接方式和配合限值'),fitting_qualification:t('Hardware compatibility and rating','五金适配及额定承载依据'),
   assembly_path:t('Real tools and assembly clearances','实际工装与装配空间'),density_for_mass:t('Material density','材料密度'),
   process_capability:t('Workshop process capability','加工能力'),physical_inspection:t('Archived design requires specimen tests. See records separately.','归档设计要求样件实测，记录另列'),
   stability:t('Support and anchorage verification','支撑与锚固验证'),stock_match:t('Candidate material','候选材料'),
   stock_layout:t('Trial stock layout','试排方案'),max_deflection:t('Deflection','挠度'),envelope:t('Envelope','外形尺寸'),
   depth_pm_mm:t('Depth tolerance','深度公差'),diameter_pm_mm:t('Diameter tolerance','直径公差'),
   position_pm_mm:t('Position tolerance','位置公差'),size_pm_mm:t('Size tolerance','尺寸公差'),
   sheet_setup:t('Setup rate','装夹费率'),cut_per_m:t('Cutting rate','锯切费率'),finish_per_m2:t('Finishing rate','饰面费率'),
   fitting_each:t('Fitting rate','五金安装费率'),assembly:t('Assembly rate','总装费率'),inspection_each:t('Inspection rate','检验费率'),
   width_mm:t('Width','宽度'),height_mm:t('Height','高度'),depth_mm:t('Depth','深度'),thickness_mm:t('Thickness','板厚'),
   sides:t('Side panels','侧板'),top:t('Top panel','顶板'),bottom:t('Bottom panel','底板'),dividers:t('Dividers','隔板'),
   band_mm:t('Edging','封边'),back_mm:t('Back panel','背板'),construction:t('Construction','结构方案'),
   floor_contacts_mm:t('Floor contact points (mm)','地面支撑点（mm）'),joint_service:t('In-service joint data','连接件使用条件'),
   DELIVERY_MANIFEST_ONLY:t('The file hashes match. Ask for a review of the full package in your original chat.','清单里的文件校验值都对得上。请回到原对话，再检查一遍完整的交付包。'),
   AUDIT_MISMATCH:t('Project records disagree','项目记录不一致'),DAMAGED_SPECIMENS:t('Check specimen records','样件记录校验异常'),
   CHECK_SPECIMENS:t('Review current sample records separately','请单独核对本版样件记录'),FAILED_SPECIMENS:t('A sample record reports failure','存在不满足的样件记录'),
   REPORTED:t('Reported','用户报告'),SIMULATED:t('Simulated','模拟'),PASS:t('Passed','满足'),FAIL:t('Failed','不满足'),
   MISSING:t('Missing','未填写'),UNSPECIFIED:t('No limits','限值未设'),INDETERMINATE:t('Indeterminate','无法判定'),BLOCKED:t('Blocked','受阻'),
   DELIVERY_DAMAGED:t('Delivery integrity failed','交付校验失败'),DELIVERY_PENDING:t('No delivery yet','尚未交付'),
   DRAWING_COVERAGE:t('Drawing and part IDs differ','图纸与零件编号不一致'),BROKEN_REFERENCES:t('Broken part references','零件引用异常')
 }
 const term=k=>{
   if(Object.hasOwn(terms,k))return esc(terms[k])
   const prefix={'stock.':t('Stock price','原板单价'),'hardware.':t('Hardware price','五金单价'),'features.':t('Machining rate','加工费率')}
   const p=Object.keys(prefix).find(p=>k.startsWith(p))
   return p?prefix[p]+' · '+esc(k.slice(p.length)):esc(k)
 }
 const active=c=>c.status==='FAIL'||order.indexOf(c.stage)<=order.indexOf(selected)
 const current=model.checks.filter(active),later=model.checks.filter(c=>!active(c))
 const core=current.filter(c=>c.area!=='evidence')
 const labels={FAIL:t('Failed','不满足'),INCOMPLETE:t('Missing inputs','待补依据'),REVIEW:t('Review','需复核'),WITHIN_ASSUMPTIONS:t('Conditional','条件内满足'),NOT_APPLICABLE:t('N/A','不适用')}
 const unscored=model.pending_evidence.map(x=>({...x,stage:'detail',area:'structure',status:'INCOMPLETE'}))
 const counts=Object.keys(labels).map(k=>[k,core.filter(c=>c.status===k).length]).filter(([,n])=>n)
 const section=(name,content)=>'<article><h3>'+name+'</h3>'+content+'</article>'
 let html='<div class="joint" data-review="'+esc(v.number)+'"><div class="lenses" role="group" aria-label="'+t('Review stage','审核阶段')+'">'
 html+=order.map(k=>'<button type="button" data-lens="'+k+'" aria-pressed="'+(selected===k)+'">'+stages[k]+'</button>').join('')+'</div>'
 html+='<p class="sub">'+t('Review scope only. Switching stages leaves the project unchanged.','可以切换查看不同阶段，不会改变项目进度。')+'</p>'
 html+='<div class="jointNext'+(focus.counts.FAIL?' failed':'')+'"><b>'+t('Next','下一步')+'</b> '+esc(names[focus.next_action])+'</div>'
 const hostNote=host?'<details><summary>'+t('Read assessment','查看意见')+'</summary>'+['requirements','usability','risks'].map((k,i)=>'<p><b>'+[t('Requirements','需求'),t('Usability','使用场景'),t('Risks','风险')][i]+'</b> '+esc(host[k])+'</p>').join('')+'<small>'+esc(host.check_ids.join(' · '))+'</small></details>':''
 const proposed=Object.keys(plugin.proposed),reported=Object.keys(plugin.reported)
 html+='<div class="jointGrid">'+section(t('Agent review','对话里的建议'),'<b>'+outcomes[focus.host]+'</b><p>'+t('Advisory opinion only','仅供设计参考')+'</p>'+hostNote)
 html+=section('Image2Project','<b>'+plugin.parts+t(' parts · ',' 个零件 · ')+plugin.connections+t(' connections',' 处连接')+'</b>'+
   (plugin.required.length?'<p>'+t('Required','缺失参数')+' · '+plugin.required.map(term).join('、')+'</p>':'')+
   (reported.length?'<details><summary>'+t('Unverified reports','还要确认的参数')+' · '+reported.length+'</summary><p>'+reported.map(term).join(' · ')+'</p></details>':'')+
   (proposed.length?'<details><summary>'+t('Proposed inputs','建议参数')+' · '+proposed.length+'</summary><p>'+proposed.map(term).join(' · ')+'</p></details>':'')+
   (plugin.correction_scope?'<p>'+t('Allowed correction','允许调整')+' · '+Object.entries(plugin.correction_scope).map(([k,v])=>term(k)+' '+esc(v.join('–'))+' mm').join(' · ')+'</p>':'')+
   (plugin.overridden_suggestions||[]).map(r=>'<p>'+term(r.field)+' · '+t('Recorded value retained','保留已记录的值')+' '+esc(r.applied)+t(' · Proposed ',' · 原建议 ')+esc(r.suggested)+'</p>').join('')+
   plugin.specimens.map(r=>'<p>'+term(r.mode)+' · '+term(r.status)+' × '+esc(r.count)+'</p>').join('')+
   focus.issues.map(k=>'<p class="'+(['DELIVERY_PENDING','DELIVERY_MANIFEST_ONLY','CHECK_SPECIMENS'].includes(k)?'sub':'danger')+'">'+term(k)+'</p>').join(''))
 html+=section(t('Engine · calculations','计算核验'),'<b>'+t('Current checks · ','当前工程检查 · ')+core.length+'</b><p>'+counts.map(([k,n])=>labels[k]+' '+n).join(' · ')+'</p><p>'+t('Separate evidence records · ','另列依据记录 · ')+(current.length-core.length)+'</p>')+'</div>'
 function findings(rows,caption,expand){
   const grouped=new Map()
   for(const c of rows){
     if(!['INCOMPLETE','REVIEW','FAIL'].includes(c.status))continue
     for(const k of c.missing.length?c.missing:[c.metric]){
       const g=grouped.get(k)||{key:k,ids:new Set(),targets:new Set(),areas:new Set(),statuses:new Set()}
       if(c.id)g.ids.add(c.id)
       g.targets.add(c.target)
       g.areas.add(area[c.area]||c.area)
       g.statuses.add(c.status)
       grouped.set(k,g)
     }
   }
   if(!grouped.size)return ''
   return '<details class="jointGaps"'+(expand?' open':'')+'><summary>'+caption+' · '+grouped.size+'</summary>'+
     [...grouped.values()].sort((a,b)=>Number(b.statuses.has('FAIL'))-Number(a.statuses.has('FAIL'))).map(g=>{
       const targets=[...g.targets].map(x=>x==='project'?t('Project','项目'):x==='assembly'?t('Assembly','总成'):x)
       const refs=[[...g.areas].join(' / '),targets.join(', '),[...g.ids].join(', ')].filter(Boolean)
       const badges=['FAIL','INCOMPLETE','REVIEW'].filter(k=>g.statuses.has(k)).map(state).join('')
       return '<div class="gap"><div><b>'+term(g.key)+'</b><small>'+esc(refs.join(' · '))+'</small></div><div class="gapStates">'+badges+'</div></div>'
     }).join('')+'</details>'
 }
 html+=findings(current.concat(unscored.filter(active)),t('Current issues grouped by input','现在要处理的问题'),true)
 html+=findings(later.concat(unscored.filter(c=>!active(c))),t('Later stages','之后要处理的问题'),false)
 return html+'</div>'
}
function targetPanel(v){
 const p=v.collaboration?.plugin, target=p?.target
 if(!target)return ''
 const origin={HOST_REPORTED:t('Reported in chat','对话中提供'),HOST_PROPOSAL:t('Suggested in chat','对话中的建议'),PROPOSAL:t('Provisional','暂定值'),EXPERIENCE:t('Reuse','历史经验')}
 let html='<h3>'+t('Parameter sources','参数来源')+'</h3><p>'+Object.entries(p.origins).map(([k,n])=>esc(origin[k]||k)+' × '+esc(n)).join(' · ')+'</p>'
 if(target.source==='HOST_ONLY'){
  const a=target.acceptance,r=target.reference
  if(a){
   const test={eq:'=',min:'≥',max:'≤'},state={MET:t('Met','已满足'),NOT_MET:t('Not met','未满足'),UNKNOWN:t('Unknown','待核验')}
   const metrics={width_mm:t('Width','宽度'),height_mm:t('Height','高度'),depth_mm:t('Depth','深度'),clear_height_mm:t('Clear height','净高'),divider_count:t('Divider panels','隔板数'),support_count:t('Side supports','侧支撑数'),front_count:t('Fronts','前板数'),storage_count:t('Accessible sliding bins','可用滑动收纳数'),rimmed_tray_count:t('Trays with rims','带沿托盘数'),part_count:t('Parts','部件数')}
   html+='<h3>'+t('New product acceptance','对照设计要求检查')+'</h3><p>'+t('Use','用途')+' · '+esc(a.use)+'</p><p>'+t('Design changes','设计取舍')+' · '+esc(a.adaptation)+'</p>'
   for(const g of a.goals){
    const unit=g.metric.endsWith('_mm')?' mm':''
    html+='<div class="row"><span>'+esc(g.id)+' · '+esc(g.label)+' · '+esc(metrics[g.metric]??g.metric)+' '+test[g.operator]+' '+esc(g.value)+unit+'</span><b>'+esc(g.actual??'—')+unit+' · '+state[g.status]+'</b></div>'
   }
   html+='<p>'+t('Design review in chat','对话里的设计意见')+' · '+({PENDING:t('Pending','待提交'),RECORDED:t('Recorded','已记录'),ARCHIVED:t('Archived with approval','已随批准归档')})[target.scheme_review]+'</p>'
   html+='<h3>'+t('Reference only','图片参考')+' · '+esc(target.subject)+'</h3><p>'+t('Image source','图片来源')+' · '+esc(r.source_id)+' / '+esc(r.target_id)+'</p>'
   if(r.reported_sha256)html+='<p>'+t('File digest from the chat','对话里提供的文件校验值')+' · '+esc(r.reported_sha256)+'</p>'
  }else html+='<h3>'+t('Reference inventory','原图清单')+' · '+esc(target.subject)+'</h3>'
  html+='<p>'+t('Codex, DeepSeek Harness or WorkBuddy reads your photo. The details below are for design reference.','照片由你使用的 Agent（例如 Codex、DeepSeek Harness 或 WorkBuddy）来读。下面列出图里看得到的细节，供设计时参考。')+'</p>'
  const linkState={GEOMETRY_BOUND:t('Geometry bound','已绑定工程几何'),LINKED:t('Parts linked','已关联零件'),UNSUPPORTED:t('No matching model representation','当前模型无法表达'),MISSING:t('Parts missing','缺少对应零件'),COUNT_MISMATCH:t('Part count differs','零件数量不符'),MODEL_PENDING:t('Awaiting model','待完成建模')}
  for(const f of target.features){
   const link=target.feature_links?.find(row=>row.feature_id===f.id)
   html+='<p>'+esc(f.id)+' · '+esc(f.label)+(f.count?' × '+esc(f.count):'')+(link?' · '+t('Required','必须保留'):'')+'</p>'
   if(f.proposal)html+='<p>'+t('Proposed count','设计数量')+' · '+esc(f.proposal.count)+' · '+esc(f.proposal.reason)+'</p>'
   if(!link)continue
   html+='<p'+(['LINKED','GEOMETRY_BOUND'].includes(link.status)?'':' class="danger"')+'>'+linkState[link.status]+(link.part_ids.length?' · '+esc(link.part_ids.join(', ')):'')+'</p>'
   const delta=link.changes
   if(delta){
    const changes=[['added',t('Added','新增')],['removed',t('Removed','移除')],['modified',t('Modified','变更')]].filter(([key])=>delta[key].length).map(([key,label])=>label+' '+esc(delta[key].join(', ')))
    html+='<p>'+t('Since previous revision','与上一版相比')+' · '+(changes.join(' · ')||t('No part changes','零件无变化'))+'</p>'
    if(delta.connection_ids.length||delta.operation_ids.length)html+='<details><summary>'+t('Changed connections','变更连接')+' × '+delta.connection_ids.length+' · '+t('Changed operations','变更工序')+' × '+delta.operation_ids.length+'</summary><p>'+esc(delta.connection_ids.join(', ')||'—')+'</p><p>'+esc(delta.operation_ids.join(', ')||'—')+'</p></details>'
   }
   if(link.host_note)html+='<p>'+t('Review in chat','对话中的意见')+' · '+esc(link.host_note)+'</p>'
   if(link.part_ids.length)html+='<details><summary>'+t('Connections','连接')+' × '+link.connection_ids.length+' · '+t('Operations','工序')+' × '+link.operation_ids.length+'</summary><p>'+t('Connections','连接')+' · '+esc(link.connection_ids.join(', ')||'—')+'</p><p>'+t('Operations','工序')+' · '+esc(link.operation_ids.join(', ')||'—')+'</p></details>'
  }
 }else if(target.blockers.length)html+='<p>'+t('Missing reference inventory','缺少原图特征清单')+'</p>'
 if(v.geometryRoute)html+='<p>'+t('Design review only. No production approval.','只供讨论方案，不能直接投产。')+'</p>'
 else if(target.draft_only||target.blockers.length)html+='<p class="danger">'+t('Draft only. Approval and export blocked.','仅限草案，不能批准或导出。')+'</p>'
 if(!data.offline&&v.consent){
  const label=v.consent.operation==='geometry_files'?t('Authorize one geometry review copy · no production release','授权一次几何评议包 · 不可直接投产'):v.consent.operation==='approve'?t('Authorize design approval','授权确认设计'):t('Authorize one export','授权一次导出')
  html+='<button class="btn" data-consent="true">'+label+' · V'+esc(v.number)+'</button>'
 }
 return html
}
function engineeringPanel(v){
 if(v.reviewWarning)return '<p class="danger">'+t('Review integrity check failed. Restore the original report.','审阅报告校验失败，请恢复原始报告。')+'</p>'
 const r=v.decision
 if(!r)return ''
 const area={geometry:t('Geometry','几何'),structure:t('Structure','结构'),material:t('Material','材料'),manufacturing:t('Process','工艺'),assembly:t('Assembly','装配'),cost:t('Cost','成本'),inspection:t('Inspection plan','检验计划'),evidence:t('Evidence','证据')}
 const labels={FAIL:t('Failed','不满足'),INCOMPLETE:t('Incomplete','缺少依据'),WITHIN_ASSUMPTIONS:t('Conditional','条件内满足'),REVIEW:t('Review','需复核'),NOT_APPLICABLE:t('N/A','不适用')}
 const state=k=>'<span class="badge '+(k==='WITHIN_ASSUMPTIONS'?'':k==='FAIL'?'fail':'warm')+'">'+esc(labels[k]||k)+'</span>'
 const key=v.key+'review/engineering.json'
 const mm=x=>Number.isFinite(x)?esc(Number(x.toPrecision(6)))+' mm':'—'
 let html='<section class="engineeringPanel"><div class="row"><h2>'+t('Engineering review','工程审阅')+' · V'+esc(v.number)+'</h2><small>'+t('Design only · No production release','只供检查设计，不能直接投产')+'</small></div>'
 if(v.geometryRoute){
  const note=!v.geometry_review?t('Ask for a geometry check in the original chat.','请在原对话里说「检查模型的形状和尺寸」。'):v.solidStatus!=='REVIEW_REQUIRED'?t('Revision required','需要修改或复核')+' · '+esc(v.solidStatus):t('Solid checks ready. Review joint fit and loads.','实体检查已完成，连接配合与受力仍需复核。')
  const prior=(v.priorGoals||[]).map(g=>'<p>'+t('Prior goal','原目标')+' · '+esc(g.label)+' · '+esc(g.value)+' → '+esc(g.actual)+' · '+esc(g.status)+'</p>').join('')
  return html+'<p>'+note+'</p>'+prior+(v.solidFindings||[]).map(i=>'<p>'+esc(i.code)+' '+esc(i.goal||i.feature||'')+'</p>').join('')+'<p>'+t('Pending checks','待核验项')+' · '+esc((v.solidPending||[]).length)+'</p>'+targetPanel(v)+'</section>'
 }
 html+=targetPanel(v)+jointPanel(v,area,state)
 html+='<details class="rawChecks"><summary>'+t('All archived checks','全部归档检查')+' · '+esc(r.count)+' '+state(r.status)+'</summary>'
 html+='<p class="sub">'+esc(r.count)+t(' checks · ',' 项检查 · ')+esc(r.triggered)+t(' workspace rules triggered. Design only.',' 条工作区规则触发。仅用于设计复核。')+'</p>'
 html+='<div class="reviewGrid">'+Object.entries(r.areas).map(([k,value])=>'<div class="row"><b>'+esc(area[k]||k)+'</b>'+state(value)+'</div>').join('')+'</div>'
 if(r.loads.length){
  html+='<details><summary>'+t('Deflection and margin','挠度与裕量')+'</summary>'
  for(const load of r.loads)html+='<p><b>'+esc(load.target)+'</b> '+state(load.status)+'<br>'+t('Deflection ','挠度 ')+mm(load.value)+t(' · Limit ',' · 限值 ')+mm(load.limit)+t(' · Margin ',' · 裕量 ')+mm(load.margin)+'</p>'
  if(r.more)html+='<p>'+t('See all spans in the report.','其余构件见完整报告。')+'</p>'
  html+='</details>'
 }
 return html+'<a class="btn" target="_blank" rel="noopener" href="'+esc(data.offline?data.local[key]:key)+'">'+t('Full report · JSON','完整报告 · JSON')+'</a></details></section>'
}
