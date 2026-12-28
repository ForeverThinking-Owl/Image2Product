// Generalized Zero-Dependency Native WebGL 2 Studio PBR Renderer for Image2Product Workspace 2.0.
// Derived from the approved Image2Product.html (#version 300 es) visual baseline and generalized
// Supports:
//   - 3 real Poly Haven CC0 studio IBL environments + GGX BRDF LUT
//   - Per-part PBR materials (wood, anodized/brushed metal, acoustic grille, matte polymer/silicone, glass, emissive)
//   - Smooth arbitrary-part explode animation
//   - Exact triangle picking with revision-bound SelectionContext
//   - 2D Dimension Overlay Canvas (#ov) with overall & body dimensions
//   - Real GPU/Software WebGL2 diagnostics and p50/p95 frame time telemetry.

// Three material arrays share the WebGL 2 fragment uniform budget. Keep IDs global across draws.
const BATCH_SIZE = 64

const VS = `#version 300 es
precision highp float;
in vec3 aPos;
in vec3 aNor;
in vec3 aTan;
in vec3 aBit;
in vec2 aUV;
in float aPart;
uniform mat4 uMvp;
uniform vec3 uShift[${BATCH_SIZE}];
out vec3 vPos;
out vec3 vNor;
out vec3 vTan;
out vec3 vBit;
out vec3 vWp;
out vec2 vUV;
flat out int vPart;
void main() {
  vPart = int(aPart + 0.5);
  vPos = aPos;
  vNor = aNor;
  vTan = aTan;
  vBit = aBit;
  vUV = aUV;
  vWp = aPos + uShift[vPart % ${BATCH_SIZE}];
  gl_Position = uMvp * vec4(vWp, 1.0);
}
`

const FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNor;
in vec3 vTan;
in vec3 vBit;
in vec3 vWp;
in vec2 vUV;
flat in int vPart;

uniform vec3 uEye;
uniform vec3 uMinB;
uniform vec3 uMaxB;
uniform vec4 uColor[${BATCH_SIZE}];    // rgb + selection mask
uniform vec4 uPbr[${BATCH_SIZE}];      // roughness, metalness, patternType, clearcoat
uniform vec4 uSurface[${BATCH_SIZE}];
uniform vec4 uEmissive[${BATCH_SIZE}]; // rgb + intensity
uniform sampler2D uWoodTex;
uniform sampler2D uNormTex;
uniform sampler2D uRoughTex;
uniform sampler2D uIrrTex;
uniform sampler2D uPrefTex;
uniform sampler2D uBrdfTex;
uniform float uExpl;
uniform float uLight;
uniform int uSelected;

out vec4 frag;

vec2 eq(vec3 n) {
  return vec2(atan(n.y, n.x) * 0.159155 + 0.5, asin(clamp(n.z, -1.0, 1.0)) * 0.31831 + 0.5);
}

