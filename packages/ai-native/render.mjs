import * as canvas from '@napi-rs/canvas'
function hexToRgb(hex = '#c7aa84') {
  const clean = String(hex).replace('#', '')
  if (!/^[a-fA-F0-9]{6}$/.test(clean)) return [199, 170, 132]
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)]
}

/**
 * Software-renders real GLB triangle meshes into PNG using @napi-rs/canvas with per-part CMF tint.
 * Supports isometric, front (XZ), side (YZ), and top (XY) orthographic projections.
 */
export function renderMeshProjectionPng(trisByPart, cmfByPart, mode = 'iso', size = 480) {
  const cMod = canvas
  const surf = cMod.createCanvas(size, size)
  const ctx = surf.getContext('2d')
  const frame = ctx.createImageData(size, size)
  const depth = new Float64Array(size * size).fill(-Infinity)

  const project = (x, y, z) => {
    if (mode === 'front') return [x, -z, -y]
    if (mode === 'side') return [y, -z, x]
    if (mode === 'top') return [x, y, z]
    // Isometric projection (Z-up)
    return [0.78 * x + 0.62 * y, 0.28 * x - 0.35 * y - 0.89 * z, 0.56 * x - 0.70 * y + 0.44 * z]
  }

  let loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity
  for (const arr of Object.values(trisByPart)) {
    for (let i = 0; i < arr.length; i += 3) {
      const [px, py] = project(arr[i], arr[i + 1], arr[i + 2])
      if (px < loX) loX = px
      if (px > hiX) hiX = px
      if (py < loY) loY = py
      if (py > hiY) hiY = py
    }
  }
  const span = Math.max(hiX - loX, hiY - loY, 1)
  const k = (size - 40) / span
  const toPx = (x, y, z) => {
    const [px, py, pz] = project(x, y, z)
    return [size / 2 + (px - (loX + hiX) / 2) * k, size / 2 + (py - (loY + hiY) / 2) * k, pz * k]
  }

  // Light warm studio background (#f7f7f4)
  for (let i = 0; i < frame.data.length; i += 4) {
    frame.data[i] = 247; frame.data[i + 1] = 247; frame.data[i + 2] = 244; frame.data[i + 3] = 255
  }

  for (const [partId, arr] of Object.entries(trisByPart)) {
    const [br, bg, bb] = hexToRgb(cmfByPart?.[partId]?.color_hex)
    for (let i = 0; i < arr.length; i += 9) {
      const a = toPx(arr[i], arr[i + 1], arr[i + 2])
      const b = toPx(arr[i + 3], arr[i + 4], arr[i + 5])
      const c = toPx(arr[i + 6], arr[i + 7], arr[i + 8])
      const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2]
      const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2]
      const nx = e1y * e2z - e1z * e2y
      const ny = e1z * e2x - e1x * e2z
      const nz = e1x * e2y - e1y * e2x
      if (Math.abs(nz) < 1e-8) continue
      const nLen = Math.hypot(nx, ny, nz) || 1
      const lit = 0.45 + 0.55 * Math.abs(nz) / nLen
      const cr = Math.min(255, Math.round(br * lit))
      const cg = Math.min(255, Math.round(bg * lit))
      const cb = Math.min(255, Math.round(bb * lit))

      const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
      const maxX = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
      const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
      const maxY = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])))

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const s = ((x - a[0]) * e2y - (y - a[1]) * e2x) / nz
          const t = ((y - a[1]) * e1x - (x - a[0]) * e1y) / nz
          if (s < 0 || t < 0 || s + t > 1) continue
          const z = a[2] + e1z * s + e2z * t
          const idx = y * size + x
          if (z <= depth[idx]) continue
          depth[idx] = z
          frame.data[4 * idx] = cr
          frame.data[4 * idx + 1] = cg
          frame.data[4 * idx + 2] = cb
          frame.data[4 * idx + 3] = 255
        }
      }
    }
  }
  ctx.putImageData(frame, 0, 0)
  return surf.toBuffer('image/png')
}
