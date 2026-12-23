import * as T from 'three'
import {OrbitControls} from './OrbitControls.js'
const $=id=>document.getElementById(id)
let draftId=0
let zh=localStorage.getItem('language')!=='en',data,pending,renderer,controls,camera,scene,meshes=[],points=null,image,scale,low,epoch=0
const t=(en,cn)=>zh?cn:en
const msg=text=>$('status').textContent=text
const fmt=n=>String(+n.toFixed(3))
const dims=v=>v.map(fmt).join(' × ')+' mm'
const scope=()=>data.guide.resume
const cache=()=>[data.project_id,data.revision_sha256].join('.')
function term(k){
  const words={BLOCKED:'复核受阻',STALE_RECORD:'需重做必检',STALE_UPSTREAM_RECORD:'上游依据已变更',REVIEW_RECORD:'工程检查',
    CHECK_IDENTITY_CONFLICT:'检查对象或方法冲突',REPLAY_MISMATCH:'复算不一致',MEASUREMENT_NOT_APPLIED:'实测尚未应用',
    REBUILD_DRAWING_RULES_CHANGED:'出图规则已更新，请重建',UNSUPPORTED_DRAWING_SCOPE:'当前结构未覆盖出图要求',
    WALL_CAPACITY_NOT_VERIFIED:'墙体承载待核',SUPPORT_NOT_VERIFIED:'支承待核',RECORDED:'仅记录',APPLIED:'已应用',REBUILD_REQUIRED:'待重建',
    TIP_N_MM:'倾覆力矩 N·mm',DEFLECTION_MM:'挠度 mm',RACK_N:'框架侧推 N',SLIDE_N:'滑移 N',BENDING_MPA:'弯曲应力 MPa',END_REACTION_N:'端反力 N',
    AXIAL_CLOSURE:'圆榫闭合间隙',INCOMPLETE:'缺少依据',FAIL:'不满足',GEOMETRY_CHECKED:'已核对几何',WITHIN_ASSUMPTIONS:'条件内满足',
    project:'整体',max_deflection:'最大挠度',interface_variation:'接口配合公差',stock_match:'材料规格',features_exportable:'加工特征',
    installation_route:'安装路径',stock_layout:'排料',inspection_plan:'检验计划',deflection_limit_mm:'挠度限值',density_for_mass:'材料密度',
    fit_limits:'配合限值',fitting_qualification:'五金适用条件',stability:'稳定性',stock_specification:'板材规格',total_load_N:'总载荷',
    assembly_and_process_evidence:'装配和加工依据',HOST_MODEL_GEOMETRY_ONLY:'仅有参考网格',MOTION_COLLISION:'运动干涉',envelope:'外形尺寸'}
  return zh&&Object.hasOwn(words,k)?words[k]:k
}
function failure(reason){
  const id=reason.split(' ')[1]??''
  if(reason.startsWith('PROTECTED_PART_CHANGED'))return t('Locked part would change, including its holes: ','整件保护阻止了孔位或几何变化，受保护零件为 ')+id
  if(reason==='PROTECTED_DESIGN_CHANGED')return t('This edit violates the locked outline or dimensions.','此修改与受保护的轮廓或尺寸冲突。')
  if(reason==='REFRESH_MATERIAL_BASIS')return t('Ask the agent to check the new stock and update its basis.','请让宿主核对新板材并更新材料依据。')
  if(reason.startsWith('BORE_CONFLICT'))return t('Conflicting holes at ','配孔冲突 ')+reason.slice(14)
  if(/^(EDGE_DATUM|FACE_BREAKOUT|EDGE_BREAKOUT)/.test(reason))return t('Joint outside usable stock or too near the edge: ','接头超出可用板材或离边缘过近 ')+id
  if(/^(OBSTRUCTED_CELL|MISSING_CELL_SURFACE|MISSING_CELL_SIDE)/.test(reason))return t('Insufficient usable opening: ','可用空间不足，请复核书格 ')+reason.split(' ').slice(1).join(' ')
  if(reason==='NO_CLEAR_SPACE')return t('The proposed shelf position leaves no clear opening.','层板位置冲突，无法保留净空。')
  return reason
}
function issue(x){
  const detail=x.excess_mm!==undefined?t('Excess ','超限 ')+x.excess_mm+' mm':Number.isFinite(x.value)&&Number.isFinite(x.limit)?fmt(x.value)+' / '+t('limit ','限值 ')+fmt(x.limit):''
  const gap=Number.isFinite(x.gap_mm)?t('Gap ','差额 ')+fmt(x.gap_mm)+' mm':''
  return [x.slot,x.target??x.id,x.metric??x.code,x.status,detail,gap].filter(Boolean).map(term).join(' · ')
}
function lang(){
  document.documentElement.lang=zh?'zh-CN':'en'
  document.querySelectorAll('[data-t]').forEach(el=>el.textContent=t(...el.dataset.t.split('|')))
  $('lang').textContent=t('中文','English')
  $('request').placeholder=t('Private until shared','输入修改要求，点击共享后 Agent 才可读取')
}
async function post(name,body,blob=false){
  const r=await fetch(name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!r.ok)throw Error((await r.json()).error)
  return blob?r.blob():r.json()
}
function clear(){
  draftId++
  pending=null;$('apply').disabled=true;$('diff').hidden=true
}
function run(fn){
  return async()=>{
    try{await fn()}catch(e){clear();msg(t('Not applied · ','操作未完成 · ')+failure(e.message))}
  }
}
function select(){
  clear()
  const key=$('part').value
  if(!key)return
  sessionStorage.setItem(cache(),key)
  for(const m of meshes)m.material.emissive.set(m.name===key?0x16493f:0)
  const v=data.inputs,part=v.parts?.[key],panel=v.panels?.[key]
  $('edit').replaceChildren()
  const manual=data.method==='host.model'||(v.parts&&!part)
  $('draft').disabled=!!manual
  const specs=manual?[]:panel?[[t('Panel position ','板件起点 ')+panel.normal,panel.offset_mm]]:part?part.size_mm.map((x,i)=>['XYZ'[i],x]):['width_mm','height_mm','depth_mm','thickness_mm','band_mm'].map((k,i)=>[t(['Width','Height','Depth','Thickness','Edge band'][i],['总宽','总高','总深','板厚','封边'][i]),v[k]])
  specs.forEach(([name,x])=>{
    const field=document.createElement('input'),label=document.createElement('label')
    label.className='dim';label.textContent=name;field.type='number';field.value=x;field.step='any';field.oninput=clear
    label.append(field);$('edit').append(label)
  })
  if(!panel&&data.fabrication&&/^H0[3-5]$/.test(key)){
    const i=Number(key.slice(1))-3
    const label=document.createElement('label'),field=document.createElement('input')
    label.className='dim';label.textContent=t('Shelf bottom Z','层板底标高 Z')
    field.type='number';field.step='any';field.value=data.levels_mm[i];field.dataset.level=i;field.oninput=clear
    label.append(field);$('edit').append(label)
  }
  for(const [id,j] of Object.entries(v.connections??{})){
    if(!j.preinstall?.limit||!j.parts.includes(key))continue
    for(const [k,title] of [['max_exposure_mm',t('Max exposure','最大外露')],['min_depth_mm',t('Min depth','最浅孔深')],['allowed_mm',t('Max gap','允许间隙')]]){
      const field=document.createElement('input'),label=document.createElement('label')
      label.className='dim';label.textContent=id+' · '+title;field.type='text';field.inputMode='decimal'
      field.value=j.preinstall.limit[k];field.dataset.joint=id;field.dataset.key=k;field.oninput=clear
      label.append(field);$('edit').append(label)
    }
  }
  const m=meshes.find(m=>m.name===key)
  if(m){
    const size=new T.Box3().setFromObject(m).getSize(new T.Vector3())
    const refs=data.drawing_pages?.filter(p=>p.parts.includes(key)||p.connections.includes(key.replace(/^Pin_/,''))).map(p=>p.page)
    $('dimensions').textContent=(refs?.length?t('Pages ','图页 ')+refs.join(', ')+' · ':'')+key+' · '+dims(size.toArray())+' · '+(part?.material??data.fabrication?.material??v.material??t('Display mesh','显示网格'))
  }
}
function draw(){
  const canvas=document.querySelector('canvas')
  if(!renderer){
    renderer=new T.WebGLRenderer({canvas,antialias:true})
    renderer.localClippingEnabled=true
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2))
    camera=new T.PerspectiveCamera(38,1,.01,1000000)
    camera.up.set(0,0,1)
    controls=new OrbitControls(camera,canvas)
    const render=()=>{if(scene)renderer.render(scene,camera)}
    controls.addEventListener('change',render)
    new ResizeObserver(()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight
      if(!w||!h)return
      camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);render()
    }).observe(canvas)
  }
  for(const m of meshes){m.geometry.dispose();m.material.dispose()}
  scene=new T.Scene()
  scene.background=new T.Color(0xeeeee9)
  const light=new T.DirectionalLight(0xffffff,2.2)
  light.position.set(1,-2,3)
  scene.add(light,new T.HemisphereLight(0xffffff,0xd7d5c9,1.9))
  meshes=[]
}
function display(values){
  draw()
  const box=new T.Box3()
  for(const [name,v] of Object.entries(values)){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.computeVertexNormals()
    const m=new T.Mesh(g,new T.MeshStandardMaterial({color:0xc7aa84,side:T.DoubleSide,roughness:.78}))
    m.name=name;scene.add(m);meshes.push(m);box.expandByObject(m)
  }
  const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
  camera.near=size.length()/100
  camera.far=size.length()*100
  controls.minDistance=camera.near*2
  controls.maxDistance=camera.far/3
  camera.updateProjectionMatrix()
  low=box.min.z;scale=size.z
  camera.position.copy(center).add(new T.Vector3(.74,-1.6,.75).multiplyScalar(size.length()))
  controls.target.copy(center);controls.update()
  $('cut').value=100;renderer.clippingPlanes=[]
  renderer.render(scene,camera)
}
function paint(){if(renderer&&scene)renderer.render(scene,camera)}
async function load(){
  const gen=++epoch
  clear();$('main').hidden=true;$('pdf').hidden=true;$('pdf').replaceChildren()
  points=null;$('distance').textContent='';$('comparison').textContent='';$('request').value=''
  msg(t('Loading…','正在加载…'))
  const state=await post('state',{project_id:$('projects').value})
  if(gen!==epoch)return
  data=state
  $('deliveryScope').value=''
  $('revision').textContent='R'+data.revision
  if(!data.inputs){msg(t('No editable native model. Preserve existing records and submit a supported design.','暂无可编辑模型。请保留历史记录，由宿主提交受支持的设计。'));return}
  $('main').hidden=false
  const model=await post('mesh',scope())
  if(gen!==epoch)return
  msg(t('Drag to rotate · Wheel to zoom · Click a part','拖动旋转 · 滚轮缩放 · 点击选件'))
  try{display(model)}catch{
    meshes=[]
    const canvas=document.querySelector('canvas'),c=canvas.getContext('2d')
    if(c){
      canvas.width=800;canvas.height=600;c.clearRect(0,0,800,600)
      const all=Object.values(model).flat(),w=data.observed.dimensions_mm
      const s=500/Math.max(...w)
      for(let i=0;i<all.length;i+=9){c.beginPath();for(let j=0;j<9;j+=3)c.lineTo(40+all[i+j]*s,560-all[i+j+2]*s);c.closePath();c.stroke()}
    }
    msg(t('2D projection only. WebGL unavailable.','仅限二维投影，WebGL 不可用，无法进行三维复核。'))
  }
  if(image)URL.revokeObjectURL(image)
  $('ref').hidden=!data.reference_sha256
  if(data.reference_sha256)$('ref').src=image=URL.createObjectURL(await post('image',scope(),true))
  $('part').replaceChildren(...data.parts.map(k=>new Option(k,k)))
  const chosen=sessionStorage.getItem(cache())
  if(data.parts.includes(chosen))$('part').value=chosen
  $('model').textContent=dims(data.observed.dimensions_mm)
  $('past').replaceChildren(...data.history.slice(1).map(r=>new Option('R'+r.revision,r.revision)))
  $('compare').disabled=$('restore').disabled=!$('past').value
  const locks=[...data.protected,...(data.locks??[])]
  $('notes').textContent=term(data.engineering_status)+' · '+t('Open issues ','待处理 ')+data.blockers.length+
    (locks.length?' · '+t('Locked ','保护项 ')+locks.join(', '):'')+
    (data.source_link?' · '+t('Matched stock meshes ','已关联毛坯网格 ')+Object.keys(data.source_link.links).length+
      (data.source_link.derived.length?t(' · Rebuilt ',' · 已重建 ')+data.source_link.derived.join(', '):''):'')
  const path=data.assembly_path,stock=data.supply
  const plan=[data.source_type==='simulation'?t('Test review only · do not cut','测试复核，禁止下料'):data.source_type==='project'?t('Design review · check actual fit','工程复核，须验证试配'):t('Source pending review','来源待复核')]
  const limit=data.requirements?.deflection_limit_mm
  if(limit)plan.push(t('Deflection limit','挠度上限')+' · '+limit.value+' mm · '+(limit.source==='user_requirement'?t('Confirmed','已确认'):t('Assumed','暂定'))+' R'+limit.revision)
  if(data.changes?.parts){
    const changed=new Set(data.changes.parts)
    plan.push(t('Changed · ','已变更 · ')+[...changed].join(', '),t('Unchanged · ','未变更 · ')+data.parts.filter(k=>!changed.has(k)).join(', '))
  }
  for(const n of data.notes??[])plan.push((n.kind==='question'?t('Pending','待确认'):t('Note','记录'))+' · '+n.target+' · '+n.text+(n.unit?' · '+n.value+' '+n.unit+' · '+n.batch:''))
  for(const [id,m] of Object.entries(data.fabrication?.measured_stock??{}))plan.push(id+' · '+t('Measured ','实测 ')+m.actual_mm+' mm · '+m.batch)
  for(const n of data.feedback??[])plan.push(n.target+' · '+term(n.state)+' · '+n.value+' '+n.unit+' · '+n.source+' / '+n.batch)
  for(const s of data.changes?.stock_changes??[])plan.push(s.id+' · '+t('Batch','批次')+' '+(s.before?.batch??'—')+' → '+(s.after?.batch??'—'))
  for(const r of Object.values(data.request_status??{}))if(r.state==='completed'){
    const e=r.effect
    const label=e?.state==='REVERTED'?t('Reverted','效果已回退'):e?.state==='ACTIVE'?(e.action==='undo'?t('Reinstated','已恢复生效'):t('Active','当前生效')):t('Review effect','效果待核对')
    plan.push((r.request??r.reason)+' · '+t('Completed','曾完成')+' R'+r.revision+' · '+label+(e?' R'+e.revision:''))
  }
  for(const r of data.pending??[])plan.push(t('Open request','未结请求')+' R'+r.revision+' · '+r.mesh+' · '+r.request+(r.reselect?t(' · Select again',' · 需重新选取'):''))
  if(data.changes?.moved_connections?.length)plan.push(t('Moved joints · ','位置变化的接头 · ')+data.changes.moved_connections.map(j=>j.id).join(', '))
  if(data.changes?.changed_specs?.length)plan.push(t('Changed joint specifications · ','规格变化的接头 · ')+data.changes.changed_specs.join(', '))
  if(data.blockers.some(x=>x.slot))plan.push(t('Ask the agent to recheck the named records against this revision.','请让宿主按本版重新核验列出的检查项。'))
  const changes=data.changes?.page_changes
  if(changes)plan.push(t('Affected pages · ','变更相关页 · ')+changes.changed.join(', '),t('Recheck · ','复核页 · ')+changes.recheck.join(', '),t('Renumbered · ','页码调整 · ')+changes.renumbered.map(p=>p.join('→')).join(', '))
  if(stock)plan.push(t('Trial selection · ','试配选型 · ')+stock.products.map(p=>p.id).join(' / '),t('Verify thickness on receipt · ','来料核厚 · ')+stock.lot_thickness_mm.join('–')+' mm')
  if(path)plan.push(t('Linear assembly steps · ','直线装配步骤 · ')+path.steps.length+(path.driver_mm?t(' · Driver checks ',' · 批头空间检查 ')+path.tools.length:t(' · Driver not checked',' · 未查批头空间')))
  $('issue').textContent=[...data.blockers.map(issue),...plan,...(data.openings??[]).map(c=>c.id+' · '+t('Clear width × height ','净宽 × 净高 ')+fmt(c.span)+' × '+fmt(c.height)+' mm')].join('\n')
  select();paint();delivery()
}
function showPages(pages){
  $('pdf').replaceChildren(...pages.map((v,i)=>{
    const image=new Image()
    image.src='data:image/png;base64,'+v
    image.alt=t('Page ','第 ')+(i+1)+t('',' 页')
    return image
  }))
  $('pdf').hidden=false
  $('pdf').scrollIntoView()
}
function delivery(){
  const p=data.pdf,buttons=$('actions')
  buttons.replaceChildren()
  if(data.delivery?.holds.length){
    $('pdf').hidden=true
    $('pdf').replaceChildren()
    $('pdfState').textContent=(data.delivery.state==='PAUSED'?
      t('Paused. Stop using downloaded copies.','已暂停，请停止使用已下载的副本。'):
      t('Clarify before using this drawing.','图纸依据待核对，确认前请勿使用。'))+' '+data.delivery.holds.map(h=>'R'+h.revision+' · '+h.request).join(' / ')
    return
  }
  $('pdfState').textContent=!p?t('No verified PDF available','尚无可下载的已核验 PDF'):t('Review · ','核对 · ')+'R'+data.revision+' · '+p.pages+t(' pages',' 页')+' · '+p.sha256.slice(0,12)
  if(data.blockers.length)$('pdfState').textContent=t('Resolve open checks before preparing a PDF','请先处理未完成的复核项，再生成图纸')
  if(!p&&data.fabrication&&!data.blockers.length){
    const prepare=document.createElement('button')
    prepare.textContent=t('Prepare and verify PDF','生成并核验图纸')
    $('pdfState').textContent=t('No book yet · prepare this revision on demand','本版未出图，可按需生成并核验。旧版离线副本请自行替换')
    prepare.onclick=run(async()=>{await post('prepare',scope());await load()})
    buttons.append(prepare)
    return
  }
  if(!p&&data.method!=='host.model'){
    const review=document.createElement('button')
    review.textContent=t('Review sheets · no cutting','查看内部图页 · 禁止下料')
    review.onclick=run(async()=>{
      const gen=epoch
      msg(t('Drawing this revision…','正在绘制本版图页…'))
      const {pages}=await post('review',scope())
      if(gen!==epoch)return
      showPages(pages)
      msg(t('Review only · unresolved engineering checks','仅供复核，工程条件未满足'))
    })
    buttons.append(review)
  }
  if(!p)return
  const uri=[data.project_id,data.revision,data.revision_sha256,p.ticket,p.sha256].join('/')
  const preview=document.createElement('button'),confirm=document.createElement('button')
  preview.textContent=t('Preview PDF','预览 PDF')
  confirm.textContent=t('Confirm reviewed design','确认已核对本版设计')
  confirm.disabled=true
  preview.onclick=run(async()=>{
    const gen=epoch,res=await fetch('preview/'+uri)
    if(!res.ok)throw Error('STALE_PROOF')
    const {pages}=await res.json()
    if(gen!==epoch)return
    showPages(pages)
    confirm.disabled=false
  })
  confirm.onclick=run(async()=>{
    if(!window.confirm('R'+data.revision+' · '+p.sha256.slice(0,12)+'\n'+t('Confirm this review and enable download?','确认已核对本版图纸并开放下载？')))return
    await post('confirm',{...scope(),request_id:crypto.randomUUID(),handoff:{action:'confirm',approved:true,ticket:p.ticket,sha256:p.sha256}})
    await load()
  })
  buttons.append(preview)
  if(!p.confirmed)buttons.append(confirm)
  else{
    const link=document.createElement('a')
    link.className='primary';link.href='download/'+uri;link.textContent=t('Download reviewed PDF','下载已核对图纸 PDF')
    buttons.append(link)
  }
}
async function draft(body){
  clear();msg(t('Recalculating…','正在复算…'))
  const id=draftId,gen=epoch,p=await post('draft',{...scope(),...body})
  if(gen!==epoch||id!==draftId)return
  pending=p.preview_sha256
  const {before,after}=p.changes,key=$('part').value
  const a=before?.spans[key],b=after.spans[key]
  const cells=(after.openings??[]).map(([id,w,h,d])=>{
    const prev=before.openings?.find(c=>c[0]===id)
    const format=(x,y,z)=>fmt(x)+' × '+fmt(y)+' mm · '+t('deflection ','挠度 ')+fmt(z)+' mm'
    return id+' '+(prev?format(...prev.slice(1))+' → ':'')+format(w,h,d)
  })
  const metrics=[...cells,p.changes.pages?t('Drawing pages ','受影响图页 ')+p.changes.pages.join(', '):'',a&&b?key+' · '+t('Net span ','净跨度 ')+fmt(a.span_mm)+' → '+fmt(b.span_mm)+' mm':'',
    a?.deflection_mm!=null&&b?.deflection_mm!=null?t('Deflection ','挠度 ')+fmt(a.deflection_mm)+' → '+fmt(b.deflection_mm)+' mm':'',
    t('All operations ','工序总数 ')+before.operations+' → '+after.operations,
    t('Calculations ','计算应用 ')+before.applications+' → '+after.applications].filter(Boolean)
  $('diff').textContent=dims(data.observed.dimensions_mm)+' → '+dims(p.changes.dimensions_mm)+'\n'+[...p.changes.parts,...p.changes.connections].join(', ')+
     '\n'+metrics.join('\n')+'\n'+t('Affected operations ','受影响工序 ')+p.changes.operations.length+' · '+term(p.status)+' · '+t('Issues ','问题 ')+p.blockers.length+
    p.blockers.filter(x=>x.status==='FAIL').map(x=>'\n'+issue(x)).join('')
  $('diff').hidden=false;$('apply').disabled=!!data.fabrication&&p.status==='FAIL';msg(t('Preview only. Current revision unchanged.','当前是修改预览，尚未写入。'))
}
$('draft').onclick=run(async()=>{
  const values=[...$('edit').querySelectorAll('input[type=number]')].map(f=>f.valueAsNumber)
  if(!values.every(Number.isFinite))throw Error('INVALID_DIMENSION')
  const changes=data.inputs.panels?{panels:{[$('part').value]:{offset_mm:values[0]}}}:data.inputs.parts?{parts:{[$('part').value]:{size_mm:values}}}:Object.fromEntries(['width_mm','height_mm','depth_mm','thickness_mm','band_mm'].map((k,i)=>[k,values[i]]))
  for(const f of $('edit').querySelectorAll('input[data-joint]')){
    const {joint,key}=f.dataset
    if(f.value===data.inputs.connections[joint].preinstall.limit[key])continue
    changes.connections??=Object.create(null)
    changes.connections[joint]??={preinstall:{limit:{}}}
    changes.connections[joint].preinstall.limit[key]=f.value
  }
  const level=$('edit').querySelector('[data-level]')
  const rebuild={changes}
  if(level&&level.valueAsNumber!==data.levels_mm[level.dataset.level]){
    const levels_mm=data.levels_mm.slice()
    levels_mm[level.dataset.level]=level.valueAsNumber
    rebuild.fabrication={...data.fabrication,levels_mm}
  }
  await draft({rebuild})
})
$('restore').onclick=run(()=>draft({restore_revision:+$('past').value}))
$('apply').onclick=run(async()=>{const pin=pending;clear();msg(t('Saving…','正在保存…'));await post('apply',{project_id:data.project_id,preview_sha256:pin});await load()})
$('compare').onclick=run(async()=>{const r=await post('observe',{...scope(),observation:{operation:'compare',base_revision:+$('past').value}});$('comparison').textContent='Δ XYZ '+dims(r.dimensions_delta_mm)})
const updates=new BroadcastChannel('i2p-drawings')
async function refreshDelivery(id){
  if(data?.project_id!==id)return
  const gen=epoch,state=await post('state',{project_id:id})
  if(gen!==epoch)return
  if(state.revision_sha256!==data.revision_sha256){
    $('actions').replaceChildren()
    $('pdf').hidden=true
    $('pdfState').textContent=t('Revision changed. Reload.','版本已变化，请刷新。')
    return
  }
  Object.assign(data,{delivery:state.delivery,pdf:state.pdf,blockers:state.blockers})
  delivery()
}
updates.onmessage=e=>run(()=>refreshDelivery(e.data))()
$('share').onclick=run(async()=>{
  const id=data.project_id
  await post('share',{...scope(),selection:{mesh:$('part').value,request:$('request').value,delivery:$('deliveryScope').value||undefined}})
  updates.postMessage(id)
  await refreshDelivery(id)
  $('deliveryScope').value=''
  msg(t('Shared on this revision','已在本版共享'))
})
$('part').onchange=()=>{select();paint()}
$('isolate').onclick=()=>{for(const m of meshes)m.visible=m.name===$('part').value;paint()}
$('hide').onclick=()=>{for(const m of meshes)if(m.name===$('part').value)m.visible=false;paint()}
$('reset').onclick=()=>{for(const m of meshes)m.visible=true;paint()}
$('cut').oninput=()=>{if(renderer){renderer.clippingPlanes=$('cut').value==='100'?[]:[new T.Plane(new T.Vector3(0,0,-1),low+scale*+$('cut').value/100)];paint()}}
$('measure').onclick=()=>{points=[];$('distance').textContent=t('Choose two points','请选择两个点')}
document.querySelector('canvas').onclick=e=>{
  if(!meshes.length)return
  const rect=e.target.getBoundingClientRect(),ray=new T.Raycaster()
  ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),camera)
  const hit=ray.intersectObjects(meshes.filter(m=>m.visible)).find(h=>renderer.clippingPlanes.every(p=>p.distanceToPoint(h.point)>=0))
  if(!hit)return
  $('part').value=hit.object.name;select();paint()
  if(points){
    points.push(hit.point)
    if(points.length===2){$('distance').textContent='≈ '+fmt(points[0].distanceTo(points[1]))+' mm';points=null}
  }
}
$('ref').onclick=()=>$('ref').classList.toggle('large')
$('projects').onchange=run(load)
$('reload').onclick=run(load)
$('lang').onclick=run(async()=>{zh=!zh;localStorage.setItem('language',zh?'zh':'en');lang();if(data)await load()})
lang()
await run(async()=>{
  const list=await (await fetch('projects')).json()
  $('projects').replaceChildren(...list.map(p=>new Option(p.brief+' · '+p.project_id.slice(0,7),p.project_id)))
  if(list.length)await load()
  else msg(t('Start a design in your agent and refresh.','请在宿主中创建设计后刷新。'))
})()
