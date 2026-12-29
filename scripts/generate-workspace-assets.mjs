// First-party deterministic generator for Workspace 2.0 WebGL2 studio assets (MIT + Commons Clause 1.0, see LICENSE).
// Generates 100% original procedural wood PBR maps (albedo/normal/roughness JPEGs) and
// analytical equirectangular studio IBL irradiance/prefiltered maps + GGX split-sum BRDF LUT
// with zero external third-party image or HDRI dependencies.
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas } from '@napi-rs/canvas'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT_DIR = join(__dirname, '..', 'src', 'workspace', 'assets')
mkdirSync(OUT_DIR, { recursive: true })

// Deterministic value noise for seamless 2D tiling
function hash2(ix, iy, seed = 1337) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)
  n = (n ^ (n >>> 13)) * 1274126177
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function periodicNoise(u, v, px, py, seed = 1337) {
  const x = u * px
  const y = v * py
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const ix0 = ((x0 % px) + px) % px
  const iy0 = ((y0 % py) + py) % py
  const ix1 = (ix0 + 1) % px
  const iy1 = (iy0 + 1) % py
  const n00 = hash2(ix0, iy0, seed)
  const n10 = hash2(ix1, iy0, seed)
  const n01 = hash2(ix0, iy1, seed)
  const n11 = hash2(ix1, iy1, seed)
  const nx0 = n00 + (n10 - n00) * sx
  const nx1 = n01 + (n11 - n01) * sx
  return nx0 + (nx1 - nx0) * sy
}

function fbmPeriodic(u, v, px, py, seed = 1337) {
  let sum = 0
  let amp = 0.5
  let norm = 0
  for (let o = 0; o < 4; o++) {
    const scale = 1 << o
    sum += amp * periodicNoise(u, v, px * scale, py * scale, seed + o * 97)
    norm += amp
    amp *= 0.5
  }
  return sum / norm
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

function generateWoodPbrMaps(size = 512) {
  const height = new Float32Array(size * size)
  const albedoCanvas = createCanvas(size, size)
  const normalCanvas = createCanvas(size, size)
  const roughCanvas = createCanvas(size, size)
  const aCtx = albedoCanvas.getContext('2d')
  const nCtx = normalCanvas.getContext('2d')
  const rCtx = roughCanvas.getContext('2d')
  const aImg = aCtx.createImageData(size, size)
  const nImg = nCtx.createImageData(size, size)
  const rImg = rCtx.createImageData(size, size)

  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const warp = fbmPeriodic(u, v, 4, 2, 101) * 0.22 + fbmPeriodic(u, v, 8, 4, 202) * 0.08
      const rings = 0.5 + 0.5 * Math.sin(2 * Math.PI * (u * 10 + warp * 4.5))
      const sharpRings = Math.pow(rings, 0.72)
      const fineFiber = fbmPeriodic(u, v, 48, 6, 303)
      const pore = Math.pow(periodicNoise(u, v, 96, 12, 404), 4.0)
      const h = clamp01(0.62 * sharpRings + 0.28 * fineFiber - 0.14 * pore)
      height[y * size + x] = h

      // Warm neutral birch/ash tone (tinted by per-part CMF in WebGL2 shader)
      const r = Math.round(clamp01(0.76 + 0.18 * h - 0.06 * pore) * 255)
      const g = Math.round(clamp01(0.66 + 0.17 * h - 0.06 * pore) * 255)
      const b = Math.round(clamp01(0.54 + 0.15 * h - 0.05 * pore) * 255)
      const idx = (y * size + x) * 4
      aImg.data[idx] = r
      aImg.data[idx + 1] = g
      aImg.data[idx + 2] = b
      aImg.data[idx + 3] = 255

      const roughVal = Math.round(clamp01(0.46 + 0.28 * (1 - sharpRings) + 0.14 * pore) * 255)
      rImg.data[idx] = roughVal
      rImg.data[idx + 1] = roughVal
      rImg.data[idx + 2] = roughVal
      rImg.data[idx + 3] = 255
    }
  }

  // Sobel-style periodic tangent-space normal map
  const strength = 2.4
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size
    const yp = (y + 1) % size
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size
      const xp = (x + 1) % size
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength
      const nx = -dx
      const ny = -dy
      const nz = 1.0
      const invLen = 1.0 / Math.hypot(nx, ny, nz)
      const idx = (y * size + x) * 4
      nImg.data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255)
      nImg.data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255)
      nImg.data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255)
      nImg.data[idx + 3] = 255
    }
  }

  aCtx.putImageData(aImg, 0, 0)
  nCtx.putImageData(nImg, 0, 0)
  rCtx.putImageData(rImg, 0, 0)

  writeFileSync(join(OUT_DIR, 'wood-albedo.jpg'), albedoCanvas.toBuffer('image/jpeg', 90))
  writeFileSync(join(OUT_DIR, 'wood-normal.jpg'), normalCanvas.toBuffer('image/jpeg', 90))
  writeFileSync(join(OUT_DIR, 'wood-rough.jpg'), roughCanvas.toBuffer('image/jpeg', 90))
}

