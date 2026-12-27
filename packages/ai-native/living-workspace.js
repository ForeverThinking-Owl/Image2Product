// Image2Product Workspace 2.0 Client — Product-First Minimalist UI + Generalized Native WebGL 2 Studio PBR.
// Strictly connected to real LivingProductState, OCCT WASM GLB meshes, immutable DesignRevisions,
// candidates, reference images, live AI evolution, and revision-bound PDF/STEP/GLB downloads.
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
let draftSeq = 0
let draftDigest = null
let selectedFeatureCtx = null
let lastTimingTelemetry = {}
let revisionHistory = []
let historyCursor = 0 // 0 = latest HEAD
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
  if (!['state', 'mesh', 'select-candidate'].includes(path) && (!viewed || viewed.readOnly)) throw new Error('预览只读，请先返回当前设计')
  if (path === 'local-edit' || path === 'update-param') {
    payload.expected_draft_seq ??= draftSeq
    payload.expected_draft_digest ??= draftDigest
  }
  const r = await fetch(`./${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const data = await r.json()
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP_${r.status}`)
  return data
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
  $('panel').hidden = true
  currentPanel = ''
  all('.tools button:not(#dimsToggle)').forEach(b => b.classList.remove('on'))
  if (renderer) {
    renderer.setPanelOpen(false)
    renderer.setSelectedIndex(-1)
    updateSelectionChip()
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

function pickPaletteForProduct() {
  const pType = livingState?.product_type || ''
  if (pType === 'stepped_6_bay_bookcase') {
    const validWood = allMaterials.filter(m => m.industry === 'panel_furniture' && Number(m.thickness_mm ?? 18) >= 15)
    const defaultId = livingState?.material_assignments?.default_material_id || validWood[0]?.id || 'METSA_BIRCH_18'
    const presetFinishes = [
      { id: defaultId, name: '浅橡木 (18mm)', color_hex: '#bd8e60', finish: 'CLEAR_MATTE' },
      { id: defaultId, name: '暖胡桃', color_hex: '#855539', finish: 'WALNUT_STAIN' },
      { id: defaultId, name: '奶油白', color_hex: '#f1ebde', finish: 'MATTE_LACQUER' },
      { id: defaultId, name: '鼠尾草绿', color_hex: '#899685', finish: 'SATIN_PAINT' },
      { id: defaultId, name: '炭黑', color_hex: '#383531', finish: 'CHARCOAL_STAIN' }
    ]
    return presetFinishes
  }
  const preferred = [
    'AL_6061_ANODIZED_DARK_GREY',
    'AL_6061_ANODIZED_TITANIUM_GREY',
    'AL_6061_ANODIZED_OBSIDIAN',
    'AL_6061_ANODIZED',
    'SS_304_BRUSHED',
    'BRUSHED_BRASS_ACCENT'
  ]
  const out = preferred.map(id => allMaterials.find(m => m.id === id)).filter(Boolean)
  return out.length ? out : allMaterials.slice(0, 6)
}

function renderMaterialSwatches() {
  const box = q('.mat')
  box.innerHTML = ''
  const palette = pickPaletteForProduct()
  const activeMat =
    (renderer && renderer.selectedIndex >= 0 && renderer.partList[renderer.selectedIndex]?.cmf?.material_id) ||
    livingState?.material_assignments?.default_material_id

  palette.forEach(mat => {
    const b = document.createElement('button')
    b.setAttribute('aria-label', mat.name)
    b.dataset.tip = mat.name
    b.dataset.materialId = mat.id
    b.style.backgroundColor = mat.color_hex || '#8a929a'
    b.setAttribute('aria-pressed', String(activeMat === mat.id))
    b.onclick = async () => {
      if (!currentProjectId || !livingState?.active_candidate?.candidate_id) return
      const t0 = performance.now()
      const selPart = renderer && renderer.selectedIndex >= 0 ? renderer.partList[renderer.selectedIndex] : null
      // Instant optimistic local UI feedback (< 5 ms)
      showTip(`正在应用材质 ${mat.name}${selPart ? ` (${selPart.id})` : ''}…`, 4000)
      try {
        const res = await apiPost('local-edit', {
          project_id: currentProjectId,
          candidate_id: livingState.active_candidate.candidate_id,
          local_op: {
            op: 'set_appearance',
            target: selPart ? { part_id: selPart.id } : {},
            material_id: mat.id,
            color_hex: mat.color_hex,
            finish: mat.finish
          }
        })
        if (res.ok && res.state) {
          viewed.draft = true
          $('rev').textContent = '草稿'
          livingState = res.state
          activeCandidateFull = res.active_candidate_full ?? activeCandidateFull
          featuresByPart = res.features_by_part ?? featuresByPart
          draftSeq = res.draft_seq ?? draftSeq
          draftDigest = res.draft_digest ?? draftDigest
          if (renderer && res.state.cmf_by_part) {
            renderer.updateCmfOnly(res.state.cmf_by_part)
          }
          renderMaterialSwatches()
          const dt = +(performance.now() - t0).toFixed(1)
          lastTimingTelemetry.last_appearance_ms = dt
          showTip(`已更新外观 · ${mat.name} (${dt} ms · 零实体重建)`)
        }
      } catch (err) {
        showTip(`材质更新失败: ${err.message}`, 4000)
      }
    }
    box.append(b)
  })
}

function updateHeader() {
  const name =
    activeCandidateFull?.parameters?.display_name ||
    activeCandidateFull?.label ||
    livingState?.product_type ||
    'Image2Product'
  $('productName').textContent = name.slice(0, 32)
  const revRow = revisionHistory[historyCursor]
  const revNum = revRow ? revRow.revision : (livingState?.current_revision?.revision ?? 0)
  $('rev').textContent = `R${revNum}`
  $('undo').disabled = historyCursor >= revisionHistory.length - 1
  $('redo').disabled = historyCursor <= 0
  document.title = `${name} · Image2Product`
}

async function loadProject(projectId, { revisionSha = null, previewCandidateId = null, liveDraft = false } = {}) {
  if (!projectId) return
  const epoch = ++loadingEpoch
  viewed = null
  currentProjectId = projectId
  const stRes = await apiPost('state', { project_id: projectId })
  if (epoch !== loadingEpoch) return
  livingState = stRes.state
  activeCandidateFull = stRes.active_candidate_full
  featuresByPart = stRes.features_by_part || {}
  draftSeq = Number(stRes.draft_seq ?? 0)
  draftDigest = stRes.draft_digest ?? null
  revisionHistory = stRes.history || []
  referenceImages = stRes.reference_images || []
  allMaterials = stRes.materials || []
  if (!revisionSha) historyCursor = 0

  // Re-anchor selected feature after rebuild only while a part is actively selected!
  if (renderer && renderer.selectedIndex >= 0 && selectedFeatureCtx?.part_id && selectedFeatureCtx?.feature_id) {
    const refreshed = (featuresByPart[selectedFeatureCtx.part_id]?.features ?? []).find(
      f => f.feature_id === selectedFeatureCtx.feature_id
    )
    if (refreshed) {
      selectedFeatureCtx = { ...selectedFeatureCtx, feature: refreshed, status: 'RESOLVED' }
      if (renderer) renderer.setSelectedFeature(selectedFeatureCtx)
    } else {
      selectedFeatureCtx = { ...selectedFeatureCtx, feature: null, status: 'UNRESOLVED' }
      if (renderer) renderer.setSelectedFeature(null)
    }
  }

  updateHeader()
  renderMaterialSwatches()

  const head = livingState.current_revision
  const useDraftMesh = !revisionSha && !previewCandidateId && activeCandidateFull &&
    (liveDraft || activeCandidateFull.status !== 'COMMITTED' || activeCandidateFull.committed_revision_sha256 !== head?.revision_sha256)
  const pin = revisionSha || head?.revision_sha256
  const entry = revisionHistory.find(row => row.sha256 === pin)
  if (renderer && (livingState.current_revision?.revision > 0 || previewCandidateId || useDraftMesh)) {
    const meshRes = await apiPost('mesh', {
      project_id: projectId,
      ...(!useDraftMesh && !previewCandidateId ? { revision_sha256: pin } : {}),
      ...(previewCandidateId ? { candidate_id: previewCandidateId, preview_candidate: true } : {}),
      ...(!revisionSha && !previewCandidateId && useDraftMesh ? { candidate_id: livingState.active_candidate.candidate_id, live_draft: true } : {})
    })
    if (epoch !== loadingEpoch) return
    viewed = { draft: Boolean(useDraftMesh || previewCandidateId), readOnly: Boolean(previewCandidateId || (revisionSha && revisionSha !== head.revision_sha256)), pin, revision: entry?.revision }
    $('rev').textContent = viewed.draft ? '草稿' : 'R' + viewed.revision
    if (meshRes.features_by_part) featuresByPart = meshRes.features_by_part
    renderer.setMeshData({
      trisByPart: meshRes.meshes,
      cmfByPart: meshRes.cmf_by_part || livingState.cmf_by_part || {},
      state: livingState
    })
    updateZoomLabel()
  }
  if (currentPanel) showPanel(currentPanel)
}

function makeMenuItem(target, label, fn, ic = null, active = false) {
  const b = document.createElement('button')
  b.className = 'item' + (active ? ' on' : '')
  if (ic) b.innerHTML = icon(ic)
  b.append(document.createTextNode(label))
  b.onclick = () => { hideMenu(); fn() }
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
    ref: '原始参考图'
  }
  panel.innerHTML = `<h3>${titles[kind]}<button id="closePanel" class="close" aria-label="关闭">${icon('close')}</button></h3><div id="inner"></div>`
  $('closePanel').onclick = closePanel
  const root = $('inner')

  if (kind === 'edit') {
    const dims = renderer ? renderer.bounds.size.join(' × ') + ' mm' : '-'
    const bodyEnv = activeCandidateFull?.compiled_summary?.body_envelope_mm
    const comp = livingState?.completion_state?.label || 'In Progress'
    const numericParams = Object.entries(activeCandidateFull?.parameters ?? {})
      .filter(([k, v]) => typeof v === 'number' && !/scale/i.test(k))
      .slice(0, 7)

    root.innerHTML = `
      <small>整体包络 (W × D × H)</small>
      <p style="font-weight:600;margin-top:2px">${dims}</p>
      ${bodyEnv ? `<small>主体包络 (不含突出件): ${bodyEnv.join(' × ')} mm</small><br>` : ''}
      <small>状态: ${comp} · R${livingState?.current_revision?.revision ?? 0}</small>
      <hr>
      <div id="paramFields"></div>
      <button id="applyParams" class="dark apply-btn">应用并重建几何</button>
      <hr>
      <small>工程验证: 几何 ${livingState?.verification_status?.active_candidate_geometry ?? '-'} · 工程 ${livingState?.verification_status?.active_candidate_engineering ?? '-'}</small>
    `
    const pf = $('paramFields')
    if (!numericParams.length) {
      pf.innerHTML = '<small>当前为特征驱动自定义产品，可通过下方自然语言修改尺寸与局部结构。</small>'
      $('applyParams').hidden = true
    } else {
      for (const [k, v] of numericParams) {
        const lbl = document.createElement('label')
        lbl.innerHTML = `<span>${k}</span><span><input type="number" step="1" data-key="${k}" value="${v}"> mm</span>`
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
          await apiPost('update-param', {
            project_id: currentProjectId,
            candidate_id: livingState.active_candidate.candidate_id,
            changes
          })
          await loadProject(currentProjectId, { liveDraft: true })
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
      const img = referenceImages[0]
      root.innerHTML = `
        <img src="${img.url}" alt="原始参考图片" style="width:100%;border-radius:10px;border:var(--hair)">
        <p style="font-size:12px;margin:8px 0 4px">${img.original_name} (${img.width_px}×${img.height_px})</p>
        <small>SHA-256: ${img.sha256.slice(0, 16)}… · 单图未注明尺寸及内部结构保留为 UNKNOWN 或设计提案。</small>
      `
    } else {
      root.innerHTML = '<small>当前项目未附加原始参考图片。</small>'
    }
  }
}

function selectPart(idx) {
  if (!renderer) return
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
        historyCursor = i
        await loadProject(currentProjectId, { revisionSha: r.sha256 })
        showTip(`查看历史版本 R${r.revision}`)
      }, i === historyCursor ? 'check' : null, i === historyCursor)
    })
  }
  const cands = livingState?.candidates_summary ?? []
  if (cands.length > 1) {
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
    projects.slice(0, 8).forEach(p => {
      makeMenuItem(m, `项目: ${p.brief.slice(0, 18)}`, () => loadProject(p.project_id), p.project_id === currentProjectId ? 'check' : 'box')
    })
  }
})

