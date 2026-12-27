// Image2Product Workspace 2.0 Client — Product-First Minimalist UI + Generalized Native WebGL 2 Studio PBR.
// Strictly connected to real LivingProductState, OCCT WASM GLB meshes, immutable DesignRevisions,
// candidates, reference images, host requests, and revision-bound PDF/STEP/GLB downloads.
import { CAMERA_VIEWS, createWebGL2StudioRenderer } from './workspace-webgl2.js'

const $ = id => document.getElementById(id)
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
let expFrame = 0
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
  if (!['state', 'mesh', 'select-candidate', 'review-limits'].includes(path) && (!viewed || viewed.readOnly)) throw new Error('预览只读，请先返回当前设计')
  const r = await fetch(`./${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const data = await r.json()
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP_${r.status}`)
  return data
}

async function applyEdit(path, changes) {
  const source = viewed
  if (!source || source.readOnly) throw Error('预览只读，请先返回当前设计')
  try {
    return await apiPost(path, {
      ...changes, ...source.stamp, project_id: currentProjectId, candidate_id: source.candidateId
    })
  } finally {
    // Failed edits can also change the pending review without moving the draft.
    if (source === viewed) await loadProject(currentProjectId, { liveDraft: true })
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
  selectedFeatureCtx = null
  $('panel').hidden = true
  currentPanel = ''
  all('.tools button:not(#dimsToggle)').forEach(b => b.classList.remove('on'))
  if (renderer) {
    renderer.setPanelOpen(false)
    renderer.setSelectedIndex(-1)
    updateSelectionChip()
    renderMaterialSwatches()
    if (renderer.explode > 0.01) animateExplode(0)
  }
}

function updateSelectionChip() {
  const chip = $('selChip')
  if (!renderer || renderer.selectedIndex < 0) {
    chip.hidden = true
    chip.textContent = ''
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

function renderMaterialSwatches() {
  const box = q('.mat')
  box.innerHTML = ''
  if (!viewed || viewed.readOnly) return
  const colors = new Set()
  const palette = [], repeats = []
  for (const mat of allMaterials) {
    const color = mat.color_hex?.toLowerCase()
    if (colors.has(color)) repeats.push(mat)
    else { colors.add(color); palette.push(mat) }
  }
  palette.push(...repeats)
  const activeMat =
    (renderer && renderer.selectedIndex >= 0 && renderer.partList[renderer.selectedIndex]?.cmf?.material_id) ||
    livingState?.material_assignments?.default_material_id

  palette.forEach(mat => {
    const b = document.createElement('button')
    b.setAttribute('aria-label', mat.name)
    b.title = mat.name
    b.dataset.materialId = mat.id
    b.style.backgroundColor = mat.color_hex || '#8a929a'
    b.setAttribute('aria-pressed', String(activeMat === mat.id))
    b.onclick = async () => {
      if (!currentProjectId || !livingState?.active_candidate?.candidate_id) return
      const t0 = performance.now()
      const selPart = renderer && renderer.selectedIndex >= 0 ? renderer.partList[renderer.selectedIndex] : null
      if (!selPart) return showTip('请先选择要修改的零件',3000)
      const {parts_spec,part_patches}=activeCandidateFull.parameters
      if(!parts_spec.some(p=>p.id===selPart.id) && !part_patches?.[selPart.id])
        return showTip('此零件由连接自动生成，请通过宿主 Agent 修改连接定义。',4000)
      showTip(`正在应用材质 ${mat.name} (${selPart.id})…`,4000)
      try {
        const res = await applyEdit('local-edit', {
          local_op: {
            op: 'set_appearance',
            target: { part_id: selPart.id },
            material_id: mat.id,
            color_hex: mat.color_hex,
            finish: mat.finish
          }
        })
        if (res.ok) {
          const dt = +(performance.now() - t0).toFixed(1)
          lastTimingTelemetry.last_appearance_ms = dt
          showTip(`已更新外观 · ${mat.name} (${dt} ms)`)
        }
      } catch (err) {
        showTip(`材质更新失败: ${err.message}`, 4000)
      }
    }
    box.append(b)
  })
}

function updateHeader() {
  const name = viewed?.name || 'Image2Product'
  $('productName').textContent = name.slice(0, 32)
  $('rev').textContent = !viewed ? '未预览' : viewed.previewCandidateId ? '候选预览' : viewed.draft ? '草稿' : 'R' + viewed.revision
  $('undo').disabled = !viewed || historyCursor >= revisionHistory.length - 1
  $('redo').disabled = historyCursor <= 0
  $('cmd').disabled = $('go').disabled = !viewed || viewed.readOnly
  $('cmd').placeholder = viewed?.readOnly ? '预览只读，请先返回当前设计' : '记录修改请求，交给宿主 Agent 处理'
  document.title = name === 'Image2Product' ? name : `${name} · Image2Product`
}

async function loadProject(projectId, { revisionSha = null, previewCandidateId = null, liveDraft = false } = {}) {
  if (!projectId) return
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
  renderer?.setMeshData({})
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
    const accept=window.confirm(['确认修改尺寸上限？','将作废旧预览，保留已提交版本。',...summary,...affected].join('\n'))
    await apiPost('review-limits',{project_id:projectId,review_id:review.id,accept})
    if (epoch === loadingEpoch) return loadProject(projectId)
    return
  }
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
        trisByPart: mesh.meshes, cmfByPart: mesh.cmf_by_part,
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
      previewCandidateId, candidateId: mesh.candidate_id, partIds, pin, revision: mesh.revision,
      review:mesh.visual_review,geometry:mesh.geometry_status,engineering:mesh.engineering_checks,stale:mesh.checks_stale,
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
    renderMaterialSwatches()
    updateZoomLabel()
  }
  if (currentPanel) showPanel(currentPanel)
}

function makeMenuItem(target, label, fn, ic = null, active = false) {
  const b = document.createElement('button')
  b.className = 'item' + (active ? ' on' : '')
  if (ic) b.innerHTML = icon(ic)
  b.append(document.createTextNode(label))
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
      <small>整体包络 (W × D × H)</small>
      <p style="font-weight:600;margin-top:2px">${dims}</p>
      ${bodyEnv ? `<small>主体包络 (不含突出件): ${bodyEnv.join(' × ')} mm</small><br>` : ''}
      <small>状态: ${comp} · ${$('rev').textContent}</small>
      <hr>
      <div id="paramFields"></div>
      <button id="applyParams" class="dark apply-btn">应用并重建几何</button>
      <hr>
      <small>工程验证: 几何 ${livingState?.verification_status?.active_candidate_geometry ?? '-'} · 工程 ${livingState?.verification_status?.active_candidate_engineering ?? '-'}</small>
    `
    reviewPanel(root)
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
        input.value=v
        lbl.append(title,input,k.endsWith('_mm')?' mm':' ×')
        pf.append(lbl)
      }
      $('applyParams').onclick = async () => {
        if (busy) return
        const changes = {}
        pf.querySelectorAll('input[data-key]').forEach(inp => {
          const val = Number(inp.value)
          if (Number.isFinite(val)) changes[inp.dataset.key] = val
        })
        busy = true
        showTip('正在通过 OCCT WASM 重建草稿…', 10000)
        try {
          await applyEdit('update-param', { changes })
          showTip("已更新草稿，请在导出菜单确认提交")
        } catch (err) {
          showTip(`参数更新失败: ${err.message}`, 4000)
        } finally {
          busy = false
        }
      }
    }
  } else if (kind === 'structure') {
    const parts = renderer ? renderer.partList : []
    root.innerHTML = `
      <small>${parts.length} 个独立 OCCT 实体</small>
      <label for="explodeChk">拆解视图<input type="checkbox" id="explodeChk" ${renderer && renderer.explode > 0.5 ? 'checked' : ''}></label>
      <div id="list"></div>
      <small>点击零件高亮并绑定自然语言修改上下文</small>
    `
    $('explodeChk').onchange = e => {
      if (renderer.dimsOn) toggleDims()
      if (e.target.checked) animateView('iso')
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

function toggleDims() {
  if (!renderer) return
  const next = !renderer.dimsOn
  renderer.setDimsOn(next)
  if (next) { closePanel(); animateView('iso') }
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
  if (revisionHistory.length) {
    revisionHistory.forEach((r, i) => {
      makeMenuItem(m, `R${r.revision}  ${r.sha256.slice(0, 8)}`, async () => {
        await loadProject(currentProjectId, { revisionSha: r.sha256 })
        showTip(`查看历史版本 R${r.revision}`)
      }, i === historyCursor ? 'check' : null, i === historyCursor)
    })
  }
  const cands = livingState?.candidates_summary ?? []
  if (!viewed || viewed.readOnly) makeMenuItem(m, '返回当前设计', () => loadProject(currentProjectId))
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

async function confirmDraft() {
  if (!viewed?.draft || viewed.readOnly) throw Error('请刷新当前草稿')
  const project_id = currentProjectId
  const { stamp, candidateId: candidate_id, partIds } = viewed
  renderer.assertRendered(partIds)
  const failure = activeCandidateFull.last_local_failure
  if (failure?.blocking) {
    const target = [failure.target?.part_id, failure.target?.feature_id].filter(Boolean).join(' / ')
    if (!failure.request_id) throw Error('请先修复失败的修改')
    if (!window.confirm([`修改失败 · ${failure.op} ${target}`, failure.reason || failure.error,
      '本次修改未生效。放弃这次失败的修改并继续预览现有草稿？'].join('\n'))) return { ok: false, cancelled: true }
  }
  let preview
  try {
    preview = await apiPost('preview-draft', {
      project_id, candidate_id, ...stamp,
      ...(failure?.blocking ? { discard_failure_request_id: failure.request_id } : {})
    })
  } catch (err) {
    if (stamp === viewed?.stamp) await loadProject(project_id)
    if (err.message === 'UNRESOLVED_LOCAL_EDIT') throw Error('仍有失败的修改，请修复或重新预览并逐条确认')
    throw err
  }
  if (stamp !== viewed?.stamp || candidate_id !== preview.candidate_id) throw Error('视图已改变')
  renderer.assertRendered(preview.part_ids)
  if (!Array.isArray(preview.bounds_mm) || preview.bounds_mm.length !== 3 ||
      !preview.bounds_mm.every((v, i) => Number.isFinite(v) && Math.abs(v - renderer.bounds.size[i]) <= 1e-5)) {
    throw Error('预览和 STEP 复核的整体包络不一致，请刷新模型')
  }
  if (failure?.blocking) activeCandidateFull.last_local_failure = null
  const failures = preview.dfm_failures ?? []
  const prompt = ['确认将草稿提交为正式设计版本？', candidate_id,
    preview.bounds_mm.join(' × ') + ' mm', '工程校核 ' + preview.engineering_status,
    ...(failures.length ? [`警告：${failures.length} 项制造可行性检查（DFM）未通过，请在生产前解决。`,
      ...failures.slice(0, 5).map(f => `${f.part_id} · ${f.check_id}`)] : []),
    '预览 ' + preview.preview_sha256.slice(0, 12), '仅保存设计，不授权生产。'].join('\n')
  if (!window.confirm(prompt)) {
    await apiPost('reject-draft',{project_id,candidate_id,...stamp,decision_id:preview.decision_id,preview_sha256:preview.preview_sha256})
    return { ok:false,cancelled:true }
  }
  const res = await apiPost('commit-draft', { project_id, candidate_id,...stamp, confirmed: true,
    preview_sha256: preview.preview_sha256, decision_id: preview.decision_id })
  if (stamp === viewed?.stamp) await loadProject(project_id)
  return res
}

// Export dropdown: Real PDF Package, STEP, GLB, PNG, BOM CSV
$('export').onclick = () => openMenu($('export'), m => {
  if (!currentProjectId) return
  if (!viewed) return
  if (viewed.readOnly) makeMenuItem(m, '返回当前设计', () => loadProject(currentProjectId))
  if (viewed.draft) {
    if (!viewed.readOnly) makeMenuItem(m, '预览并确认提交草稿', () => confirmDraft().catch(e => showTip(e.message, 6000)))
    return
  }
  const suffix = '?revision=' + encodeURIComponent(viewed.pin)
  makeMenuItem(m, '下载 PDF 产品包', () => {
    window.open(`./download/${encodeURIComponent(currentProjectId)}/pdf` + suffix, '_blank')
    showTip('正在生成并下载经审计的 PDF 产品包…')
  }, 'sheet')
  makeMenuItem(m, '下载 STEP 工程实体', () => {
    window.open(`./download/${encodeURIComponent(currentProjectId)}/step` + suffix, '_blank')
  }, 'download')
  makeMenuItem(m, '下载 GLB 三维模型', () => {
    window.open(`./download/${encodeURIComponent(currentProjectId)}/glb` + suffix, '_blank')
  }, 'box')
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
  makeMenuItem(m, '下载零件清单 CSV', () => {
    const rows = (renderer?.partList ?? []).map(p => `${p.id},${p.cmf?.material_id || ''},${p.size.join('x')}`)
    const blob = new Blob(['\ufeffPartID,Material,Size_mm\r\n' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `bom-R${viewed.revision}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }, 'layers')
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