vec3 pref(vec2 uv0, float level) {
  return texture(uPrefTex, vec2(uv0.x, (level + clamp(uv0.y, 0.032, 0.968)) * 0.2)).rgb;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 N = normalize(vNor);
  vec3 V = normalize(uEye - vWp);
  vec3 T = normalize(vTan);
  vec3 B = normalize(vBit);

  int slot = vPart % ${BATCH_SIZE};
  vec4 colInfo = uColor[slot];
  vec4 pbr = uPbr[slot];
  vec4 emi = uEmissive[slot];
  vec4 surface = uSurface[slot];
  float cs = cos(surface.x), sn = sin(surface.x);
  vec2 grain = mat2(cs, -sn, sn, cs) * vUV;

  vec3 baseSrgb = colInfo.rgb;
  float rough = clamp(pbr.x, 0.06, 0.96);
  float metal = clamp(pbr.y, 0.0, 1.0);
  int pattern = int(pbr.z + 0.5);
  float clearcoat = clamp(pbr.w, 0.0, 1.0);

  vec3 n = N;

  // Material pattern shaders (0=wood, 1=brushed/anodized metal, 2=acoustic grille/weave, 3=matte soft-touch/polymer, 4=glass)
  if (pattern == 0 || pattern == 5 || pattern == 6) {
    vec2 uv = grain / surface.y + vec2(surface.z, surface.z * 0.37);
    if(pattern==5)uv.y += sin(uv.x * 8.0) * 0.027;
    if(pattern==6)uv = vec2(uv.x, uv.y * 1.8 + 0.03 * sin(uv.x * 17.0));
    vec2 wuv = fract(uv);
    vec3 bump = texture(uNormTex, wuv).xyz * 2.0 - 1.0;
    n = normalize(N + (T * bump.x + B * bump.y) * 0.21);
    vec3 raw = texture(uWoodTex, wuv).rgb;
    float sw = dot(raw - vec3(0.893, 0.839, 0.771), vec3(0.35, 0.5, 0.15));
    float fine = texture(uWoodTex, fract(vec2(wuv.x * 2.6, wuv.y * 1.5))).g - 0.839;
    baseSrgb = baseSrgb * (1.0 + (sw * 1.9 + fine * 0.55));
    rough = clamp(texture(uRoughTex, wuv).r * (rough / 0.72), 0.22, 0.92);
  } else if (pattern == 1) {
    // Anodized / brushed metal fine linear grain
    float streak = sin(grain.x * 0.55 + hash21(floor(grain * 0.35)) * 2.4) * 0.035;
    baseSrgb *= (1.0 + streak);
    n = normalize(N + T * streak * 0.45);
  } else if (pattern == 2) {
    // Visual acoustic perforated grille / woven textile pattern (visual representation only)
    vec2 cell = fract(vUV / 3.4) - 0.5;
    float dist = length(cell);
    float hole = 1.0 - smoothstep(0.24, 0.34, dist);
    baseSrgb = mix(baseSrgb, baseSrgb * 0.16, hole * 0.88);
    rough = mix(rough, 0.95, hole);
    vec2 gGrad = normalize(cell + vec2(1e-4)) * smoothstep(0.18, 0.36, dist) * (1.0 - smoothstep(0.36, 0.48, dist));
    n = normalize(N - (T * gGrad.x + B * gGrad.y) * 0.38);
  } else if (pattern == 3) {
    // Soft-touch silicone / matte polymer subtle micro-bead texture
    float micro = (hash21(floor(vUV * 1.8)) - 0.5) * 0.03;
    baseSrgb *= (1.0 + micro);
    n = normalize(N + (T * micro + B * micro) * 0.28);
  }

  vec3 srgb = clamp(baseSrgb, 0.0, 1.0);
  vec3 albedo = mix(pow((srgb + 0.055) / 1.055, vec3(2.4)), srgb / 12.92, lessThanEqual(srgb, vec3(0.04045)));
  vec3 ext = max(uMaxB - uMinB, vec3(1.0));
  float relZ = clamp((vPos.z - uMinB.z) / ext.z, 0.0, 1.0);

  float access = 1.0;
  float zf = smoothstep(0.0, 0.7, uExpl);

    // Product-agnostic soft ground bounce & hemisphere AO
    float hemi = 0.72 + 0.28 * clamp(n.z * 0.5 + 0.5, 0.0, 1.0);
    float groundBounce = mix(0.84, 1.0, smoothstep(0.0, 0.16, relZ));
    access = mix(hemi * groundBounce, 1.0, zf * 0.5);

  // Key studio directional light + fill + IBL diffuse & specular (GGX)
  vec3 L = normalize(vec3(-0.62, -0.95, 0.88));
  vec3 H = normalize(L + V);
  float NL = max(0.0, dot(n, L));
  float NV = max(0.02, dot(n, V));
  float NH = max(0.0, dot(n, H));

  float a2 = pow(rough, 4.0);
  float k = pow(rough + 1.0, 2.0) * 0.125;
  float D = a2 / (3.14159265 * pow(NH * NH * (a2 - 1.0) + 1.0, 2.0));
  float G = 1.0 / (mix(NL, 1.0, k) * mix(NV, 1.0, k));
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = mix(F0, vec3(1.0), pow(1.0 - clamp(dot(H, V), 0.0, 1.0), 5.0));

  vec3 envIrr = texture(uIrrTex, eq(n)).rgb;
  vec3 diffColor = albedo * (1.0 - metal);
  vec3 indirect = diffColor * (0.34 + 0.52 * envIrr) * access;
  vec3 direct = (diffColor * 0.31831 + F * D * G * 0.25) * NL *  uLight;

  // Rim/fill light for industrial design silhouette clarity
  vec3 L2 = normalize(vec3(0.75, 0.55, 0.45));
  float NL2 = max(0.0, dot(n, L2));
  vec3 fill = diffColor * 0.18 * NL2 * uLight * 0.35;

  vec2 reflUV = eq(reflect(-V, n));
  float level = clamp((rough - 0.06) * 5.0, 0.0, 3.999);
  float l0 = floor(level);
  vec3 radiance = mix(pref(reflUV, l0), pref(reflUV, min(4.0, l0 + 1.0)), fract(level));
  vec2 brdf = texture(uBrdfTex, vec2(NV, rough)).rg;
  vec3 spec = radiance * (F0 * brdf.x + brdf.y) * (0.22 + 0.78 * access) * (metal > 0.5 ? 1.15 : 0.72);

  // Optional clearcoat specular layer
  if (clearcoat > 0.05) {
    vec3 ccRad = pref(reflUV, surface.w);
    float fres = pow(1.0 - NV, 5.0);
    spec += ccRad * (0.04 + 0.96 * fres) * clearcoat * 0.45;
  }

  vec3 c = (indirect + direct + fill + spec);
  c += emi.rgb * emi.w;

  // Subtle edge Fresnel highlight for clean product contour reading
  float rim = pow(1.0 - NV, 4.0) * 0.06 * (1.0 - rough * 0.5);
  c += vec3(rim);

  // Subtle ground darkening near Z=minZ
  c *= mix(0.89, 1.0, smoothstep(0.0, 0.14, relZ));

  // Filmic tone mapping matching studio baseline
  c = 1.16 * c / (1.0 + 0.54 * c);

  if (uSelected >= 0) {
    c = (vPart == uSelected || colInfo.w > 0.5)
      ? mix(c, vec3(0.88, 0.48, 0.16), 0.28)
      : mix(c, vec3(0.76, 0.76, 0.74), 0.38);
  }

  c = max(c, vec3(0.0));
  frag = vec4(mix(1.055 * pow(c, vec3(1.0/2.4)) - 0.055, c * 12.92, lessThanEqual(c, vec3(0.0031308))), 1.0);
}
`

const BVS = `#version 300 es
void main() {
  vec2 q = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(q, 0.0, 1.0);
}
`

const BFS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uEye;
uniform vec3 uAxisX;
uniform vec3 uAxisY;
uniform vec3 uAxisZ;
uniform vec3 uMinB;
uniform vec3 uMaxB;
uniform float uExpl;
uniform float uMood;
out vec4 frag;

float box2d(vec2 p, vec2 b) {
  vec2 v = abs(p) - b;
  return length(max(v, 0.0)) + min(max(v.x, v.y), 0.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 ray = uAxisZ + uAxisX * (uv.x - 0.5) + uAxisY * (uv.y - 0.5);
  vec3 room = vec3(0.965, 0.961, 0.949) - 0.055 * distance(uv, vec2(0.29, 0.64)) + 0.018 * uv.y;
  room += uMood * vec3(-0.039, -0.021, 0.005);

  float sh = 0.0;
  vec3 ext = max(uMaxB - uMinB, vec3(1.0));
  vec2 centerXY = (uMinB.xy + uMaxB.xy) * 0.5;
  float floorZ = uMinB.z;

  if (ray.z < -0.0001) {
    float tHit = (floorZ - uEye.z) / ray.z;
    if (tHit > 0.0) {
      vec2 hitXY = uEye.xy + ray.xy * tHit;
      vec2 p = hitXY - centerXY;
      vec2 b = ext.xy * 0.48;
      float scaleRef = max(20.0, length(ext.xy) * 0.5);
      float d = max(box2d(p, b), 0.0);
      // Generalized multi-scale contact shadow + soft studio key shadow
      sh = 0.44 * exp(-d / (scaleRef * 0.03))
         + 0.21 * exp(-d / (scaleRef * 0.16))
         + 0.10 * exp(-d / (scaleRef * 0.55));
      vec2 keyOffset = vec2(0.26, 0.30) * ext.z;
      float sd = max(box2d(p - keyOffset * 0.42, b * 0.96), 0.0);
      sh += 0.17 * exp(-sd / (scaleRef * 0.48 + ext.z * 0.22));
      sh = mix(sh, 0.06 * exp(-d / (scaleRef * 0.55)), uExpl);
    }
  }
  room *= 1.0 - clamp(sh, 0.0, 0.72) * vec3(0.95, 1.0, 1.05);
  float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  frag = vec4(room + noise * 0.004, 1.0);
}
`

function hexToRgb(hex = '#8a929a') {
  const clean = String(hex || '#8a929a').replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.54, 0.57, 0.60]
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  ]
}

function patternCodeFromCmf(cmf = {}) {
  const sp = String(cmf.surface_pattern || '').toLowerCase()
  if (sp.includes('acoustic') || sp.includes('fabric')) return 2
  if(sp==='walnut_wood')return 5
  if(sp==='birch_wood')return 6
  if (sp==='wood') return 0
  if (sp.includes('glass')) return 4
  if (sp.includes('brushed')) return 1
  return 3
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}

function matMul(a, b) {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    }
  }
  return o
}

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2)
  const nf = 1 / (near - far)
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0])
}

