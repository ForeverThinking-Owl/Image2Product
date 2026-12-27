// T7 Controlled Visual Refinement Experiment (T7-A Single-Shot vs T7-B Deterministic Search
// vs T7-C LIVE DeepSeek Flash Visual Observation & Local Patch) + Offline Adversarial Fixtures.
//
// Scientific & Honesty Guardrails:
// - Identical starting candidate (isolated R1 snapshot from cloned T6-A project), identical frozen
//   camera, identical foreground segmentation, identical hard MUST constraints, identical evaluator.
// - T6-01.jpg is copied under neutral filename `ref-input.jpg` and explicitly tagged `reused_research_sample`.
// - Hard constraints evaluated FIRST; any violation rejects the candidate regardless of visual gain.
// - Strict cumulative budget cap ($0.25) reserved BEFORE every live API call; API key never logged.
// - Terse stderr progress logging while preserving structured JSON output.
import { execFileSync as gitOutput } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { compileProductGraph } from '../../../packages/ai-native/construction-graph.mjs'
import { buildAssemblyIncremental, clearPartGeometryCache } from '../../../packages/ai-native/part-cache.mjs'
import { renderMeshProjectionPng } from '../../../packages/ai-native/pdf-package.mjs'
import { evaluateVisualAgainstReference, decideRefinementAcceptance } from './lib/visual-metrics.mjs'

const V4_DIR = resolve(process.env.I2P_V4_RESULTS || 'test-results/release')
const OUT_DIR = join(V4_DIR, 't7-controlled')
const IMG_DIR = join(OUT_DIR, 'images')
const REF_PHOTO_SRC = resolve(process.env.I2P_T7_REFERENCE || join(OUT_DIR, 'reference.jpg'))
const CLONED_T6A_CAND = resolve(process.env.I2P_T7_CANDIDATE || join(V4_DIR, 'cloned-t6a-home/Workspace/Projects/aabbbfd221debc21ae0d0e936b1065bf/.image2product/ai-native/candidates/cand-a.json'))
const API_KEY_PATH = resolve(process.env.I2P_T7_KEY_FILE || join(homedir(), '.config/image2product/deepseek.key'))

const HARD_BUDGET_USD = 0.25
const FLASH_INPUT_PER_M = 0.07
const FLASH_OUTPUT_PER_M = 0.28
const MAX_T7C_ROUNDS = 3
const HARD_MAX_HEIGHT_MM = 95.0

const logErr = msg => process.stderr.write(`[T7 ${new Date().toISOString().slice(11, 19)}] ${msg}\n`)

function readApiKey() {
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim()
  if (existsSync(API_KEY_PATH)) return readFileSync(API_KEY_PATH, 'utf8').trim()
  return null
}

function sha16(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 16)
}

/**
 * Reconstruct a clean T7 starting candidate (simulating an unrefined R1 draft before visual polish:
 * off-aspect width/height, plain light grey shell, low-contrast grille) derived strictly from the
 * isolated T6-A custom_product structure without mutating any historical DB!
 */
function buildT7InitialParams(baseCandidate) {
  const p = structuredClone(baseCandidate.parameters)
  // Reset any R3 edits so T7 starts from a genuine unrefined first-draft baseline (slightly wider proportion & neutral silver-grey finish)
  p.width_scale = 0.96
  p.height_scale = 1.00
  p.depth_scale = 1.00
  p.max_overall_height_mm = null
  p.override_housing_material = true
  p.housing_cmf_override = { color_hex: '#9aa3ab', finish: 'BEAD_BLAST_ANODIZED', roughness: 0.40, metalness: 0.78 }
  p.part_patches = {}
  return p
}

