/**
 * Web deliverable: one self-contained HTML page that shows the locked model.
 *
 * Why everything is inlined as base64 -> blob URL: a page opened straight from
 * disk (file://) cannot import modules or fetch files next to it, because the
 * browser blocks both. Inline scripts plus blob-URL modules are the only thing
 * that runs there. That was verified in a real browser before this file existed.
 */
import fs from 'node:fs/promises'
import path from 'node:path'

export const VIEWER_ASSETS = [
  'three.core.js',
  'three.module.js',
  'GLTFLoader.js',
  'OrbitControls.js',
  'BufferGeometryUtils.js',
  'SkeletonUtils.js',
]

export const INLINE_MODEL_LIMIT = 18 * 1024 * 1024

/** Same camera directions the Blender renders use, in glTF/three axes. */
export const WEB_VIEWS = [
  { name: 'front', label: '正面 (front)', dir: [0, 0, 1] },
  { name: 'right', label: '右侧 (right)', dir: [1, 0, 0] },
  { name: 'top', label: '顶部 (top)', dir: [0, 1, 0] },
  { name: 'back', label: '背面 (back)', dir: [0, 0, -1] },
  { name: 'left', label: '左侧 (left)', dir: [-1, 0, 0] },
  { name: 'axon', label: '轴测 (axon)', dir: [1, 0.85, 1] },
]