function lookAt(eye, ctr, up) {
  let z0 = eye[0] - ctr[0], z1 = eye[1] - ctr[1], z2 = eye[2] - ctr[2]
  let l = Math.hypot(z0, z1, z2) || 1
  z0 /= l; z1 /= l; z2 /= l
  let x0 = up[1] * z2 - up[2] * z1
  let x1 = up[2] * z0 - up[0] * z2
  let x2 = up[0] * z1 - up[1] * z0
  l = Math.hypot(x0, x1, x2) || 1
  x0 /= l; x1 /= l; x2 /= l
  const y0 = z1 * x2 - z2 * x1
  const y1 = z2 * x0 - z0 * x2
  const y2 = z0 * x1 - z1 * x0
  return new Float32Array([
    x0, y0, z0, 0,
    x1, y1, z1, 0,
    x2, y2, z2, 0,
    -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]),
    -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]),
    -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]),
    1
  ])
}

function projectPoint(p, mvp, w, h) {
  const x = p[0], y = p[1], z = p[2]
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15]
  if (cw <= 1e-6) return null
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12]
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13]
  return [(cx / cw * 0.5 + 0.5) * w, (1 - (cy / cw * 0.5 + 0.5)) * h]
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

export const CAMERA_VIEWS = Object.freeze({
  iso: { yaw: 0.54, pitch: 0.31, label: '透视图' },
  front: { yaw: 0.0, pitch: 0.02, label: '正视图' },
  right: { yaw: 1.5708, pitch: 0.02, label: '右视图' },
  back: { yaw: Math.PI, pitch: 0.02, label: '后视图' },
  top: { yaw: 0.0, pitch: 1.570795, label: '俯视图' },
  bottom: { yaw: 0, pitch: -1.570795, label: '仰视图' }
})