// Undo / Redo across real immutable Revision History
$('undo').onclick = async () => {
  if (historyCursor < revisionHistory.length - 1) {
    historyCursor++
    await loadProject(currentProjectId, { revisionSha: revisionHistory[historyCursor].sha256 })
    showTip(`查看上一版本 R${revisionHistory[historyCursor].revision}`)
  }
}
$('redo').onclick = async () => {
  if (historyCursor > 0) {
    historyCursor--
    await loadProject(currentProjectId, { revisionSha: revisionHistory[historyCursor].sha256 })
    showTip(`查看版本 R${revisionHistory[historyCursor].revision}`)
  }
}

async function confirmDraft() {
  const project_id = currentProjectId
  const candidate_id = livingState.active_candidate.candidate_id
  const preview = await apiPost('preview-draft', { project_id, candidate_id })
  if (project_id !== currentProjectId || !viewed?.draft || viewed.readOnly) throw new Error('视图已改变')
  const prompt = ['确认将草稿提交为正式设计版本？', candidate_id,
    preview.bounds_mm.join(' × ') + ' mm', '工程校核 ' + preview.engineering_status,
    '预览 ' + preview.preview_sha256.slice(0, 12), '仅保存设计，不授权生产。'].join('\n')
  if (!window.confirm(prompt)) return { ok: false, cancelled: true }
  const res = await apiPost('commit-draft', { project_id, candidate_id, confirmed: true,
    preview_sha256: preview.preview_sha256, decision_id: preview.decision_id })
  await loadProject(project_id)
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
    renderer.captureSnapshotCanvas().toBlob(blob => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `image2product-R${viewed.revision}.png`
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

// Bottom AI natural language form -> non-blocking concurrent local edit / evolve_product with monotonic draft_seq guard
let clientReqEpoch = 0
$('cmdForm').onsubmit = async e => {
  e.preventDefault()
  const text = $('cmd').value.trim()
  if (!text || !currentProjectId) return
  $('cmd').blur()
  $('cmd').value = ''
  const myEpoch = ++clientReqEpoch
  const t0 = performance.now()
  showTip(`正在执行: ${text.slice(0, 28)}…`, 8000)
  const selPart = renderer && renderer.selectedIndex >= 0 ? renderer.partList[renderer.selectedIndex] : null
  const selCtx = selPart
    ? {
        part_id: selPart.id,
        feature_id: selectedFeatureCtx?.feature_id ?? null,
        face_frame: selectedFeatureCtx?.face_frame ?? null,
        hit_world_mm: selectedFeatureCtx?.hit_world_mm ?? null,
        hit_normal: selectedFeatureCtx?.hit_normal ?? null,
        draft_seq: draftSeq,
        draft_digest: draftDigest,
        revision_sha256: livingState?.current_revision?.revision_sha256
      }
    : null
  try {
    const res = await apiPost('chat', {
      project_id: currentProjectId,
      message: text,
      selection_context: { ...selCtx, candidate_id: livingState.active_candidate?.candidate_id, draft_seq: draftSeq, draft_digest: draftDigest, revision_sha256: livingState.current_revision?.revision_sha256 }
    })
    // Guard against late out-of-order responses overwriting newer edits on canvas!
    if (myEpoch < clientReqEpoch && (res.draft_seq ?? 0) < draftSeq) {
      return
    }
    const dt = +(performance.now() - t0).toFixed(1)
    lastTimingTelemetry.last_chat_edit_ms = dt
    if (res.draft_seq != null) draftSeq = res.draft_seq
    if (res.draft_digest) draftDigest = res.draft_digest
    if (res.appearance_only && res.state?.cmf_by_part && renderer) {
      viewed.draft = true
      $('rev').textContent = '草稿'
      livingState = res.state
      renderer.updateCmfOnly(res.state.cmf_by_part)
      renderMaterialSwatches()
      showTip(`已更新外观 (${dt} ms · 零重建)`, 3500)
      return
    }
    await loadProject(currentProjectId, { liveDraft: true })
    showTip(
      res.ok
        ? `${res.stop_reason || '已更新'} (${dt} ms · draft #${draftSeq})`
        : `已保护原模型 (${res.error || 'Recovered'})`,
      4200
    )
  } catch (err) {
    showTip(`修改失败: ${err.message}`, 4500)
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
  if (pressPt && e.detail < 2 && !document.body.classList.contains('solo') && renderer) {
    const picked = renderer.pickAt(e.clientX, e.clientY, featuresByPart)
    if (picked) {
      renderer.setSelectedIndex(picked.index)
      if (picked.feature_status === 'RESOLVED' && picked.feature) {
        selectedFeatureCtx = {
          status: 'RESOLVED',
          part_id: picked.id,
          feature_id: picked.feature.feature_id,
          global_id: picked.feature.global_id,
          feature: picked.feature,
          face_frame: picked.face_frame,
          hit_world_mm: picked.hit_world_mm,
          hit_normal: picked.hit_normal,
          css_px: picked.css_px,
          dpr: picked.dpr,
          exploded: picked.exploded,
          draft_seq: draftSeq,
          revision_sha256: livingState?.current_revision?.revision_sha256
        }
        renderer.setSelectedFeature(selectedFeatureCtx)
        showTip(`已选中特征 · ${picked.id}::${picked.feature.feature_id} (Ø${picked.feature.diameter_mm} mm · 局部横轴已高亮)`)
      } else if (picked.feature_status === 'AMBIGUOUS') {
        selectedFeatureCtx = { status: 'AMBIGUOUS', part_id: picked.id, candidates: picked.feature_candidates }
        renderer.setSelectedFeature(null)
        renderer.setAmbiguousFeatures(picked.feature_candidates)
        showTip(`存在多个对称候选特征 (${picked.feature_candidates.map(f => f.feature_id).join(', ')})，请精确点击目标孔`, 4000)
      } else {
        selectedFeatureCtx = {
          status: 'PART_ONLY',
          part_id: picked.id,
          feature_id: null,
          face_frame: picked.face_frame,
          hit_world_mm: picked.hit_world_mm,
          hit_normal: picked.hit_normal,
          draft_seq: draftSeq,
          revision_sha256: livingState?.current_revision?.revision_sha256
        }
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
  getDraftMeta: () => ({ draft_seq: draftSeq, draft_digest: draftDigest, timing: lastTimingTelemetry }),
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
  applyLocalEdit: async (local_op, opts = {}) => {
    const res = await apiPost('local-edit', {
      project_id: currentProjectId,
      candidate_id: livingState?.active_candidate?.candidate_id,
      local_op,
      ...opts
    })
    if (res.ok) {
      livingState = res.state ?? livingState
      activeCandidateFull = res.active_candidate_full ?? activeCandidateFull
      featuresByPart = res.features_by_part ?? featuresByPart
      draftSeq = res.draft_seq ?? draftSeq
      draftDigest = res.draft_digest ?? draftDigest
      if (res.meshes && renderer) {
        renderer.setMeshData({
          trisByPart: res.meshes,
          cmfByPart: livingState.cmf_by_part || {},
          state: livingState
        })
      } else if (res.appearance_only && renderer && livingState?.cmf_by_part) {
        renderer.updateCmfOnly(livingState.cmf_by_part)
      }
      renderMaterialSwatches()
    }
    return res
  },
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