export async function loadViewerAssets(assetsDir) {
  const files = {}
  for (const name of VIEWER_ASSETS) {
    const buffer = await fs.readFile(path.join(assetsDir, name))
    files[name] = buffer.toString('base64')
  }
  const version = await fs.readFile(path.join(assetsDir, 'VERSION'), 'utf8').catch(() => 'three.js')
  return { files, version: version.split('\n')[0].trim() }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function buildWebPage({ meta, assets, model, sheet }) {
  const payload = { assets: assets.files, viewer: assets.version, views: WEB_VIEWS, model }
  const data = JSON.stringify(payload).replace(/</g, '\\u003c')
  const heading = 'Image2Project · ' + (meta.title || meta.runId)
  const sheetBlock = sheet
    ? '<h2 style="margin-top:22px">六视图</h2><img alt="six views" src="data:image/png;base64,' + sheet + '">'
    : ''
  return MARKUP
    .replace('__TITLE__', escapeHtml(heading))
    .replace('__HEADING__', escapeHtml(heading))
    .replace('__META__', escapeHtml(meta.runId + ' · ' + meta.variant + ' · ' + (meta.viewer || '')))
    .replace('__SHA__', escapeHtml(meta.sha256))
    .replace('__FILE__', escapeHtml(meta.file))
    .replace('__BYTES__', escapeHtml(meta.bytes + ' bytes'))
    .replace('__MODE__', escapeHtml(meta.mode))
    .replace('__LOCKED__', escapeHtml(meta.lockedAt))
    .replace('__ACCEPT__', escapeHtml(meta.acceptance))
    .replace('__SHEET__', sheetBlock)
    .replace('__NOTE__', escapeHtml(meta.note))
    .replace('__DATA__', data)
    .replace('__APP__', APP)
}

// --- inlined page sources -------------------------------------------------
const APP = "\nconst payload = JSON.parse(document.getElementById('i2p-data').textContent);\nconst dec = (b64) => {\n  const bin = atob(b64);\n  const out = new Uint8Array(bin.length);\n  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);\n  return out;\n};\nconst textOf = (b64) => new TextDecoder().decode(dec(b64));\nconst blobUrl = (source, type) => URL.createObjectURL(new Blob([source], { type: type || 'text/javascript' }));\nconst quoted = (url) => \"'\" + url + \"'\";\n\nfunction fail(message, detail) {\n  const box = document.getElementById('error');\n  box.style.display = 'block';\n  box.querySelector('h2').textContent = message;\n  box.querySelector('p').textContent = detail || '';\n  const loading = document.getElementById('loading');\n  if (loading) loading.style.display = 'none';\n}\n\nasync function boot() {\n  const assets = payload.assets;\n  const coreUrl = blobUrl(textOf(assets['three.core.js']));\n  const threeUrl = blobUrl(textOf(assets['three.module.js']).split(\"'./three.core.js'\").join(quoted(coreUrl)));\n  const bguUrl = blobUrl(textOf(assets['BufferGeometryUtils.js']).split(\"'three'\").join(quoted(threeUrl)));\n  const skuUrl = blobUrl(textOf(assets['SkeletonUtils.js']).split(\"'three'\").join(quoted(threeUrl)));\n  const loaderUrl = blobUrl(textOf(assets['GLTFLoader.js'])\n    .split(\"'three'\").join(quoted(threeUrl))\n    .split(\"'../utils/BufferGeometryUtils.js'\").join(quoted(bguUrl))\n    .split(\"'../utils/SkeletonUtils.js'\").join(quoted(skuUrl)));\n  const controlsUrl = blobUrl(textOf(assets['OrbitControls.js']).split(\"'three'\").join(quoted(threeUrl)));\n\n  const THREE = await import(threeUrl);\n  const GLTFLoaderClass = (await import(loaderUrl)).GLTFLoader;\n  const OrbitControlsClass = (await import(controlsUrl)).OrbitControls;\n\n  const canvas = document.getElementById('view');\n  let renderer;\n  try {\n    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, preserveDrawingBuffer: true });\n  } catch (error) {\n    fail('这个浏览器没有可用的 WebGL', '用较新的 Chrome / Edge / Firefox 打开这个页面。');\n    return;\n  }\n  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));\n  renderer.outputColorSpace = THREE.SRGBColorSpace;\n\n  const scene = new THREE.Scene();\n  scene.background = new THREE.Color(0xf7f4ee);\n  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 5000);\n  const controls = new OrbitControlsClass(camera, canvas);\n  controls.enableDamping = true;\n  controls.dampingFactor = 0.08;\n\n  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc9bb, 2.0));\n  const key = new THREE.DirectionalLight(0xffffff, 2.4);\n  key.position.set(1, 1.6, 1);\n  scene.add(key);\n  const fill = new THREE.DirectionalLight(0xffffff, 0.9);\n  fill.position.set(-1, 0.4, -0.8);\n  scene.add(fill);\n\n  const state = { model: null, centre: new THREE.Vector3(), radius: 1, tween: null };\n\n  function targetFor(view) {\n    const direction = new THREE.Vector3(view[0], view[1], view[2]).normalize();\n    const vFov = (camera.fov * Math.PI) / 180;\n    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(camera.aspect, 0.01));\n    const fit = Math.min(vFov, hFov);\n    const distance = state.radius / Math.tan(fit / 2) * 1.12;\n    return state.centre.clone().add(direction.multiplyScalar(distance));\n  }\n\n  function goTo(view, animate) {\n    const target = targetFor(view.dir);\n    controls.target.copy(state.centre);\n    if (!animate) {\n      camera.position.copy(target);\n      controls.update();\n      return;\n    }\n    const from = camera.position.clone();\n    const start = performance.now();\n    state.tween = () => {\n      const t = Math.min(1, (performance.now() - start) / 420);\n      const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;\n      camera.position.lerpVectors(from, target, eased);\n      if (t >= 1) state.tween = null;\n    };\n  }\n\n  const buttons = document.getElementById('views');\n  payload.views.forEach((view, index) => {\n    const button = document.createElement('button');\n    button.type = 'button';\n    button.textContent = view.label;\n    button.addEventListener('click', () => {\n      goTo(view, true);\n      for (const other of buttons.children) other.classList.remove('active');\n      button.classList.add('active');\n    });\n    if (index === 0) button.classList.add('active');\n    buttons.appendChild(button);\n  });\n\n  const wireButton = document.getElementById('wire');\n  wireButton.addEventListener('click', () => {\n    if (!state.model) return;\n    let enabled = false;\n    state.model.traverse((node) => {\n      if (node.isMesh && node.material) {\n        const materials = Array.isArray(node.material) ? node.material : [node.material];\n        for (const material of materials) {\n          material.wireframe = !material.wireframe;\n          enabled = material.wireframe;\n        }\n      }\n    });\n    wireButton.classList.toggle('active', enabled);\n  });\n\n  function resize() {\n    // camera.aspect feeds the framing, so it must be current before goTo runs.\n    const width = canvas.clientWidth;\n    const height = canvas.clientHeight;\n    if (!width || !height) return false;\n    renderer.setSize(width, height, false);\n    camera.aspect = width / height;\n    camera.updateProjectionMatrix();\n    return true;\n  }\n  window.addEventListener('resize', resize);\n\n  const loader = new GLTFLoaderClass();\n  const source = payload.model.inline\n    ? blobUrl(dec(payload.model.base64), 'model/gltf-binary')\n    : payload.model.url;\n\n  await new Promise((resolve) => {\n    loader.load(source, (gltf) => {\n      state.model = gltf.scene;\n      scene.add(state.model);\n      const box = new THREE.Box3().setFromObject(state.model);\n      const size = box.getSize(new THREE.Vector3());\n      state.centre = box.getCenter(new THREE.Vector3());\n      state.radius = box.getBoundingSphere(new THREE.Sphere()).radius || 1;\n      camera.near = state.radius / 1000;\n      camera.far = state.radius * 1000;\n      camera.updateProjectionMatrix();\n      resize();\n      goTo(payload.views[0], false);\n      document.getElementById('loading').style.display = 'none';\n      document.body.dataset.model = 'ok';\n      document.body.dataset.radius = String(Math.round(state.radius * 10000) / 10000);\n      resolve();\n    }, undefined, (error) => {\n      const hint = payload.model.inline\n        ? '模型数据无法解析。'\n        : '这个页面把 model.glb 放在旁边，浏览器不允许 file:// 页面读取本地文件。在同一个目录运行 python -m http.server 8000 后访问 http://localhost:8000，或把整个目录上传到任意静态托管。';\n      fail('模型没能加载', hint + ' (' + (error && error.message ? error.message : error) + ')');\n      resolve();\n    });\n  });\n\n  const settle = () => {\n    if (resize()) {\n      goTo(payload.views[0], false);\n      return;\n    }\n    requestAnimationFrame(settle);\n  };\n  settle();\n  const loop = () => {\n    requestAnimationFrame(loop);\n    document.body.dataset.frames = String((Number(document.body.dataset.frames) || 0) + 1);\n    if (state.tween) state.tween();\n    controls.update();\n    renderer.render(scene, camera);\n  };\n  loop();\n  document.body.classList.add('ready');\n}\n\nboot().catch((error) => fail('页面初始化失败', String(error && error.message ? error.message : error)));\n"

const MARKUP = "<!doctype html>\n<html lang=\"zh\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>__TITLE__</title>\n<style>\n  :root { --bg: #f7f4ee; --ink: #1c1c1c; --sub: #5f5c56; --rule: #d0cac0; --accent: #b03a2e; }\n  * { box-sizing: border-box; }\n  html, body { height: 100%; margin: 0; }\n  body { background: var(--bg); color: var(--ink); font: 15px/1.6 \"Microsoft YaHei\", \"PingFang SC\", system-ui, sans-serif; overflow: hidden; }\n  #stage { position: fixed; top: 0; left: 0; bottom: 0; right: 340px; }\n  #view { width: 100%; height: 100%; display: block; }\n  header { position: fixed; top: 0; left: 0; right: 0; padding: 18px 26px; display: flex; align-items: baseline; gap: 14px; pointer-events: none; }\n  header h1 { font-size: 17px; margin: 0; font-weight: 700; }\n  header .meta { color: var(--sub); font-size: 12.5px; font-family: ui-monospace, Consolas, monospace; }\n  #views { position: fixed; left: 26px; bottom: 24px; display: flex; gap: 8px; flex-wrap: wrap; max-width: calc(100vw - 380px); }\n  #views button, #wire {\n    border: 1px solid var(--rule); background: #fffdf8; color: var(--ink);\n    padding: 7px 13px; border-radius: 999px; font-size: 13px; cursor: pointer; font-family: inherit;\n  }\n  #views button:hover, #wire:hover { border-color: var(--sub); }\n  #views button.active, #wire.active { background: var(--accent); border-color: var(--accent); color: #fff; }\n  #wire { position: fixed; left: 26px; bottom: 74px; }\n  aside {\n    position: fixed; top: 0; right: 0; bottom: 0; width: 340px; background: rgba(255,253,248,.94);\n    border-left: 1px solid var(--rule); padding: 22px 22px 28px; overflow-y: auto;\n  }\n  aside h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .1em; color: var(--sub); margin: 0 0 10px; font-weight: 600; }\n  aside dl { margin: 0 0 20px; font-size: 13px; }\n  aside dt { color: var(--sub); font-size: 11.5px; letter-spacing: .04em; text-transform: uppercase; margin-top: 10px; }\n  aside dd { margin: 2px 0 0; word-break: break-all; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }\n  aside .note { font-size: 12.5px; color: var(--sub); border-top: 1px solid var(--rule); padding-top: 14px; margin-top: 16px; }\n  aside img { width: 100%; border: 1px solid var(--rule); border-radius: 6px; margin-top: 8px; background: #fff; }\n  #loading { position: fixed; inset: 0; display: grid; place-items: center; color: var(--sub); font-size: 14px; }\n  #error { display: none; position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(560px, 86vw); background: #fff; border: 1px solid var(--rule); border-top: 4px solid var(--accent); border-radius: 8px; padding: 22px 24px; box-shadow: 0 18px 50px rgba(0,0,0,.10); }\n  #error h2 { margin: 0 0 8px; font-size: 16px; }\n  #error p { margin: 0; color: var(--sub); font-size: 13.5px; }\n  @media (max-width: 900px) {\n    aside { display: none; }\n    #stage { right: 0; }\n    #views { max-width: calc(100vw - 52px); }\n  }\n</style>\n</head>\n<body>\n<div id=\"stage\"><canvas id=\"view\"></canvas></div>\n<header>\n  <h1>__HEADING__</h1>\n  <span class=\"meta\">__META__</span>\n</header>\n<div id=\"loading\">正在加载模型…</div>\n<div id=\"error\"><h2></h2><p></p></div>\n<div id=\"views\"></div>\n<button type=\"button\" id=\"wire\">线框</button>\n<aside>\n  <h2>记录</h2>\n  <dl>\n    <dt>模型 sha256</dt><dd>__SHA__</dd>\n    <dt>文件</dt><dd>__FILE__</dd>\n    <dt>大小</dt><dd>__BYTES__</dd>\n    <dt>模式</dt><dd>__MODE__</dd>\n    <dt>锁定时间</dt><dd>__LOCKED__</dd>\n    <dt>验收原话</dt><dd>__ACCEPT__</dd>\n  </dl>\n  __SHEET__\n  <p class=\"note\">__NOTE__</p>\n</aside>\n<script id=\"i2p-data\" type=\"application/json\">__DATA__</script>\n<script type=\"module\">__APP__</script>\n</body>\n</html>\n"