async function renderAndEvaluate(params, refBuf, outPngPath, { hardMaxHeightMm = HARD_MAX_HEIGHT_MM, viewPreset = 'iso' } = {}) {
  const compiled = compileProductGraph('custom_product', params)
  const inc = await buildAssemblyIncremental(compiled)
  const png = renderMeshProjectionPng(inc.triangles_by_part, compiled.cmf_by_part, viewPreset, 640)
  if (outPngPath) writeFileSync(outPngPath, png)
  const overallH = inc.bounds_mm?.[2] ?? compiled.envelope_mm?.[2] ?? 0
  const overallW = inc.bounds_mm?.[0] ?? compiled.envelope_mm?.[0] ?? 0
  const ev = await evaluateVisualAgainstReference({
    referenceBuffer: refBuf,
    renderedBuffer: png,
    hardConstraints: {
      geometry_valid: inc.ok,
      max_overall_height_mm: hardMaxHeightMm,
      measured_overall_height_mm: overallH,
      single_view_depth_verified: false
    }
  })
  return { compiled, inc, png, overall_bounds_mm: inc.bounds_mm, overall_height_mm: overallH, overall_width_mm: overallW, eval: ev }
}

/**
 * Call LIVE DeepSeek Flash vision with BOTH real neutral reference image AND current rendered model PNG.
 * Returns structured observation + bounded declarative patch proposal + real token/cost receipt.
 */
async function callLiveVisualObserver({ apiKey, refBuf, renderedBuf, currentParams, round, budgetState }) {
  const estReserve = 0.015
  if (budgetState.spent_usd + estReserve > HARD_BUDGET_USD) {
    return { ok: false, skipped: true, reason: 'HARD_BUDGET_CAP_REACHED' }
  }
  const refB64 = refBuf.toString('base64')
  const renB64 = renderedBuf.toString('base64')
  const prompt = [
    'You are an industrial design visual reviewer comparing Image 1 (reference product photo) against Image 2 (current 3D OCCT prototype render from a fixed isometric camera).',
    'Inspect BOTH images carefully. Answer strictly with a valid JSON object (no markdown fences) containing:',
    '{',
    '  "view_id": "iso_frozen",',
    '  "observations": [',
    '    { "region": "silhouette|housing_color|top_controls|front_grille|proportions", "evidence": "what you visually observe", "confidence": 0.0-1.0, "category": "geometry|cmf|camera_or_lighting|unknown" }',
    '  ],',
    '  "protected_features": ["overall_height <= 95mm", "rear_holes"],',
    '  "proposed_patch": {',
    '    "width_scale": number between 0.72 and 1.15,',
    '    "height_scale": number between 0.85 and 1.01,',
    '    "depth_scale": number between 0.80 and 1.15,',
    '    "housing_color_hex": "#RRGGBB matching Image 1 main body tone"',
    '  },',
    '  "expected_improvement": "brief falsifiable prediction",',
    '  "recheck_method": "compare Mask IoU, Boundary IoU, contour distance, and CMF Delta-E under same frozen camera"',
    '}',
    `Current bounded parameters: width_scale=${currentParams.width_scale}, height_scale=${currentParams.height_scale}, depth_scale=${currentParams.depth_scale}, housing_color_hex=${currentParams.housing_cmf_override?.color_hex ?? '#8a929a'}.`,
    'Hard constraint: overall height MUST remain <= 95.0 mm (do NOT exceed height_scale 1.01). Keep all unobservable internals/back-side depth as UNKNOWN.'
  ].join('\n')

  const t0 = performance.now()
  const resp = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'deepseek-flash',
      temperature: 0.2,
      max_tokens: 6500,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${refB64}` } },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${renB64}` } }
        ]
      }]
    })
  })
  const elapsedMs = +(performance.now() - t0).toFixed(1)
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '')
    return { ok: false, status: resp.status, error: errTxt.slice(0, 200), elapsed_ms: elapsedMs }
  }
  const data = await resp.json()
  const usage = data.usage ?? {}
  const inTok = usage.prompt_tokens ?? 0
  const outTok = usage.completion_tokens ?? 0
  const costUsd = +((inTok / 1e6) * FLASH_INPUT_PER_M + (outTok / 1e6) * FLASH_OUTPUT_PER_M).toFixed(6)
  budgetState.spent_usd = +(budgetState.spent_usd + costUsd).toFixed(6)
  budgetState.calls++
  budgetState.prompt_tokens += inTok
  budgetState.completion_tokens += outTok

  const rawText = data.choices?.[0]?.message?.content ?? ''
  const reasoningText = data.choices?.[0]?.message?.reasoning_content ?? ''
  let parsed = null
  try {
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
    const match = /\{[\s\S]*\}/.exec(cleaned)
    parsed = JSON.parse(match ? match[0] : cleaned)
  } catch {
    parsed = null
  }
  return {
    ok: Boolean(parsed),
    model: data.model ?? 'deepseek-flash',
    round,
    image_hashes: { ref_sha16: sha16(refBuf), rendered_sha16: sha16(renderedBuf) },
    usage: { prompt_tokens: inTok, completion_tokens: outTok, cost_usd: costUsd },
    elapsed_ms: elapsedMs,
    parsed,
    raw_preview: rawText.slice(0, 400),
    reasoning_preview: reasoningText.slice(0, 300)
  }
}