// Save an annotated request for the host agent.
$('cmdForm').onsubmit = async e => {
  e.preventDefault()
  const text = $('cmd').value.trim()
  if (!text || !viewed || viewed.readOnly) return
  const part = renderer.partList[renderer.selectedIndex]
  const hit = selectedFeatureCtx
  const ctx = selectionVersion()
  if (hit && (hit.part_id !== part?.id || !['PART_ONLY', 'RESOLVED'].includes(hit.status) ||
      Object.keys(ctx).some(k => hit[k] !== ctx[k]) ||
      (hit.status === 'RESOLVED' && (hit.feature_id !== hit.feature?.feature_id ||
        !featuresByPart[part.id]?.features?.includes(hit.feature))))) {
    return showTip('选区不明确或已变化，请重新选择目标')
  }
  if (part) ctx.part_id = part.id
  if (hit) {
    ctx.feature_id = hit.feature_id
    ctx.face_frame = hit.face_frame
    ctx.hit_world_mm = hit.hit_model_mm
    ctx.hit_normal = hit.hit_normal
  }
  $('cmd').blur()
  showTip('正在记录请求…', 3000)
  try {
    await apiPost('chat', { project_id: currentProjectId, message: text, selection_context: ctx })
    if ($('cmd').value.trim() === text) $('cmd').value = ''
    showTip('请求和选区已记录。请在宿主 Agent 中继续处理。', 5000)
  } catch (err) {
    showTip(`记录失败 ${err.message}`, 4500)
  }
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
    renderer.cam.pitch = Math.max(0.01, Math.min(1.52, renderer.cam.pitch + (cur[1] - prev[1]) * 0.0058))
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
  if (e.key === 'Escape') { document.body.classList.remove('solo'); closePanel(); hideMenu(); $('cmd').blur(); stopMotion(); return }
  if (e.target.matches('input,select')) return
  if (e.key.toLowerCase() === 'f') toggleSolo()
})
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
  setExplodeImmediate: v => { if (renderer) renderer.setExplode(v) },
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