export function createWebGL2StudioRenderer({ glCanvas, ovCanvas, assetBaseUrl = './assets' }) {
  const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true })
  const octx = ovCanvas.getContext('2d')
  if (!gl) {
    throw new Error('WEBGL2_UNAVAILABLE')
  }

  const compileShader = (type, src) => {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(`SHADER_COMPILE_ERROR: ${gl.getShaderInfoLog(s)}`)
    }
    return s
  }
  const createProg = (vsSrc, fsSrc) => {
    const p = gl.createProgram()
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc))
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(`PROGRAM_LINK_ERROR: ${gl.getProgramInfoLog(p)}`)
    }
    return p
  }

  const prog = createProg(VS, FS)
  const bgProg = createProg(BVS, BFS)
  const vao = gl.createVertexArray()
  const buffers = {}

  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const rendererString = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  const isSoftwareRenderer = /basic render|swiftshader|llvmpipe|software/i.test(String(rendererString || ''))

  // Neutral fallback 1x1 textures until real wood + IBL assets load
  const makeSolidTex = (r, g, b, a = 255) => {
    const tx = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tx)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, a]))
    return tx
  }
  const makeFloatTex = (f32, w, h, repeat, rg = false) => {
    if (f32.length !== w * h * (rg ? 2 : 3)) throw new Error('IBL_SIZE_MISMATCH')
    const tx = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tx)
    gl.texImage2D(gl.TEXTURE_2D, 0, rg ? gl.RG32F : gl.RGB32F, w, h, 0, rg ? gl.RG : gl.RGB, gl.FLOAT, f32)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return tx
  }

  let texWood = makeSolidTex(228, 214, 196)
  let texNorm = makeSolidTex(128, 128, 255)
  let texRough = makeSolidTex(184, 184, 184)
  let texBrdf = makeSolidTex(255, 0, 0)
  let envTextures = [[makeSolidTex(210, 208, 204), makeSolidTex(220, 218, 214)]]
  let envNames = ['摄影棚', '室内漫射', '阴天自然光']
  let assetsReady = false

  async function loadStudioAssets() {
    // Tileable grain maps generated locally, without external photo assets.
    const size = 256
    const maps = Array.from({ length: 3 }, () => new Uint8ClampedArray(size * size * 4))
    for (let y = 0; y < size; y++) {
      const v = y * Math.PI * 2 / size
      for (let x = 0; x < size; x++) {
        const u = x * Math.PI * 2 / size
        const phase = 17 * u + 1.4 * Math.sin(2 * u + v) + 0.6 * Math.cos(3 * u - 2 * v)
        const pore = Math.sin(5 * phase + Math.sin(4 * v))
        const grain = 8 * Math.cos(phase) + 4 * pore + 3 * Math.cos(37 * u + v)
        const i = 4 * (y * size + x)
        maps[0].set([228 + grain, 214 + grain, 196 + grain, 255], i)
        maps[1].set([128 + pore * 13, 128 + 2 * Math.cos(v), 254, 255], i)
        maps[2].set([184 - grain, 184 - grain, 184 - grain, 255], i)
      }
    }
    const textures = maps.map(data => {
      const tx = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tx)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data.buffer))
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      return tx
    })
    ;[texWood, texNorm, texRough] = textures

    const hasFloatLinear = Boolean(gl.getExtension('OES_texture_float_linear'))
    const loadF32 = async url => {
      const r = await fetch(url)
      if (!r.ok) throw new Error(`IBL_FETCH_FAILED ${url}`)
      return new Float32Array(await r.arrayBuffer())
    }

    try {
      const manifestRes = await fetch(`${assetBaseUrl}/ibl-manifest.json`).then(r => r.json())
      if (hasFloatLinear) {
        const brdfF32 = await loadF32(`${assetBaseUrl}/${manifestRes.brdf_file}`)
        texBrdf = makeFloatTex(brdfF32, manifestRes.brdf_size, manifestRes.brdf_size, false, true)
        const loadedEnvs = []
        for (const e of manifestRes.envs) {
          const [irr, pref] = await Promise.all([
            loadF32(`${assetBaseUrl}/${e.irr_file}`),
            loadF32(`${assetBaseUrl}/${e.pref_file}`)
          ])
          loadedEnvs.push([
            makeFloatTex(irr, e.irr_w, e.irr_h, true),
            makeFloatTex(pref, e.pref_w, e.pref_h, true)
          ])
        }
        envTextures = loadedEnvs
        envNames = manifestRes.envs.map(e => e.name)
      }
      assetsReady = true
    } catch (err) {
      console.warn('Studio IBL fallback active:', err.message)
      assetsReady = false
    }
    render()
  }

  // Scene state
  const cam = { yaw: 0.54, pitch: 0.31, zoom: 1.0 }
  let envIndex = 0
  let explode = 0, trialColor=null
  let dimsOn = false
  let selectedIndex = -1,selectedScope=new Set()
  let selectedFeature = null
  let ambiguousFeatures = []
  let panelOpen = false

  // Geometry state
  let partList = [] // [{ id, index, center, minB, maxB, size, explodeVec, cmf }]
  let vertexCount = 0
  let cpuPos = new Float32Array(0)
  let cpuPart = new Float32Array(0)
  let minB = [0, 0, 0]
  let maxB = [100, 100, 100]
  let overallEnvelope = null
  let bodyEnvelope = null
  let currentOffsets = []
  let lastCamMat = null
  const frameTimes = []

  function bindAttr(name, data, size) {
    if (!buffers[name]) buffers[name] = gl.createBuffer()
    const loc = gl.getAttribLocation(prog, name)
    if (loc < 0) return
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[name])
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
  }

  function setMeshData({ trisByPart, frames={}, cmfByPart = {}, boundsMm = null, bodyEnvelopeMm = null }) {
    const entries = Object.entries(trisByPart || {})
    let totalFloats = 0
    for (const [id, arr] of entries) {
      if (!Array.isArray(arr) || !arr.length || arr.length % 9 || !arr.every(Number.isFinite)) {
        throw Error(`零件 ${id} 三角网格不完整，请刷新模型`)
      }
      totalFloats += arr.length
    }
    const totalVerts = totalFloats / 3

    const posArr = new Float32Array(totalVerts * 3)
    const norArr = new Float32Array(totalVerts * 3)
    const tanArr = new Float32Array(totalVerts * 3)
    const bitArr = new Float32Array(totalVerts * 3)
    const uvArr = new Float32Array(totalVerts * 2)
    const partArr = new Float32Array(totalVerts)

    let gMinX = Infinity, gMinY = Infinity, gMinZ = Infinity
    let gMaxX = -Infinity, gMaxY = -Infinity, gMaxZ = -Infinity
    const partsMeta = []

    let vCursor = 0
    entries.forEach(([partId, rawArr], pIdx) => {
      let pMinX = Infinity, pMinY = Infinity, pMinZ = Infinity
      let pMaxX = -Infinity, pMaxY = -Infinity, pMaxZ = -Infinity
      const firstVertex = vCursor
      const {origin_mm:[ox,oy,oz]=[0,0,0],axes=[[1,0,0],[0,1,0],[0,0,1]]}=frames[partId]??{}
      for (let i = 0; i < rawArr.length; i += 9) {
        const ax = rawArr[i], ay = rawArr[i + 1], az = rawArr[i + 2]
        const bx = rawArr[i + 3], by = rawArr[i + 4], bz = rawArr[i + 5]
        const cx = rawArr[i + 6], cy = rawArr[i + 7], cz = rawArr[i + 8]
        const e1x = bx - ax, e1y = by - ay, e1z = bz - az
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
        let nx = e1y * e2z - e1z * e2y
        let ny = e1z * e2x - e1x * e2z
        let nz = e1x * e2y - e1y * e2x
        const nl = Math.hypot(nx, ny, nz) || 1
        nx /= nl; ny /= nl; nz /= nl

        // Box-projected tangent/bitangent/UV for consistent scale across arbitrary OCCT geometry
        const [x,y,z]=axes.map(([i,j,k])=>Math.abs(nx*i+ny*j+nz*k))
        const [tx,ty,tz]=x>y&&x>z?axes[1]:axes[0]
        const [bxv,byv,bzv]=z>=x&&z>=y?axes[1]:axes[2]
        const tri = [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]
        for (const [px, py, pz] of tri) {
          posArr[vCursor * 3] = px
          posArr[vCursor * 3 + 1] = py
          posArr[vCursor * 3 + 2] = pz
          norArr[vCursor * 3] = nx
          norArr[vCursor * 3 + 1] = ny
          norArr[vCursor * 3 + 2] = nz
          tanArr[vCursor * 3] = tx
          tanArr[vCursor * 3 + 1] = ty
          tanArr[vCursor * 3 + 2] = tz
          bitArr[vCursor * 3] = bxv
          bitArr[vCursor * 3 + 1] = byv
          bitArr[vCursor * 3 + 2] = bzv
          uvArr[vCursor * 2] = (px-ox)*tx+(py-oy)*ty+(pz-oz)*tz
          uvArr[vCursor * 2 + 1] = (px-ox)*bxv+(py-oy)*byv+(pz-oz)*bzv
          partArr[vCursor] = pIdx
          vCursor++

          if (px < pMinX) pMinX = px; if (px > pMaxX) pMaxX = px
          if (py < pMinY) pMinY = py; if (py > pMaxY) pMaxY = py
          if (pz < pMinZ) pMinZ = pz; if (pz > pMaxZ) pMaxZ = pz
        }
      }
      if (pMinX < gMinX) gMinX = pMinX; if (pMaxX > gMaxX) gMaxX = pMaxX
      if (pMinY < gMinY) gMinY = pMinY; if (pMaxY > gMaxY) gMaxY = pMaxY
      if (pMinZ < gMinZ) gMinZ = pMinZ; if (pMaxZ > gMaxZ) gMaxZ = pMaxZ

      partsMeta.push({
        id: partId,
        index: pIdx,
        firstVertex,
        minB: [pMinX, pMinY, pMinZ],
        maxB: [pMaxX, pMaxY, pMaxZ],
        size: [+(pMaxX - pMinX).toFixed(1), +(pMaxY - pMinY).toFixed(1), +(pMaxZ - pMinZ).toFixed(1)],
        center: [(pMinX + pMaxX) / 2, (pMinY + pMaxY) / 2, (pMinZ + pMaxZ) / 2],
        cmf: cmfByPart[partId] ?? {}
      })
    })

    minB = Number.isFinite(gMinX) ? [gMinX, gMinY, gMinZ] : [0, 0, 0]
    maxB = Number.isFinite(gMaxX) ? [gMaxX, gMaxY, gMaxZ] : [100, 100, 100]
    const gSpan=Math.max(...maxB.map((v,i)=>v-minB[i]),1)
    // Spread distinct centre planes monotonically. A stack has a constant
    // gap at both ends and through its centre. Coplanar parts share a shift.
    for(let axis=0;axis<3;axis++){
      const values=[...new Set(partsMeta.map(p=>p.center[axis]))].sort((a,b)=>a-b)
      const ranks=new Map(values.map((v,i)=>[v,i]))
      const span=values.at(-1)-values[0]
      const gap=Math.min(gSpan*.14,Math.max(span*.55,gSpan*.08)/Math.max(1,values.length-1))
      for(const p of partsMeta){
        p.explodeVec??=[0,0,0]
        p.explodeVec[axis]=(ranks.get(p.center[axis])-(values.length-1)/2)*gap
      }
    }

    trialColor=null
    partList = partsMeta
    vertexCount = vCursor
    cpuPos = posArr
    cpuPart = partArr
    overallEnvelope = boundsMm ?? maxB.map((v, i) => v - minB[i])
    bodyEnvelope = bodyEnvelopeMm
    selectedIndex = -1
    selectedScope.clear()
    selectedFeature = null
    ambiguousFeatures = []
    lastCamMat = null

    gl.bindVertexArray(vao)
    bindAttr('aPos', posArr, 3)
    bindAttr('aNor', norArr, 3)
    bindAttr('aTan', tanArr, 3)
    bindAttr('aBit', bitArr, 3)
    bindAttr('aUV', uvArr, 2)
    bindAttr('aPart', partArr, 1)
    gl.bindVertexArray(null)
    render()
  }

  function computeCamera(w, h) {
    // Project all translated corners into the same view basis used for picking.
    const fov=20*Math.PI/180, aspect=w/Math.max(h,1)
    const cy=Math.cos(cam.pitch), sy=Math.sin(cam.pitch), cx=Math.cos(cam.yaw), sx=Math.sin(cam.yaw)
    const dir=[sx*cy,-cx*cy,sy], right=[cx,sx,0], up=[-sx*sy,cx*sy,cy]
    const rect=sel=>{const e=glCanvas.ownerDocument?.querySelector(sel);return e?.getBoundingClientRect()}
    const visible=r=>r?.width&&r.height
    const small=w<=650
    let left=0,top=0,bottom=h,end=w
    for(const sel of ['header','.tools','.mat','#panel','footer','#cmdForm','#collapse']){
      const r=rect(sel)
      if(!visible(r))continue
      if(sel==='header'||sel==='#collapse'||(small&&['.tools','#panel'].includes(sel)))top=Math.max(top,r.bottom)
      else if(sel==='footer'||sel==='#cmdForm'||(sel==='.mat'&&small))bottom=Math.min(bottom,r.top)
      else if(sel==='.mat')end=Math.min(end,r.left)
      else left=Math.max(left,r.right)
    }
    const pad=dimsOn?46:16
    const halfX=Math.max(8,(end-left)/2-pad),halfY=Math.max(8,(bottom-top)/2-pad)
    const tgt=minB.map((v,k)=>(v+maxB[k])/2)
    const focal=h/(2*Math.tan(fov/2))
    let needed=1,farDepth=0,front=0
    const dot=(p,a)=>p[0]*a[0]+p[1]*a[1]+p[2]*a[2]
    for(const p of partList){
      for(let mask=0;mask<8;mask++){
        const v=tgt.map((c,k)=>(mask&(1<<k)?p.maxB:p.minB)[k]+p.explodeVec[k]*explode-c)
        const depth=dot(v,dir)
        needed=Math.max(needed,depth+focal*Math.max(Math.abs(dot(v,right))/halfX,Math.abs(dot(v,up))/halfY))
        front=Math.max(front,depth)
        farDepth=Math.max(farDepth,-depth)
      }
    }
    const dist=Math.max(needed*cam.zoom,front+needed*.01)
    const eye=tgt.map((v,i)=>v+dir[i]*dist)
    const view=lookAt(eye,tgt,[0,0,1])
    const proj=perspective(fov,aspect,Math.max(.0001,(dist-front)/2),2*(dist+farDepth))
    proj[8]=1-(left+end)/w
    proj[9]=(top+bottom)/h-1
    return {mvp:matMul(proj,view),w,h,eye,usable:{left,top,right:end,bottom}}
  }

  function drawOverlay(mvp, w, h, dpr) {
    octx.setTransform(dpr, 0, 0, dpr, 0, 0)
    octx.clearRect(0, 0, w, h)
    if (!vertexCount) return

    const P = (x, y, z) => projectPoint([x, y, z], mvp, w, h)
    const drawFeatureAxisOverlay = () => {
      // Draw ambiguous candidate rings if any
      for (const cand of ambiguousFeatures) {
        const pIdx = partList.findIndex(p => p.id === cand.part_id)
        const off = pIdx >= 0 ? (currentOffsets[pIdx] || [0, 0, 0]) : [0, 0, 0]
        const wc = cand.world_entry_mm || cand.world_center_mm
        if (!wc) continue
        const scr = P(wc[0] + off[0], wc[1] + off[1], wc[2] + off[2])
        if (!scr) continue
        octx.save()
        octx.setLineDash([4, 3])
        octx.strokeStyle = '#d97706'
        octx.lineWidth = 2
        octx.beginPath()
        octx.arc(scr[0], scr[1], 14, 0, Math.PI * 2)
        octx.stroke()
        octx.restore()
      }
      if (!selectedFeature?.feature) return
      const f = selectedFeature.feature
      const pIdx = partList.findIndex(p => p.id === f.part_id)
      const off = pIdx >= 0 ? (currentOffsets[pIdx] || [0, 0, 0]) : [0, 0, 0]
      const wc = f.world_entry_mm || f.world_center_mm
      if (!wc) return
      const centerW = [wc[0] + off[0], wc[1] + off[1], wc[2] + off[2]]
      const ux = f.face_frame?.u_x || [1, 0, 0]
      const axisSpan = 22
      // -u_x is face-local left (delta_mm: [-5, 0]), +u_x is face-local right
      const leftW = [centerW[0] - ux[0] * axisSpan, centerW[1] - ux[1] * axisSpan, centerW[2] - ux[2] * axisSpan]
      const rightW = [centerW[0] + ux[0] * axisSpan, centerW[1] + ux[1] * axisSpan, centerW[2] + ux[2] * axisSpan]
      const pC = P(...centerW), pL = P(...leftW), pR = P(...rightW)
      if (!pC) return
      octx.save()
      // Highlight ring on selected feature
      octx.strokeStyle = '#ea580c'
      octx.fillStyle = 'rgba(234, 88, 12, 0.22)'
      octx.lineWidth = 2.4
      octx.beginPath()
      octx.arc(pC[0], pC[1], 13, 0, Math.PI * 2)
      octx.fill()
      octx.stroke()

      // Highlighted face-local horizontal axis line & directional arrows
      if (pL && pR) {
        octx.strokeStyle = '#0284c7'
        octx.lineWidth = 2.4
        octx.beginPath()
        octx.moveTo(pL[0], pL[1])
        octx.lineTo(pR[0], pR[1])
        octx.stroke()

        const drawArrowHead = (from, to, color) => {
          const ang = Math.atan2(to[1] - from[1], to[0] - from[0])
          octx.fillStyle = color
          octx.beginPath()
          octx.moveTo(to[0], to[1])
          octx.lineTo(to[0] - Math.cos(ang - 0.45) * 9, to[1] - Math.sin(ang - 0.45) * 9)
          octx.lineTo(to[0] - Math.cos(ang + 0.45) * 9, to[1] - Math.sin(ang + 0.45) * 9)
          octx.closePath()
          octx.fill()
        }
        drawArrowHead(pC, pL, '#0284c7')
        drawArrowHead(pC, pR, '#0284c7')

        // Crisp label pill for local axis & feature ID
        const lbl = `${f.part_id}::${f.feature_id}  ← 局部横轴 (-u_x)`
        octx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
        const tw = octx.measureText(lbl).width
        const px = clamp(pC[0], tw / 2 + 14, w - tw / 2 - 14)
        const py = clamp(pC[1] - 28, 22, h - 22)
        roundRect(octx, px - tw / 2 - 8, py - 11, tw + 16, 22, 11)
        octx.fillStyle = 'rgba(15, 23, 42, 0.88)'
        octx.fill()
        octx.fillStyle = '#f8fafc'
        octx.textAlign = 'center'
        octx.textBaseline = 'middle'
        octx.fillText(lbl, px, py + 0.5)
      }
      octx.restore()
    }

    drawFeatureAxisOverlay()
    if (!dimsOn) return
    const fmt = v => `${+v.toFixed(1)} mm`
    const dimPill = (x, y, text, strong) => {
      octx.font = (strong ? '700' : '600') + ' 11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
      const tw = octx.measureText(text).width, padX = 7, hh = 19
      x = clamp(x, tw / 2 + padX + 6, w - tw / 2 - padX - 6)
      y = clamp(y, hh, h - hh)
      roundRect(octx, x - tw / 2 - padX, y - hh / 2, tw + padX * 2, hh, 9.5)
      octx.fillStyle = strong ? 'rgba(255,252,245,.95)' : 'rgba(255,252,245,.88)'
      octx.fill()
      octx.lineWidth = 1
      octx.strokeStyle = strong ? 'rgba(120,98,66,.55)' : 'rgba(130,112,84,.40)'
      octx.stroke()
      octx.fillStyle = strong ? '#3a2f21' : '#5d5140'
      octx.textAlign = 'center'
      octx.textBaseline = 'middle'
      octx.fillText(text, x, y + 0.5)
    }
    const drawDim = (a, b, nx, ny, off, label, strong) => {
      if (!a || !b) return
      const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
      const A = [a[0] + nx * off, a[1] + ny * off]
      const B = [b[0] + nx * off, b[1] + ny * off]
      octx.save()
      octx.lineCap = 'round'
      octx.strokeStyle = strong ? 'rgba(110,94,68,.45)' : 'rgba(120,104,80,.38)'
      octx.lineWidth = 1
      octx.beginPath()
      octx.moveTo(a[0] + nx * 3, a[1] + ny * 3); octx.lineTo(A[0] + nx * 5, A[1] + ny * 5)
      octx.moveTo(b[0] + nx * 3, b[1] + ny * 3); octx.lineTo(B[0] + nx * 5, B[1] + ny * 5)
      octx.stroke()
      octx.strokeStyle = strong ? 'rgba(72,60,42,.78)' : 'rgba(96,84,64,.55)'
      octx.beginPath(); octx.moveTo(A[0], A[1]); octx.lineTo(B[0], B[1]); octx.stroke()
      dimPill((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, label, strong)
      octx.restore()
    }

    const [W, D, H] = overallEnvelope
    drawDim(P(minB[0], minB[1], minB[2]), P(maxB[0], minB[1], minB[2]), 0, 1, 36, `W ${fmt(W)}`, true)
    drawDim(P(minB[0], minB[1], minB[2]), P(minB[0], minB[1], maxB[2]), -1, 0, 42, `H ${fmt(H)}`, true)
    drawDim(P(maxB[0], minB[1], minB[2]), P(maxB[0], maxB[1], minB[2]), 0, 1, 32, `D ${fmt(D)}`, true)
    if (bodyEnvelope && Math.abs(bodyEnvelope[2] - H) > 0.5) {
      drawDim(P(maxB[0], minB[1], minB[2]), P(maxB[0], minB[1], minB[2] + bodyEnvelope[2]), 1, 0, 34, `Body H ${fmt(bodyEnvelope[2])}`, false)
    }
  }

  function render() {
    const t0 = performance.now()
    const w = glCanvas.clientWidth
    const h = glCanvas.clientHeight
    if (!w || !h) return
    const dpr = Math.min(2.0, window.devicePixelRatio || 1)
    const pw = Math.round(w * dpr)
    const ph = Math.round(h * dpr)
    if (glCanvas.width !== pw || glCanvas.height !== ph) {
      glCanvas.width = pw; glCanvas.height = ph
      ovCanvas.width = pw; ovCanvas.height = ph
    }

    lastCamMat = computeCamera(w, h)
    const { eye, mvp } = lastCamMat
    const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), a = Math.cos(cam.pitch), b = Math.sin(cam.pitch)
    const f = 2 * Math.tan(10 * Math.PI / 180)

    gl.viewport(0, 0, pw, ph)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.disable(gl.DEPTH_TEST)

    // Pass 1: Studio room gradient & generalized contact shadow
    gl.useProgram(bgProg)
    const ub = n => gl.getUniformLocation(bgProg, n)
    gl.uniform2f(ub('uRes'), pw, ph)
    gl.uniform3fv(ub('uEye'), eye)
    gl.uniform3fv(ub('uMinB'), minB)
    gl.uniform3fv(ub('uMaxB'), maxB)
    gl.uniform3f(ub('uAxisX'), c * f * w / h, s * f * w / h, 0)
    gl.uniform3f(ub('uAxisY'), -s * b * f, c * b * f, a * f)
    gl.uniform3f(ub('uAxisZ'), -s * a, c * a, -b)
    gl.uniform1f(ub('uMood'), [0, 0.43, 1.0][envIndex % 3])
    gl.uniform1f(ub('uExpl'), explode)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // Pass 2: Multi-part PBR product geometry
    if (vertexCount > 0) {
      gl.enable(gl.DEPTH_TEST)
      gl.useProgram(prog)
      gl.bindVertexArray(vao)
      const ul = n => gl.getUniformLocation(prog, n)

      const shiftFlat = new Float32Array(partList.length * 3)
      const colorFlat = new Float32Array(partList.length * 4)
      const surfaceFlat=new Float32Array(partList.length*4)
      const pbrFlat = new Float32Array(partList.length * 4)
      const emiFlat = new Float32Array(partList.length * 4)
      currentOffsets = []

      for (let i = 0; i < partList.length; i++) {
        const p = partList[i]
        const off = [p.explodeVec[0] * explode, p.explodeVec[1] * explode, p.explodeVec[2] * explode]
        currentOffsets.push(off)
        shiftFlat[i * 3] = off[0]; shiftFlat[i * 3 + 1] = off[1]; shiftFlat[i * 3 + 2] = off[2]

        const rgb = hexToRgb(trialColor?.id===p.id?trialColor.color:p.cmf?.color_hex)
        colorFlat[i * 4] = rgb[0]; colorFlat[i * 4 + 1] = rgb[1]; colorFlat[i * 4 + 2] = rgb[2]; colorFlat[i * 4 + 3] = selectedScope.has(p.id)?1:0
        pbrFlat[i * 4] = Number(p.cmf?.roughness ?? 1)
        pbrFlat[i * 4 + 1] = Number(p.cmf?.metalness ?? 0)
        pbrFlat[i * 4 + 2] = patternCodeFromCmf(p.cmf)
        pbrFlat[i * 4 + 3] = Number(p.cmf?.clearcoat ?? 0)
        surfaceFlat.set([(p.cmf?.grain_angle_deg??0)*Math.PI/180,p.cmf?.grain_scale_mm??450,(p.cmf?.grain_seed??0)*0.61803399,p.cmf?.clearcoat_roughness??0.2],4*i)

        const eRgb = p.cmf?.emissive_hex ? hexToRgb(p.cmf.emissive_hex) : [0, 0, 0]
        emiFlat[i * 4] = eRgb[0]; emiFlat[i * 4 + 1] = eRgb[1]; emiFlat[i * 4 + 2] = eRgb[2]; emiFlat[i * 4 + 3] = Number(p.cmf?.emissive_intensity ?? 0)
      }

      gl.uniformMatrix4fv(ul('uMvp'), false, mvp)
      gl.uniform3fv(ul('uEye'), eye)
      gl.uniform3fv(ul('uMinB'), minB)
      gl.uniform3fv(ul('uMaxB'), maxB)
      gl.uniform1f(ul('uExpl'), explode)
      gl.uniform1f(ul('uLight'), [3.4, 3.7, 1.35][envIndex % 3])
      gl.uniform1i(ul('uSelected'), selectedIndex)

      const envPair = envTextures[envIndex % envTextures.length]
      const texList = [texWood, texNorm, texRough, envPair[0], envPair[1], texBrdf]
      ;['uWoodTex', 'uNormTex', 'uRoughTex', 'uIrrTex', 'uPrefTex', 'uBrdfTex'].forEach((name, idx) => {
        gl.activeTexture(gl.TEXTURE0 + idx)
        gl.bindTexture(gl.TEXTURE_2D, texList[idx])
        gl.uniform1i(ul(name), idx)
      })
      for (let start = 0; start < partList.length; start += BATCH_SIZE) {
        const end = start + BATCH_SIZE
        const first = partList[start].firstVertex
        const last = partList[end]?.firstVertex ?? vertexCount
        gl.uniform3fv(ul('uShift[0]'), shiftFlat.subarray(start * 3, end * 3))
        gl.uniform4fv(ul('uColor[0]'), colorFlat.subarray(start * 4, end * 4))
        gl.uniform4fv(ul('uSurface[0]'),surfaceFlat.subarray(start*4,end*4))
        gl.uniform4fv(ul('uPbr[0]'), pbrFlat.subarray(start * 4, end * 4))
        gl.uniform4fv(ul('uEmissive[0]'), emiFlat.subarray(start * 4, end * 4))
        gl.drawArrays(gl.TRIANGLES, first, last - first)
      }
      gl.bindVertexArray(null)
    }

    drawOverlay(mvp, w, h, dpr)
    const dt = performance.now() - t0
    frameTimes.push(dt)
    if (frameTimes.length > 60) frameTimes.shift()
    glCanvas.dataset.diagnostics = JSON.stringify(getDiagnostics())
  }

  function pickAt(clientX, clientY, featuresByPart = null) {
    if (!lastCamMat || !vertexCount) return null
    const rect = glCanvas.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const dpr = Math.min(2.0, window.devicePixelRatio || 1)
    const { mvp, w, h } = lastCamMat
    let bestPart = -1
    let bestTri = -1
    let bestZ = Infinity
    let bestWorld = null
    let bestNormal = null
    for (let i = 0; i < vertexCount; i += 3) {
      const pIdx = Math.round(cpuPart[i])
      const off = currentOffsets[pIdx] || [0, 0, 0]
      const pts = []
      const q = []
      const depth = []
      for (let j = i; j < i + 3; j++) {
        const pt = [cpuPos[3 * j] + off[0], cpuPos[3 * j + 1] + off[1], cpuPos[3 * j + 2] + off[2]]
        const pr = projectPoint(pt, mvp, w, h)
        if (!pr) { q.push(null); break }
        pts.push(pt)
        q.push(pr)
        depth.push(mvp[3] * pt[0] + mvp[7] * pt[1] + mvp[11] * pt[2] + mvp[15])
      }
      if (q.length < 3 || q.includes(null)) continue
      const [[a, b], [c, d], [e, f]] = q
      const det = (d - f) * (a - e) + (e - c) * (b - f)
      if (Math.abs(det) < 1e-6) continue
      const u = ((d - f) * (x - e) + (e - c) * (y - f)) / det
      const v = ((f - b) * (x - e) + (a - e) * (y - f)) / det
      const w0 = 1 - u - v
      if (u < 0 || v < 0 || w0 < 0) continue
      const z = 1 / (u / depth[0] + v / depth[1] + w0 / depth[2])
      if (z < bestZ) {
        bestZ = z
        bestPart = pIdx
        bestTri = Math.floor(i / 3)
        // Perspective-correct barycentric world hit point
        const wu = (u / depth[0]) * z
        const wv = (v / depth[1]) * z
        const ww = (w0 / depth[2]) * z
        bestWorld = [
          (pts[0][0] * wu + pts[1][0] * wv + pts[2][0] * ww),
          (pts[0][1] * wu + pts[1][1] * wv + pts[2][1] * ww),
          (pts[0][2] * wu + pts[1][2] * wv + pts[2][2] * ww)
        ]
        const e1 = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]
        const e2 = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]]
        const nx = e1[1] * e2[2] - e1[2] * e2[1]
        const ny = e1[2] * e2[0] - e1[0] * e2[2]
        const nz = e1[0] * e2[1] - e1[1] * e2[0]
        const nl = Math.hypot(nx, ny, nz) || 1
        bestNormal = [(nx / nl), (ny / nl), (nz / nl)]
      }
    }
    if (bestPart < 0 || !partList[bestPart]) return null
    const part = partList[bestPart]
    const off = currentOffsets[bestPart] || [0, 0, 0]
    const hitModel = [
      (bestWorld[0] - off[0]),
      (bestWorld[1] - off[1]),
      (bestWorld[2] - off[2])
    ]

    // Resolve hit point against real construction-graph features (holes, etc.)
    let featureResolution = { status: 'PART_ONLY', feature: null, candidates: [] }
    const partFeats = featuresByPart?.[part.id]?.features ?? []
    if (partFeats.length > 0) {
      const frame = featuresByPart[part.id].face_frame
      const rel = [
        hitModel[0] - frame.origin_mm[0],
        hitModel[1] - frame.origin_mm[1],
        hitModel[2] - frame.origin_mm[2]
      ]
      const lx = rel[0] * frame.u_x[0] + rel[1] * frame.u_x[1] + rel[2] * frame.u_x[2]
      const ly = rel[0] * frame.u_y[0] + rel[1] * frame.u_y[1] + rel[2] * frame.u_y[2]
      const along=v=>v.reduce((sum,x,i)=>sum+x*frame.u_n[i],0)
      const normal=along(bestNormal)
      const scored=[]
      for(const feature of partFeats){
        const radius=feature.diameter_mm/2
        const dist_mm=Math.hypot(lx-feature.local_xy_mm[0],ly-feature.local_xy_mm[1])
        const sign=feature.face==='A'?1:-1
        const depth=sign*along(feature.world_entry_mm.map((x,i)=>x-hitModel[i]))
        const end=feature.through?featuresByPart[part.id].size_mm[2]:feature.depth_mm
        const eps=Math.min(radius*.1,Math.max(.002,radius*.002))
        if(depth < -eps||depth>end+eps)continue
        const cap=!feature.through&&Math.abs(depth-end)<=eps&&sign*normal>.99
        const rim=Math.abs(depth)<=eps||feature.through&&Math.abs(depth-end)<=eps
        const wall=Math.abs(normal)<.01&&dist_mm<=radius+eps&&dist_mm>=radius-Math.max(eps,Math.min(radius*.1,.08))
        if(cap&&dist_mm<=radius+eps||wall||rim&&Math.abs(dist_mm-radius)<=eps)
          scored.push({feature,dist_mm})
      }
      if (scored.length >= 2) {
        featureResolution = { status: 'AMBIGUOUS', feature: null, candidates: scored.map(s => s.feature) }
      } else if (scored.length >= 1) {
        featureResolution = { status: 'RESOLVED', feature: scored[0].feature, candidates: [scored[0].feature] }
      }
    }

    return {
      ...part,
      tri_index: bestTri,
      depth: +bestZ.toFixed(3),
      hit_world_mm: bestWorld,
      hit_model_mm: hitModel,
      hit_normal: bestNormal,
      css_px: [+x.toFixed(1), +y.toFixed(1)],
      dpr,
      exploded: explode > 0.01,
      face_frame: featuresByPart?.[part.id]?.face_frame ?? null,
      feature_status: featureResolution.status,
      feature: featureResolution.feature,
      feature_candidates: featureResolution.candidates
    }
  }

  /**
   * Occlusion-aware screen-space box selection: samples visible front-most hits on a grid inside
   * the marquee box so occluded parts behind front faces are NOT falsely selected!
   */
  function pickBox(clientX0, clientY0, clientX1, clientY1, featuresByPart = null) {
    const xMin = Math.min(clientX0, clientX1), xMax = Math.max(clientX0, clientX1)
    const yMin = Math.min(clientY0, clientY1), yMax = Math.max(clientY0, clientY1)
    const steps = 6
    const seenParts = new Map()
    const seenFeatures = new Map()
    for (let ix = 0; ix <= steps; ix++) {
      for (let iy = 0; iy <= steps; iy++) {
        const px = xMin + ((xMax - xMin) * ix) / steps
        const py = yMin + ((yMax - yMin) * iy) / steps
        const hit = pickAt(px, py, featuresByPart)
        if (!hit) continue
        if (!seenParts.has(hit.id)) seenParts.set(hit.id, hit)
        if (hit.feature && !seenFeatures.has(hit.feature.global_id)) {
          seenFeatures.set(hit.feature.global_id, hit.feature)
        }
      }
    }
    return {
      visible_parts: [...seenParts.keys()],
      visible_features: [...seenFeatures.values()],
      ambiguous: seenFeatures.size > 1 || seenParts.size > 1
    }
  }

  function updateCmfOnly(cmfByPart = {}) {
    for (const p of partList) {
      if (cmfByPart[p.id]) p.cmf = { ...cmfByPart[p.id] }
    }
    render()
  }

  function projectWorldToClient(worldPt, partId = null) {
    if (!lastCamMat) return null
    const rect = glCanvas.getBoundingClientRect()
    const pIdx = partId ? partList.findIndex(p => p.id === partId) : -1
    const off = pIdx >= 0 ? (currentOffsets[pIdx] || [0, 0, 0]) : [0, 0, 0]
    const pr = projectPoint([worldPt[0] + off[0], worldPt[1] + off[1], worldPt[2] + off[2]], lastCamMat.mvp, lastCamMat.w, lastCamMat.h)
    if (!pr) return null
    return { clientX: +(rect.left + pr[0]).toFixed(1), clientY: +(rect.top + pr[1]).toFixed(1), canvasX: +pr[0].toFixed(1), canvasY: +pr[1].toFixed(1) }
  }

  function getDiagnostics() {
    const sorted = [...frameTimes].sort((a, b) => a - b)
    const p50 = sorted.length ? +sorted[Math.floor(sorted.length * 0.5)].toFixed(2) : 0
    const p95 = sorted.length ? +sorted[Math.floor(sorted.length * 0.95)].toFixed(2) : 0
    return {
      webgl_version: 'WebGL 2.0 (Native #version 300 es)',
      renderer: rendererString,
      is_software_renderer: isSoftwareRenderer,
      triangle_count: Math.floor(vertexCount / 3),
      part_count: partList.length,usable:lastCamMat?.usable,explode,selected:partList[selectedIndex]?.id??null,selected_ids:[...selectedScope],
      draw_calls_per_frame: 1 + Math.ceil(partList.length / BATCH_SIZE),
      frame_time_ms: { p50, p95, samples: sorted.length },
      assets_ready: assetsReady
    }
  }

  function captureSnapshotCanvas() {
    render()
    const c = document.createElement('canvas')
    c.width = glCanvas.width
    c.height = glCanvas.height
    const ct = c.getContext('2d')
    ct.drawImage(glCanvas, 0, 0)
    ct.drawImage(ovCanvas, 0, 0)
    return c
  }

  loadStudioAssets()

  return {
    cam,
    get partList() { return partList },
    get envNames() { return envNames },
    get envIndex() { return envIndex },
    get explode() { return explode },
    get dimsOn() { return dimsOn },
    get selectedIndex() { return selectedIndex },
    get selectedFeature() { return selectedFeature },
    get bounds() { return { minB, maxB, size: overallEnvelope } },
    setMeshData,
    assertRendered(ids) {
      const expected = new Set(Array.isArray(ids) ? ids : [])
      if (!expected.size || !lastCamMat || gl.isContextLost() || gl.getError() !== gl.NO_ERROR ||
          !partList.length || expected.size !== ids.length || expected.size !== partList.length ||
          partList.some(p => !expected.has(p.id))) throw Error('三维预览不完整，请刷新模型')
    },
    updateCmfOnly,
    setEnv(i) { envIndex = i; render() },
    previewColor(value){trialColor=value;render()},
    setExplode(v) { explode = clamp(v, 0, 1); render() },
    setDimsOn(v) { dimsOn = Boolean(v); render() },
    setScope(ids) {
      if(ids.length===selectedScope.size&&ids.every(id=>selectedScope.has(id)))return
      selectedScope=new Set(ids);render()
    },
    setSelectedIndex(i) { selectedScope.clear();selectedIndex = i; if (i < 0) { selectedFeature = null; ambiguousFeatures = [] } render() },
    setSelectedFeature(sf) { selectedFeature = sf; ambiguousFeatures = []; render() },
    setAmbiguousFeatures(list) { ambiguousFeatures = Array.isArray(list) ? list : []; render() },
    setPanelOpen(v) { panelOpen = Boolean(v); render() },
    pickAt,
    pickBox,
    projectWorldToClient,
    render,
    getDiagnostics,
    captureSnapshotCanvas
  }
}