// Analytical GGX split-sum BRDF integration LUT (Karis 2013, RG32F layout for makeFloatTex)
function radicalInverseVdC(bits) {
  bits = ((bits << 16) | (bits >>> 16)) >>> 0
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0
  return bits * 2.3283064365386963e-10
}

function geometrySchlickGGX(nDotV, roughness) {
  const k = (roughness * roughness) * 0.5
  return nDotV / (nDotV * (1 - k) + k)
}

function generateBrdfLut(size = 32) {
  const out = new Float32Array(size * size * 2)
  const SAMPLES = 128
  for (let y = 0; y < size; y++) {
    const rough = Math.max(0.02, (y + 0.5) / size)
    const a = rough * rough
    for (let x = 0; x < size; x++) {
      const nDotV = Math.max(0.01, (x + 0.5) / size)
      const vx = Math.sqrt(Math.max(0, 1 - nDotV * nDotV))
      const vz = nDotV
      let scale = 0
      let bias = 0
      for (let i = 0; i < SAMPLES; i++) {
        const xi1 = i / SAMPLES
        const xi2 = radicalInverseVdC(i)
        const phi = 2 * Math.PI * xi1
        const cosTheta = Math.sqrt((1 - xi2) / (1 + (a * a - 1) * xi2))
        const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta))
        const hx = Math.cos(phi) * sinTheta
        const hy = Math.sin(phi) * sinTheta
        const hz = cosTheta
        const vDotH = Math.max(0, vx * hx + vz * hz)
        const lz = 2 * vDotH * hz - vz
        if (lz > 0) {
          const g = geometrySchlickGGX(nDotV, rough) * geometrySchlickGGX(lz, rough)
          const gVis = (g * vDotH) / Math.max(1e-5, hz * nDotV)
          const fc = Math.pow(1 - vDotH, 5)
          scale += (1 - fc) * gVis
          bias += fc * gVis
        }
      }
      const idx = (y * size + x) * 2
      out[idx] = scale / SAMPLES
      out[idx + 1] = bias / SAMPLES
    }
  }
  writeFileSync(join(OUT_DIR, 'ibl-brdf.f32'), Buffer.from(out.buffer))
}

// Analytical studio light rigs (100% first-party mathematical environment synthesis)
const ENV_RIGS = [
  {
    index: 0,
    key: 'studio_softbox',
    name: '摄影棚',
    zenith: [0.95, 0.96, 0.99],
    horizon: [0.58, 0.58, 0.57],
    ground: [0.22, 0.21, 0.20],
    lights: [
      { dir: [-0.55, 0.52, 0.65], color: [3.2, 3.1, 2.95], sharp: 12 },
      { dir: [0.72, 0.35, 0.58], color: [1.8, 1.88, 2.05], sharp: 8 },
      { dir: [0.0, -0.78, 0.62], color: [1.3, 1.32, 1.38], sharp: 16 }
    ]
  },
  {
    index: 1,
    key: 'interior_loft',
    name: '室内',
    zenith: [0.82, 0.78, 0.72],
    horizon: [0.62, 0.56, 0.49],
    ground: [0.26, 0.22, 0.18],
    lights: [
      { dir: [-0.68, 0.48, 0.55], color: [2.9, 2.65, 2.3], sharp: 10 },
      { dir: [0.60, -0.50, 0.62], color: [1.5, 1.62, 1.82], sharp: 6 },
      { dir: [0.10, 0.85, 0.51], color: [1.1, 1.0, 0.88], sharp: 14 }
    ]
  },
  {
    index: 2,
    key: 'overcast_sky',
    name: '阴天',
    zenith: [0.84, 0.90, 0.98],
    horizon: [0.72, 0.75, 0.79],
    ground: [0.28, 0.29, 0.30],
    lights: [
      { dir: [-0.25, 0.35, 0.90], color: [2.1, 2.18, 2.28], sharp: 4 },
      { dir: [0.65, 0.55, 0.52], color: [1.25, 1.32, 1.42], sharp: 5 }
    ]
  }
]

