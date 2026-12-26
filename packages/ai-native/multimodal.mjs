// Pluggable Multimodal Creative Intake:
// Supports single image, multi-image, sketch, natural language, and image+text combinations.
// Preserves strict 6-state epistemic provenance and replaceable vision model architecture.
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { buildProductIntent, createIntentField, nowIso } from './intent.mjs'

const PNG_SIG = '89504e470d0a1a0a'
const JPEG_SIG = 'ffd8ff'
const MAX_IMAGE_BYTES = 12 * 1024 * 1024

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function parsePngDimensions(buf) {
  if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== PNG_SIG) return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), mime: 'image/png' }
}

function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf.subarray(0, 3).toString('hex') !== JPEG_SIG) return null
  let offset = 2
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) break
    const marker = buf[offset + 1]
    const len = buf.readUInt16BE(offset + 2)
    if (marker >= 0xc0 && marker <= 0xc3 && offset + 9 <= buf.length) {
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7), mime: 'image/jpeg' }
    }
    if (len < 2) break
    offset += 2 + len
  }
  return { width: null, height: null, mime: 'image/jpeg' }
}

/**
 * Deterministic local raster inspector (always available offline).
 * Extracts objective pixel geometry, aspect ratio, and dominant brightness/color cues
 * using @napi-rs/canvas when available, without fabricating semantic product guesses.
 */
export async function inspectImageLocally(imagePath) {
  const bytes = await readFile(imagePath)
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error('INVALID_IMAGE_SIZE')
  }
  const png = parsePngDimensions(bytes)
  const jpeg = png ? null : parseJpegDimensions(bytes)
  const meta = png ?? jpeg
  if (!meta) throw new Error('UNSUPPORTED_IMAGE_FORMAT_PNG_OR_JPEG_REQUIRED')

  let colorStats = null
  try {
    const { canvas } = await import('../../skills/image2product/scripts/native/pdf-deps.mjs')
    const cMod = canvas()
    if (cMod?.loadImage && cMod?.createCanvas) {
      const img = await cMod.loadImage(bytes)
      const w = Math.min(64, img.width || meta.width || 64)
      const h = Math.min(64, img.height || meta.height || 64)
      const surf = cMod.createCanvas(w, h)
      const ctx = surf.getContext('2d')
      ctx.drawImage(img, 0, 0, w, h)
      const data = ctx.getImageData(0, 0, w, h).data
      let r = 0, g = 0, b = 0, dark = 0, bright = 0, n = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 16) continue
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
        if (lum < 70) dark++
        if (lum > 210) bright++
      }
      if (n > 0) {
        const avgR = Math.round(r / n), avgG = Math.round(g / n), avgB = Math.round(b / n)
        const hex = '#' + [avgR, avgG, avgB].map(v => v.toString(16).padStart(2, '0')).join('')
        colorStats = {
          mean_rgb: [avgR, avgG, avgB],
          mean_hex: hex,
          dark_pixel_ratio: +(dark / n).toFixed(3),
          bright_pixel_ratio: +(bright / n).toFixed(3),
          likely_line_sketch: bright / n > 0.7 && dark / n > 0.01 && dark / n < 0.25
        }
      }
    }
  } catch {
    colorStats = null
  }

  return {
    sha256: sha256(bytes),
    bytes: bytes.length,
    mime: meta.mime,
    width_px: meta.width,
    height_px: meta.height,
    aspect_ratio: meta.width && meta.height ? +(meta.width / meta.height).toFixed(4) : null,
    color_stats: colorStats
  }
}

/**
 * Pluggable Vision Model Provider Registry (model-replaceable, no vendor lock-in).
 * - host_vision: structured visual observations supplied by the active multimodal host agent
 * - local_raster_inspector: offline deterministic pixel/aspect/sketch analyzer (never guesses hidden dims)
 * - gemini_api_vision / openai_compatible_vision: real remote multimodal API adapters (opt-in only,
 *   blocked when I2P_OFFLINE=1 or missing explicit user authorization & endpoint/key).
 */