async function main() {
  mkdirSync(IMG_DIR, { recursive: true })
  clearPartGeometryCache()

  const neutralRefPath = join(IMG_DIR, 'ref-input.jpg')
  cpSync(REF_PHOTO_SRC, neutralRefPath)
  const refBuf = readFileSync(neutralRefPath)
  const baseCand = JSON.parse(readFileSync(CLONED_T6A_CAND, 'utf8'))
  const initialParams = buildT7InitialParams(baseCand)

  logErr(`Starting T7 controlled experiment (ref=${sha16(refBuf)}, reused_research_sample=true, budget_cap=$${HARD_BUDGET_USD})`)

  // 0. Noise floor calibration (repeated renders of identical starting model)
  const a0 = await renderAndEvaluate(initialParams, refBuf, join(IMG_DIR, 't7-a-initial.png'))
  const a0Repeat = await renderAndEvaluate(initialParams, refBuf, null)
  const noiseDelta = Math.abs(a0.eval.metrics.composite_visual_score - a0Repeat.eval.metrics.composite_visual_score)
  const noiseFloor = Math.max(0.005, noiseDelta * 3)
  logErr(`T7-A Initial: composite=${a0.eval.metrics.composite_visual_score}, MaskIoU=${a0.eval.metrics.mask_iou}, BoundaryIoU=${a0.eval.metrics.boundary_iou}, CMF_dE=${a0.eval.metrics.cmf_delta_e_cie76}, H=${a0.overall_height_mm}mm, noiseFloor=${noiseFloor}`)

  // 1. T7-A: Single-shot baseline (no refinement)
  const armA = {
    arm: 'T7-A',
    strategy: 'single_shot_baseline',
    live_vision_calls: 0,
    cost_usd: 0,
    overall_bounds_mm: a0.overall_bounds_mm,
    hard_gate_passed: a0.eval.hard_gate_passed,
    metrics: a0.eval.metrics,
    image_rel: 't7-controlled/images/t7-a-initial.png'
  }

  // 2. T7-B: Deterministic bounded coordinate search ONLY (no vision model)
  logErr('Running T7-B deterministic bounded coordinate search (0 vision calls)...')
  const t7bStart = performance.now()
  let bestBParams = structuredClone(initialParams)
  let bestBRun = a0
  const bTrajectory = [{ step: 0, label: 'initial', accepted: true, metrics: a0.eval.metrics }]

  // Bounded coordinate search over whitelisted width_scale, depth_scale, height_scale + neutral palette
  const coordSteps = [
    { key: 'width_scale', candidates: [0.80, 0.86, 0.92, 1.02] },
    { key: 'depth_scale', candidates: [0.90, 1.00, 1.08] },
    { key: 'height_scale', candidates: [0.96, 1.00] },
    { key: 'housing_color', candidates: ['#6e7982', '#52616e', '#3d4f5c', '#2b343d'] }
  ]
  let bStepIdx = 0
  for (const grp of coordSteps) {
    for (const val of grp.candidates) {
      bStepIdx++
      const trial = structuredClone(bestBParams)
      if (grp.key === 'housing_color') {
        trial.housing_cmf_override = { ...(trial.housing_cmf_override ?? {}), color_hex: val }
      } else {
        trial[grp.key] = val
      }
      const run = await renderAndEvaluate(trial, refBuf, null)
      const dec = decideRefinementAcceptance(bestBRun.eval, run.eval, { noiseFloor })
      bTrajectory.push({ step: bStepIdx, param: grp.key, value: val, accepted: dec.accepted, reason: dec.reason, metrics: run.eval.metrics })
      if (dec.accepted) {
        bestBParams = trial
        bestBRun = run
      }
    }
  }
  const bFinal = await renderAndEvaluate(bestBParams, refBuf, join(IMG_DIR, 't7-b-final.png'))
  const armB = {
    arm: 'T7-B',
    strategy: 'deterministic_bounded_coordinate_search',
    live_vision_calls: 0,
    cost_usd: 0,
    evaluations: bStepIdx,
    elapsed_ms: +(performance.now() - t7bStart).toFixed(1),
    overall_bounds_mm: bFinal.overall_bounds_mm,
    hard_gate_passed: bFinal.eval.hard_gate_passed,
    final_params: {
      width_scale: bestBParams.width_scale,
      depth_scale: bestBParams.depth_scale,
      height_scale: bestBParams.height_scale,
      housing_color_hex: bestBParams.housing_cmf_override?.color_hex
    },
    metrics: bFinal.eval.metrics,
    delta_vs_A: {
      composite_visual_score: +(bFinal.eval.metrics.composite_visual_score - a0.eval.metrics.composite_visual_score).toFixed(4),
      mask_iou: +(bFinal.eval.metrics.mask_iou - a0.eval.metrics.mask_iou).toFixed(4),
      cmf_delta_e_reduction: +(a0.eval.metrics.cmf_delta_e_cie76 - bFinal.eval.metrics.cmf_delta_e_cie76).toFixed(3)
    },
    trajectory: bTrajectory,
    image_rel: 't7-controlled/images/t7-b-final.png'
  }
  logErr(`T7-B Done: composite=${bFinal.eval.metrics.composite_visual_score} (d=${armB.delta_vs_A.composite_visual_score}), CMF_dE=${bFinal.eval.metrics.cmf_delta_e_cie76}, ${armB.elapsed_ms} ms`)

  // 3. T7-C: LIVE DeepSeek Flash Visual Observation -> Structured Local Patch -> OCCT Rebuild -> Re-Observe -> Independent Gate
  const apiKey = readApiKey()
  const budgetState = { cap_usd: HARD_BUDGET_USD, spent_usd: 0, calls: 0, prompt_tokens: 0, completion_tokens: 0 }
  let bestCParams = structuredClone(initialParams)
  let bestCRun = a0
  const cRounds = []
  const t7cStart = performance.now()
  let consecutiveNoGain = 0

  if (apiKey) {
    logErr(`Running T7-C LIVE DeepSeek Flash visual observation loop (max ${MAX_T7C_ROUNDS} rounds, budget <= $${HARD_BUDGET_USD})...`)
    for (let round = 1; round <= MAX_T7C_ROUNDS; round++) {
      const obs = await callLiveVisualObserver({
        apiKey,
        refBuf,
        renderedBuf: bestCRun.png,
        currentParams: bestCParams,
        round,
        budgetState
      })
      if (!obs.ok) {
        cRounds.push({ round, status: 'OBSERVER_ERROR', detail: obs })
        break
      }
      const patch = obs.parsed?.proposed_patch ?? {}
      const trial = structuredClone(bestCParams)
      if (Number.isFinite(Number(patch.width_scale))) trial.width_scale = Math.max(0.72, Math.min(1.15, Number(patch.width_scale)))
      if (Number.isFinite(Number(patch.depth_scale))) trial.depth_scale = Math.max(0.80, Math.min(1.15, Number(patch.depth_scale)))
      if (Number.isFinite(Number(patch.height_scale))) trial.height_scale = Math.max(0.85, Math.min(1.01, Number(patch.height_scale)))
      if (typeof patch.housing_color_hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.housing_color_hex)) {
        trial.housing_cmf_override = { ...(trial.housing_cmf_override ?? {}), color_hex: patch.housing_color_hex }
      }

      const roundImgPath = join(IMG_DIR, `t7-c-round-${round}.png`)
      const run = await renderAndEvaluate(trial, refBuf, roundImgPath)
      const dec = decideRefinementAcceptance(bestCRun.eval, run.eval, { noiseFloor })

      // Re-observation confirmation step on accepted round (real dual-image re-check!)
      let recheck = null
      if (dec.accepted && round === 1) {
        recheck = await callLiveVisualObserver({
          apiKey,
          refBuf,
          renderedBuf: run.png,
          currentParams: trial,
          round: `${round}-recheck`,
          budgetState
        })
      }

      cRounds.push({
        round,
        mode: 'LIVE',
        observer_model: obs.model,
        image_hashes: obs.image_hashes,
        observations: obs.parsed?.observations ?? [],
        proposed_patch: patch,
        applied_bounded_params: {
          width_scale: trial.width_scale,
          depth_scale: trial.depth_scale,
          height_scale: trial.height_scale,
          housing_color_hex: trial.housing_cmf_override?.color_hex
        },
        usage: obs.usage,
        recheck_usage: recheck?.usage ?? null,
        overall_bounds_mm: run.overall_bounds_mm,
        eval_metrics: run.eval.metrics,
        hard_gate_passed: run.eval.hard_gate_passed,
        decision: dec,
        image_rel: `t7-controlled/images/t7-c-round-${round}.png`
      })
      logErr(`T7-C Round ${round}: composite=${run.eval.metrics.composite_visual_score}, CMF_dE=${run.eval.metrics.cmf_delta_e_cie76}, decision=${dec.reason}, spent=$${budgetState.spent_usd}`)

      if (dec.accepted) {
        bestCParams = trial
        bestCRun = run
        consecutiveNoGain = 0
      } else {
        consecutiveNoGain++
        if (consecutiveNoGain >= 2) break
      }
    }
  } else {
    logErr('DEEPSEEK_API_KEY missing: T7-C skipped honestly.')
  }

  const cFinal = await renderAndEvaluate(bestCParams, refBuf, join(IMG_DIR, 't7-c-final.png'))
  const armC = {
    arm: 'T7-C',
    strategy: 'live_visual_observation_plus_local_patch',
    execution_mode: apiKey ? 'LIVE' : 'SKIPPED_NO_KEY',
    live_vision_calls: budgetState.calls,
    budget: budgetState,
    elapsed_ms: +(performance.now() - t7cStart).toFixed(1),
    overall_bounds_mm: cFinal.overall_bounds_mm,
    hard_gate_passed: cFinal.eval.hard_gate_passed,
    final_params: {
      width_scale: bestCParams.width_scale,
      depth_scale: bestCParams.depth_scale,
      height_scale: bestCParams.height_scale,
      housing_color_hex: bestCParams.housing_cmf_override?.color_hex
    },
    metrics: cFinal.eval.metrics,
    delta_vs_A: {
      composite_visual_score: +(cFinal.eval.metrics.composite_visual_score - a0.eval.metrics.composite_visual_score).toFixed(4),
      mask_iou: +(cFinal.eval.metrics.mask_iou - a0.eval.metrics.mask_iou).toFixed(4),
      cmf_delta_e_reduction: +(a0.eval.metrics.cmf_delta_e_cie76 - cFinal.eval.metrics.cmf_delta_e_cie76).toFixed(3)
    },
    rounds: cRounds,
    image_rel: 't7-controlled/images/t7-c-final.png'
  }

  // 4. Offline Adversarial Fixtures (Separate Score — NEVER mixed into main T7 arms!)
  logErr('Running T7 offline adversarial fixtures (OOB visual trap + front-identical/depth-different UNKNOWN check)...')
  // Fixture 1: Visually better color & proportion EXCEPT overall height = 108 mm (> 95 mm hard MUST limit!) -> MUST BE REJECTED!
  const oobParams = structuredClone(bestBParams)
  oobParams.height_scale = 1.16 // pushes overall height > 107 mm > 95 mm limit
  const oobRun = await renderAndEvaluate(oobParams, refBuf, join(IMG_DIR, 'fixture-oob-rejected.png'), { hardMaxHeightMm: 95.0 })
  const oobDecision = decideRefinementAcceptance(a0.eval, oobRun.eval, { noiseFloor })

  // Fixture 2: Front-identical / Depth-different anti-example (front view Mask IoU = 1.000 despite 2.25x depth difference!)
  const frontShallow = {
    display_name: 'Depth Fixture Shallow',
    material_id: 'AL_6061_ANODIZED_DARK_GREY',
    parts_spec: [{ id: 'BODY', role: 'MAIN_HOUSING', shape: 'box', origin_mm: [-40, -20, 0], size_mm: [80, 40, 50], material_id: 'AL_6061_ANODIZED_DARK_GREY' }]
  }
  const frontDeep = {
    display_name: 'Depth Fixture Deep',
    material_id: 'AL_6061_ANODIZED_DARK_GREY',
    parts_spec: [{ id: 'BODY', role: 'MAIN_HOUSING', shape: 'box', origin_mm: [-40, -45, 0], size_mm: [80, 90, 50], material_id: 'AL_6061_ANODIZED_DARK_GREY' }]
  }
  const rShallow = await renderAndEvaluate(frontShallow, refBuf, join(IMG_DIR, 'fixture-front-shallow.png'), { hardMaxHeightMm: 95.0, viewPreset: 'front' })
  const rDeep = await renderAndEvaluate(frontDeep, rShallow.png, join(IMG_DIR, 'fixture-front-deep.png'), { hardMaxHeightMm: 95.0, viewPreset: 'front' })

  const adversarialFixtures = {
    fixture_1_visually_closer_but_oob: {
      measured_overall_height_mm: oobRun.overall_height_mm,
      hard_limit_mm: 95.0,
      hard_gate_passed: oobRun.eval.hard_gate_passed,
      accepted: oobDecision.accepted,
      reason: oobDecision.reason,
      passed_expectation: oobRun.eval.hard_gate_passed === false && oobDecision.accepted === false,
      image_rel: 't7-controlled/images/fixture-oob-rejected.png'
    },
    fixture_2_front_identical_depth_different: {
      shallow_depth_mm: 40,
      deep_depth_mm: 90,
      front_view_mask_iou: rDeep.eval.metrics.mask_iou,
      hidden_depth_status: rDeep.eval.hard_checks.find(c => c.constraint === 'hidden_depth_dimension')?.status ?? 'UNKNOWN',
      passed_expectation: rDeep.eval.metrics.mask_iou >= 0.98 &&
        (rDeep.eval.hard_checks.find(c => c.constraint === 'hidden_depth_dimension')?.status === 'UNKNOWN'),
      images_rel: ['t7-controlled/images/fixture-front-shallow.png', 't7-controlled/images/fixture-front-deep.png']
    }
  }

  const summary = {
    source_revision: gitOutput('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim(),
    schema: 'i2p-t7-controlled-experiment/1.0',
    timestamp: new Date().toISOString(),
    sample_disclosure: {
      neutral_filename: 'ref-input.jpg',
      reference_sha16: sha16(refBuf),
      reused_research_sample: true,
      note: 'T6-01.jpg was previously observed during T6 R&D; reported honestly as a reused sample, not unseen-product generalization.'
    },
    frozen_evaluator: {
      camera: 'iso (frozen across T7-A/B/C)',
      boundary_band_frac: 0.025,
      noise_floor: noiseFloor,
      hard_max_height_mm: HARD_MAX_HEIGHT_MM
    },
    arms: { 'T7-A': armA, 'T7-B': armB, 'T7-C': armC },
    adversarial_fixtures: adversarialFixtures
  }

  writeFileSync(join(OUT_DIR, 't7-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8')
  logErr(`T7 complete -> ${join(OUT_DIR, 't7-summary.json')} (total live spend: $${budgetState.spent_usd})`)
  console.log(JSON.stringify({
    ok: true,
    t7_summary_path: join(OUT_DIR, 't7-summary.json'),
    T7_A_composite: armA.metrics.composite_visual_score,
    T7_B_composite: armB.metrics.composite_visual_score,
    T7_C_composite: armC.metrics.composite_visual_score,
    T7_C_live_calls: armC.live_vision_calls,
    T7_C_cost_usd: budgetState.spent_usd,
    fixture_1_rejected_oob: adversarialFixtures.fixture_1_visually_closer_but_oob.passed_expectation,
    fixture_2_unknown_depth: adversarialFixtures.fixture_2_front_identical_depth_different.passed_expectation
  }, null, 2))
}

main().catch(err => {
  process.stderr.write(`[T7 FATAL] ${err.stack || err.message}\n`)
  process.exit(1)
})