function evalRig(rig, dx, dy, dz, blurFactor = 1.0) {
  // Base sky/ground dome gradient (Z-up)
  const up = Math.max(0, dz)
  const dn = Math.max(0, -dz)
  let r = rig.horizon[0] * (1 - up - dn) + rig.zenith[0] * up + rig.ground[0] * dn
  let g = rig.horizon[1] * (1 - up - dn) + rig.zenith[1] * up + rig.ground[1] * dn
  let b = rig.horizon[2] * (1 - up - dn) + rig.zenith[2] * up + rig.ground[2] * dn
  for (const l of rig.lights) {
    const len = Math.hypot(l.dir[0], l.dir[1], l.dir[2]) || 1
    const dot = Math.max(0, (dx * l.dir[0] + dy * l.dir[1] + dz * l.dir[2]) / len)
    const exp = Math.max(1.0, l.sharp * blurFactor)
    const lobe = Math.pow(dot, exp) * (0.55 + 0.45 * blurFactor)
    r += l.color[0] * lobe
    g += l.color[1] * lobe
    b += l.color[2] * lobe
  }
  return [r, g, b]
}

function generateEnvMaps() {
  const irrW = 32, irrH = 16
  const prefW = 32, prefBandH = 16, mipCount = 5
  const prefH = prefBandH * mipCount // 32 x 80 x 3 float32 = 30720 bytes

  const manifestEnvs = []
  for (const rig of ENV_RIGS) {
    const irr = new Float32Array(irrW * irrH * 3)
    for (let y = 0; y < irrH; y++) {
      const v = (y + 0.5) / irrH
      const phi = (0.5 - v) * Math.PI
      const cosPhi = Math.cos(phi)
      const dz = Math.sin(phi)
      for (let x = 0; x < irrW; x++) {
        const u = (x + 0.5) / irrW
        const theta = (u - 0.5) * 2 * Math.PI
        const dx = cosPhi * Math.cos(theta)
        const dy = cosPhi * Math.sin(theta)
        const [r, g, b] = evalRig(rig, dx, dy, dz, 0.14)
        const idx = (y * irrW + x) * 3
        irr[idx] = r * 0.72
        irr[idx + 1] = g * 0.72
        irr[idx + 2] = b * 0.72
      }
    }

    const pref = new Float32Array(prefW * prefH * 3)
    for (let mip = 0; mip < mipCount; mip++) {
      const blur = Math.pow(0.55, mip)
      for (let y = 0; y < prefBandH; y++) {
        const v = (y + 0.5) / prefBandH
        const phi = (0.5 - v) * Math.PI
        const cosPhi = Math.cos(phi)
        const dz = Math.sin(phi)
        for (let x = 0; x < prefW; x++) {
          const u = (x + 0.5) / prefW
          const theta = (u - 0.5) * 2 * Math.PI
          const dx = cosPhi * Math.cos(theta)
          const dy = cosPhi * Math.sin(theta)
          const [r, g, b] = evalRig(rig, dx, dy, dz, blur)
          const idx = ((mip * prefBandH + y) * prefW + x) * 3
          pref[idx] = r
          pref[idx + 1] = g
          pref[idx + 2] = b
        }
      }
    }

    const irrFile = `env-${rig.index}-irr.f32`
    const prefFile = `env-${rig.index}-pref.f32`
    writeFileSync(join(OUT_DIR, irrFile), Buffer.from(irr.buffer))
    writeFileSync(join(OUT_DIR, prefFile), Buffer.from(pref.buffer))
    manifestEnvs.push({
      index: rig.index,
      key: rig.key,
      name: rig.name,
      irr_file: irrFile,
      irr_w: irrW,
      irr_h: irrH,
      pref_file: prefFile,
      pref_w: prefW,
      pref_h: prefH
    })
  }

  const manifest = {
    license: 'MIT + Commons Clause 1.0',
    provenance: 'first-party-procedural',
    generator: 'scripts/generate-workspace-assets.mjs',
    third_party_assets: false,
    brdf_file: 'ibl-brdf.f32',
    brdf_size: 32,
    wood_textures: ['wood-albedo.jpg', 'wood-normal.jpg', 'wood-rough.jpg'],
    envs: manifestEnvs
  }
  writeFileSync(join(OUT_DIR, 'ibl-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
}

generateWoodPbrMaps(512)
generateBrdfLut(32)
generateEnvMaps()
console.log(JSON.stringify({ ok: true, out_dir: OUT_DIR, license: 'MIT + Commons Clause 1.0', provenance: 'first-party-procedural' }))