export function createVisionProviderRegistry() {
  const providers = new Map()

  providers.set('host_vision', {
    id: 'host_vision',
    mode: 'host_multimodal_agent',
    offline_capable: true,
    async analyze({ images, host_observations = [] }) {
      const observations = []
      for (const obs of host_observations) {
        if (!obs || !obs.field) continue
        observations.push({
          field: obs.field,
          value: obs.value,
          source: obs.source ?? `host_vision:${images[0]?.sha256?.slice(0, 12) ?? 'attached'}`,
          confidence: obs.confidence ?? 0.85,
          scope: obs.scope ?? 'visual_reference',
          modality: obs.modality ?? 'image',
          unit: obs.unit ?? null,
          note: obs.note ?? 'Observed by host multimodal model'
        })
      }
      return { provider: 'host_vision', observations, warnings: [] }
    }
  })

  providers.set('local_raster_inspector', {
    id: 'local_raster_inspector',
    mode: 'deterministic_local_raster',
    offline_capable: true,
    async analyze({ images }) {
      const observations = []
      const warnings = []
      for (const [idx, img] of images.entries()) {
        if (img.aspect_ratio) {
          observations.push({
            field: idx === 0 ? 'reference_image_aspect_ratio' : `reference_image_${idx + 1}_aspect_ratio`,
            value: img.aspect_ratio,
            source: `local_raster:${img.sha256.slice(0, 12)}`,
            confidence: 1.0,
            scope: 'visual_reference',
            modality: img.modality ?? 'image',
            note: `Measured raster dimensions ${img.width_px}x${img.height_px} px (${img.mime})`
          })
        }
        if (img.color_stats) {
          observations.push({
            field: idx === 0 ? 'reference_dominant_tone_hex' : `reference_${idx + 1}_dominant_tone_hex`,
            value: img.color_stats.mean_hex,
            source: `local_raster:${img.sha256.slice(0, 12)}`,
            confidence: 0.9,
            scope: 'cmf_visual_cue',
            modality: img.modality ?? 'image',
            note: img.color_stats.likely_line_sketch
              ? 'High-contrast light background consistent with line sketch'
              : 'Measured mean RGB tone from raster image (not a calibrated Pantone/RAL measurement)'
          })
        }
      }
      warnings.push('Local raster inspector provides objective pixel metadata only; semantic product parts and dimensions require host multimodal vision or explicit user input.')
      return { provider: 'local_raster_inspector', observations, warnings }
    }
  })

  // Real opt-in external vision model adapter (Gemini GenerateContent REST API) — strictly gated by offline & auth
  providers.set('gemini_api_vision', {
    id: 'gemini_api_vision',
    mode: 'remote_vision_api',
    offline_capable: false,
    async analyze({ images, prompt = '', api_key, model = 'gemini-2.5-flash', authorized = false }) {
      if (process.env.I2P_OFFLINE === '1') throw new Error('VISION_API_BLOCKED_OFFLINE_MODE')
      if (!authorized) throw new Error('VISION_API_EXPLICIT_CONSENT_REQUIRED')
      const key = api_key || process.env.GEMINI_API_KEY
      if (!key) throw new Error('GEMINI_API_KEY_REQUIRED')
      const parts = [
        {
          text:
            'Analyze the attached product image(s). Return strict JSON with key "observations": array of ' +
            '{field, value, confidence, scope, note}. Never fabricate hidden internal dimensions; mark unknowns separately. ' +
            `User context: ${prompt}`
        }
      ]
      for (const img of images) {
        const bytes = await readFile(img.stored_path)
        parts.push({ inline_data: { mime_type: img.mime, data: bytes.toString('base64') } })
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json' } })
      })
      if (!res.ok) throw new Error(`GEMINI_VISION_HTTP_${res.status}`)
      const json = await res.json()
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}'
      const parsed = JSON.parse(text)
      return {
        provider: `gemini_api_vision:${model}`,
        observations: Array.isArray(parsed.observations) ? parsed.observations : [],
        warnings: []
      }
    }
  })

  // Real opt-in OpenAI-compatible Vision API adapter (supports OpenAI / DeepSeek / Qwen / local vLLM)
  providers.set('openai_compatible_vision', {
    id: 'openai_compatible_vision',
    mode: 'remote_vision_api',
    offline_capable: false,
    async analyze({ images, prompt = '', api_key, base_url, model, authorized = false }) {
      if (process.env.I2P_OFFLINE === '1') throw new Error('VISION_API_BLOCKED_OFFLINE_MODE')
      if (!authorized) throw new Error('VISION_API_EXPLICIT_CONSENT_REQUIRED')
      if (!api_key || !base_url || !model) throw new Error('VISION_API_CONFIG_REQUIRED')
      const content = [
        {
          type: 'text',
          text:
            'Analyze the product image(s) and return JSON {"observations":[{"field","value","confidence","scope","note"}]}. ' +
            `Do not invent hidden dimensions. User context: ${prompt}`
        }
      ]
      for (const img of images) {
        const bytes = await readFile(img.stored_path)
        content.push({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${bytes.toString('base64')}` } })
      }
      const res = await fetch(`${base_url.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api_key}` },
        body: JSON.stringify({ model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content }] })
      })
      if (!res.ok) throw new Error(`OPENAI_VISION_HTTP_${res.status}`)
      const json = await res.json()
      const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? '{}')
      return {
        provider: `openai_compatible_vision:${model}`,
        observations: Array.isArray(parsed.observations) ? parsed.observations : [],
        warnings: []
      }
    }
  })

  return {
    list: () => [...providers.values()].map(p => ({ id: p.id, mode: p.mode, offline_capable: p.offline_capable })),
    register: (id, impl) => providers.set(id, impl),
    get: id => {
      const p = providers.get(id)
      if (!p) throw new Error(`UNKNOWN_VISION_PROVIDER ${id}`)
      return p
    }
  }
}

export function inferProductTypeFromMultimodal({ natural_language = '', visual_observations = [] } = {}) {
  const combined = [
    natural_language,
    ...visual_observations.map(o => `${o.field} ${o.value} ${o.note ?? ''}`)
  ].join(' ')

  if (/无线音箱|蓝牙音箱|音箱|speaker|bluetooth\s*speaker/i.test(combined)) return 'wireless_speaker'
  if (/咖啡机|意式|espresso|coffee\s*machine|coffee\s*maker/i.test(combined)) return 'coffee_machine'
  if (/台灯|桌灯|desk\s*lamp|table\s*lamp|lamp/i.test(combined)) return 'desk_lamp'
  if (/水杯|保温杯|杯子|tumbler|mug|water\s*bottle|cup/i.test(combined)) return 'insulated_tumbler'
  if (/电动工具|电钻|螺丝刀|power\s*tool|drill\s*housing/i.test(combined)) return 'power_tool_housing'
  if (/工业仪器|仪器外壳|机箱|仪表|industrial\s*enclosure|instrument\s*enclosure|enclosure/i.test(combined)) return 'industrial_enclosure'
  if (/阶梯|六格|书架|书柜|bookcase|shelf/i.test(combined)) return 'stepped_6_bay_bookcase'
  return null
}

/**
 * Full multimodal intake pipeline:
 * 1. Validates & hashes real local images (single/multiple/sketches), copies into project assets/
 * 2. Runs deterministic local raster inspection + configured vision provider (host_vision or opt-in remote API)
 * 3. Builds 6-state ProductIntent preserving strict separation of observed / stated / inferred / proposed / unknown
 * 4. Detects conflicts between visual cues and explicit user text rather than silently overriding.
 */
export async function ingestMultimodalCreativeInput({
  projectAssetsDir,
  natural_language = '',
  images = [],
  visual_observations = [],
  sketch_notes = [],
  existing_intent = null,
  vision_provider = 'host_vision',
  vision_options = {},
  registry = createVisionProviderRegistry()
} = {}) {
  const ts = nowIso()
  await mkdir(projectAssetsDir, { recursive: true })

  const storedImages = []
  for (const [idx, item] of images.entries()) {
    const filePath = typeof item === 'string' ? item : item?.path
    if (!filePath) throw new Error('IMAGE_PATH_REQUIRED')
    const inspected = await inspectImageLocally(filePath)
    const ext = inspected.mime === 'image/png' ? '.png' : '.jpg'
    const storedName = `ref-${idx + 1}-${inspected.sha256.slice(0, 12)}${ext}`
    const storedPath = join(projectAssetsDir, storedName)
    await copyFile(filePath, storedPath)
    storedImages.push({
      index: idx + 1,
      original_name: basename(filePath),
      stored_name: storedName,
      stored_path: storedPath,
      modality: typeof item === 'object' && item.modality ? item.modality : inspected.color_stats?.likely_line_sketch ? 'sketch' : 'image',
      caption: typeof item === 'object' ? item.caption ?? null : null,
      ...inspected
    })
  }

  // Always run objective local raster stats when images are present
  const localProvider = registry.get('local_raster_inspector')
  const localRes = storedImages.length
    ? await localProvider.analyze({ images: storedImages })
    : { provider: 'local_raster_inspector', observations: [], warnings: [] }

  // Run selected vision model provider (host_vision by default, or opt-in remote API)
  const chosenProvider = registry.get(vision_provider)
  const visionRes = await chosenProvider.analyze({
    images: storedImages,
    prompt: natural_language,
    host_observations: visual_observations,
    ...vision_options
  })

  // P1 Honesty Rule: Explicitly distinguish whether an actual vision model executed inference
  // vs local pixel metadata only. Fixed keyword regex NEVER counts as visual understanding.
  const realVisionExecuted =
    (vision_provider === 'host_vision' && visionRes.observations.length > 0) ||
    (chosenProvider.mode === 'remote_vision_api' && visionRes.observations.length > 0) ||
    (chosenProvider.mode === 'custom_vision_model' && visionRes.observations.length > 0)

  const visionStatus = !storedImages.length
    ? 'NO_IMAGE_PROVIDED'
    : realVisionExecuted
      ? (chosenProvider.mode === 'host_multimodal_agent' ? 'HOST_VISION_EXECUTED' : 'VISION_MODEL_EXECUTED')
      : 'VISION_MODEL_UNAVAILABLE_OR_NO_OBSERVATIONS'

  const mergedVisualObs = [...localRes.observations, ...visionRes.observations]
  const intent = buildProductIntent({
    natural_language,
    visual_observations: mergedVisualObs,
    sketch_notes,
    existing_intent,
    source_ref: storedImages.length ? `multimodal:${storedImages[0].sha256.slice(0, 12)}` : 'natural_language'
  })

  // Detect product_type cleanly: ONLY trust text cues as USER_STATED or REAL vision model observations
  // as VISUALLY_OBSERVED — never claim visual recognition when no vision model ran!
  const textInferredType = inferProductTypeFromMultimodal({ natural_language })
  const visionInferredType = realVisionExecuted
    ? inferProductTypeFromMultimodal({ visual_observations: visionRes.observations })
    : null
  const inferredType = textInferredType || visionInferredType

  if (inferredType) {
    const statedInText = Boolean(textInferredType)
    intent.fields.product_type = createIntentField({
      value: inferredType,
      status: statedInText ? 'USER_STATED' : 'VISUALLY_OBSERVED',
      source: statedInText ? 'natural_language' : visionRes.provider,
      confidence: statedInText ? 0.98 : 0.85,
      scope: 'product_classification',
      updated_at: ts
    })
    // For non-furniture products, replace furniture-specific default UNKNOWNs with relevant domain unknowns
    if (inferredType !== 'stepped_6_bay_bookcase') {
      for (const k of ['shelf_load_N', 'deflection_limit_mm', 'wall_anchoring', 'bay_height_mm', 'bay_width_mm', 'product_topology', 'bay_layout']) {
        if (intent.fields[k] && !['USER_STATED', 'USER_CONFIRMED'].includes(intent.fields[k].status)) {
          delete intent.fields[k]
        }
      }
      if (!intent.fields.target_drop_or_impact_spec) {
        intent.fields.target_drop_or_impact_spec = createIntentField({
          value: null,
          status: 'UNKNOWN',
          source: 'multimodal_gap_detector',
          confidence: 0,
          scope: 'engineering_requirement',
          why_it_matters: `Drop/impact and environmental protection requirements are not yet confirmed for ${inferredType}`,
          blocking: true,
          updated_at: ts
        })
      }
      if (!intent.fields.internal_component_envelope) {
        intent.fields.internal_component_envelope = createIntentField({
          value: null,
          status: 'UNKNOWN',
          source: 'multimodal_gap_detector',
          confidence: 0,
          scope: 'internal_packaging',
          why_it_matters: 'Internal electro-mechanical/thermal/fluid packaging envelope must be confirmed before Engineering Complete',
          blocking: true,
          updated_at: ts
        })
      }
    }
  } else if (!intent.fields.product_type) {
    intent.fields.product_type = createIntentField({
      value: null,
      status: 'UNKNOWN',
      source: 'multimodal_classifier',
      confidence: 0,
      scope: 'product_classification',
      why_it_matters: 'Product category was not stated in text or confirmed by a multimodal vision observation',
      blocking: true,
      updated_at: ts
    })
  }

  // Record attached media metadata inside intent
  intent.media_attachments = [
    ...(existing_intent?.media_attachments ?? []),
    ...storedImages.map(m => ({
      stored_name: m.stored_name,
      original_name: m.original_name,
      modality: m.modality,
      mime: m.mime,
      sha256: m.sha256,
      width_px: m.width_px,
      height_px: m.height_px,
      aspect_ratio: m.aspect_ratio,
      dominant_tone_hex: m.color_stats?.mean_hex ?? null,
      recorded_at: ts
    }))
  ]

  // Check for explicit conflicts between visual observations and user-stated dimensions
  const conflicts = []
  for (const obs of visionRes.observations) {
    const existingField = intent.fields[obs.field]
    if (
      existingField &&
      existingField.status === 'USER_STATED' &&
      typeof existingField.value === 'number' &&
      typeof obs.value === 'number' &&
      Math.abs(existingField.value - obs.value) > Math.max(5, existingField.value * 0.15)
    ) {
      conflicts.push({
        field: obs.field,
        user_stated: existingField.value,
        visually_observed: obs.value,
        note: 'Visual estimate differs significantly from user-stated dimension; user statement takes precedence until confirmed.'
      })
    }
  }

  // Flag missing visual semantic analysis if image was attached without real vision model inference
  const warnings = [...localRes.warnings, ...visionRes.warnings]
  if (storedImages.length && !realVisionExecuted) {
    warnings.push('NO_REAL_VISION_MODEL_INFERENCE: Attached image(s) were inspected for local raster metadata only; semantic product recognition was NOT fabricated from keywords.')
    intent.fields.visual_semantic_interpretation = createIntentField({
      value: null,
      status: 'UNKNOWN',
      source: 'multimodal_honesty_guard',
      confidence: 0,
      scope: 'visual_reference',
      why_it_matters: 'No active vision model executed semantic inference on the attached image(s); connect host multimodal vision or an authorized vision API',
      blocking: !textInferredType,
      updated_at: ts
    })
  }

  return {
    ok: true,
    intent,
    attachments: storedImages,
    vision_provider: visionRes.provider,
    vision_inference_executed: realVisionExecuted,
    vision_status: visionStatus,
    inferred_product_type: inferredType,
    conflicts,
    warnings
  }
}
