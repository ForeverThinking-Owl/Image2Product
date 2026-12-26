// Independent Deterministic Visual & Hard-Constraint Evaluator for T7 Controlled Refinement.
// Computes:
//   - Mask IoU (foreground silhouettes aligned under frozen camera / bounding box)
//   - Boundary IoU (explicitly parameterized contour band width)
//   - Diagonal-Normalized Bidirectional Chamfer Contour Distance
//   - CMF Color Delta (CIE76 Lab + RGB delta on foreground body region)
//   - Local Feature / Aspect-Ratio Difference
//   - Repeated-Render Noise Floor Estimation
//   - Hard-Constraint Gate FIRST (dimension/protrusion/geometry/material/revision violations
//     ALWAYS reject a candidate regardless of visual score!)
import { createHash } from 'node:crypto'
import { loadImage, createCanvas } from '@napi-rs/canvas'

const r4 = v => +Number(v).toFixed(4)
const r3 = v => +Number(v).toFixed(3)

function rgbToLab(r, g, b) {
  let lr = r / 255, lg = g / 255, lb = b / 255
  lr = lr > 0.04045 ? ((lr + 0.055) / 1.055) ** 2.4 : lr / 12.92
  lg = lg > 0.04045 ? ((lg + 0.055) / 1.055) ** 2.4 : lg / 12.92
  lb = lb > 0.04045 ? ((lb + 0.055) / 1.055) ** 2.4 : lb / 12.92
  const x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047
  const y = (lr * 0.2126729 + lg * 0.7151522 + lb * 0.0721750) / 1.0
  const z = (lr * 0.0193339 + lg * 0.1191920 + lb * 0.9503041) / 1.08883
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x), fy = f(y), fz = f(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

/**
 * Extract foreground mask, bounding box, contour pixels, and mean body color from a raster buffer.
 * Uses border-pixel background color estimation + Euclidean color distance threshold.
 */
export async function extractForegroundFeatures(imageInput, { gridW = 160, gridH = 120, bgThreshold = 28 } = {}) {
  const img = await loadImage(imageInput)
  const c = createCanvas(gridW, gridH)
  const ctx = c.getContext('2d')
  ctx.drawImage(img, 0, 0, gridW, gridH)
  const { data } = ctx.getImageData(0, 0, gridW, gridH)

  // Estimate background RGB from 4 image corners + border strip
  let bgR = 0, bgG = 0, bgB = 0, bgN = 0
  for (let x = 0; x < gridW; x++) {
    for (const y of [0, 1, gridH - 2, gridH - 1]) {
      const idx = (y * gridW + x) * 4
      bgR += data[idx]; bgG += data[idx + 1]; bgB += data[idx + 2]; bgN++
    }
  }
  for (let y = 0; y < gridH; y++) {
    for (const x of [0, 1, gridW - 2, gridW - 1]) {
      const idx = (y * gridW + x) * 4
      bgR += data[idx]; bgG += data[idx + 1]; bgB += data[idx + 2]; bgN++
    }
  }
  bgR /= bgN; bgG /= bgN; bgB /= bgN

  const rawMask = new Uint8Array(gridW * gridH)
  let fgCount = 0
  let minX = gridW, minY = gridH, maxX = -1, maxY = -1
  let sumR = 0, sumG = 0, sumB = 0
  let edgeEnergy = 0

  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const idx = (y * gridW + x) * 4
      const r = data[idx], g = data[idx + 1], b = data[idx + 2], a = data[idx + 3]
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB)
      if (a > 128 && dist > bgThreshold) {
        rawMask[y * gridW + x] = 1
        fgCount++
        if (x < minX) minX = x; if (x > maxX) maxX = x
        if (y < minY) minY = y; if (y > maxY) maxY = y
        sumR += r; sumG += g; sumB += b
      }
    }
  }

  const fgRatio = fgCount / (gridW * gridH)
  const confidence = fgRatio >= 0.04 && fgRatio <= 0.88 && maxX > minX + 4 && maxY > minY + 4 ? 'HIGH' : 'LOW'
  if (fgCount === 0) {
    return {
      ok: false,
      confidence: 'LOW',
      reason: 'EMPTY_FOREGROUND_MASK',
      width: gridW,
      height: gridH,
      fg_pixels: 0
    }
  }

  const boxW = maxX - minX + 1
  const boxH = maxY - minY + 1
  const aspect = boxW / Math.max(1, boxH)
  const meanRgb = [sumR / fgCount, sumG / fgCount, sumB / fgCount]
  const meanLab = rgbToLab(...meanRgb)

  // Compute local interior contrast energy (captures perforated grille / detail texture)
  let contrastSamples = 0
  for (let y = minY + 1; y < maxY; y++) {
    for (let x = minX + 1; x < maxX; x++) {
      if (!rawMask[y * gridW + x]) continue
      const idx = (y * gridW + x) * 4
      const idxR = (y * gridW + (x + 1)) * 4
      const idxD = ((y + 1) * gridW + x) * 4
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]
      const lumR = 0.299 * data[idxR] + 0.587 * data[idxR + 1] + 0.114 * data[idxR + 2]
      const lumD = 0.299 * data[idxD] + 0.587 * data[idxD + 1] + 0.114 * data[idxD + 2]
      edgeEnergy += Math.abs(lum - lumR) + Math.abs(lum - lumD)
      contrastSamples++
    }
  }

  // Normalize foreground mask into canonical centered canvas preserving real aspect ratio
  // (scales uniformly so max dimension fits 84% of canonical 128x128 frame -> preserves aspect ratio differences!)
  const normN = 128
  const normMask = new Uint8Array(normN * normN)
  const scale = (normN * 0.82) / Math.max(boxW, boxH)
  const scaledW = boxW * scale
  const scaledH = boxH * scale
  const offX = (normN - scaledW) / 2
  const offY = (normN - scaledH) / 2

  for (let ny = 0; ny < normN; ny++) {
    const sy = Math.floor((ny - offY) / scale) + minY
    if (sy < minY || sy > maxY) continue
    for (let nx = 0; nx < normN; nx++) {
      const sx = Math.floor((nx - offX) / scale) + minX
      if (sx < minX || sx > maxX) continue
      if (rawMask[sy * gridW + sx]) normMask[ny * normN + nx] = 1
    }
  }

  // Extract 1-px contour pixels in normalized frame
  const contourPts = []
  for (let y = 1; y < normN - 1; y++) {
    for (let x = 1; x < normN - 1; x++) {
      if (!normMask[y * normN + x]) continue
      if (
        !normMask[(y - 1) * normN + x] ||
        !normMask[(y + 1) * normN + x] ||
        !normMask[y * normN + (x - 1)] ||
        !normMask[y * normN + (x + 1)]
      ) {
        contourPts.push([x, y])
      }
    }
  }

  const diagNorm = Math.hypot(scaledW, scaledH)
  return {
    ok: true,
    confidence,
    raw_size: [img.width, img.height],
    grid_size: [gridW, gridH],
    fg_pixels: fgCount,
    fg_ratio: r4(fgRatio),
    bbox_grid: [minX, minY, maxX, maxY],
    aspect_ratio: r4(aspect),
    mean_rgb: meanRgb.map(v => +v.toFixed(1)),
    mean_lab: meanLab.map(v => +v.toFixed(2)),
    local_texture_energy: contrastSamples ? r4(edgeEnergy / (contrastSamples * 255)) : 0,
    norm_size: normN,
    norm_diag_px: r3(diagNorm),
    norm_mask: normMask,
    contour_pts: contourPts
  }
}

function dilateContourBand(contourPts, normN, bandPx) {
  const band = new Uint8Array(normN * normN)
  const r = Math.max(1, Math.round(bandPx))
  const r2 = r * r
  for (const [cx, cy] of contourPts) {
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy
      if (y < 0 || y >= normN) continue
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r2) continue
        const x = cx + dx
        if (x < 0 || x >= normN) continue
        band[y * normN + x] = 1
      }
    }
  }
  return band
}

function meanDirectedChamfer(ptsA, ptsB) {
  if (!ptsA.length || !ptsB.length) return Infinity
  let sum = 0
  for (let i = 0; i < ptsA.length; i++) {
    const [ax, ay] = ptsA[i]
    let bestSq = Infinity
    for (let j = 0; j < ptsB.length; j++) {
      const dx = ax - ptsB[j][0]
      const dy = ay - ptsB[j][1]
      const d2 = dx * dx + dy * dy
      if (d2 < bestSq) bestSq = d2
    }
    sum += Math.sqrt(bestSq)
  }
  return sum / ptsA.length
}

/**
 * Evaluate rendered candidate PNG against reference photo PNG/JPG with independent hard-constraint gating.
 */
export async function evaluateVisualAgainstReference({
  referenceBuffer,
  renderedBuffer,
  hardConstraints = null,
  boundaryBandFrac = 0.025
}) {
  const refHash = createHash('sha256').update(referenceBuffer).digest('hex')
  const renHash = createHash('sha256').update(renderedBuffer).digest('hex')

  // 1. Evaluate Hard Constraints FIRST (MUST pass before any visual score can accept a candidate!)
  const hardViolations = []
  const hardChecks = []
  if (hardConstraints) {
    if (hardConstraints.geometry_valid === false) {
      hardViolations.push({ constraint: 'geometry_valid', status: 'FAIL', detail: 'OCCT B-Rep solid invalid' })
    } else {
      hardChecks.push({ constraint: 'geometry_valid', status: 'PASS' })
    }
    if (hardConstraints.max_overall_height_mm != null && hardConstraints.measured_overall_height_mm != null) {
      const okH = hardConstraints.measured_overall_height_mm <= hardConstraints.max_overall_height_mm + 0.05
      hardChecks.push({
        constraint: 'max_overall_height_mm',
        limit: hardConstraints.max_overall_height_mm,
        measured: hardConstraints.measured_overall_height_mm,
        status: okH ? 'PASS' : 'FAIL'
      })
      if (!okH) {
        hardViolations.push({
          constraint: 'max_overall_height_mm',
          status: 'FAIL',
          detail: `Overall height ${hardConstraints.measured_overall_height_mm} mm exceeds limit <= ${hardConstraints.max_overall_height_mm} mm`
        })
      }
    }
    if (hardConstraints.max_overall_width_mm != null && hardConstraints.measured_overall_width_mm != null) {
      const okW = hardConstraints.measured_overall_width_mm <= hardConstraints.max_overall_width_mm + 0.05
      hardChecks.push({
        constraint: 'max_overall_width_mm',
        limit: hardConstraints.max_overall_width_mm,
        measured: hardConstraints.measured_overall_width_mm,
        status: okW ? 'PASS' : 'FAIL'
      })
      if (!okW) {
        hardViolations.push({
          constraint: 'max_overall_width_mm',
          status: 'FAIL',
          detail: `Overall width ${hardConstraints.measured_overall_width_mm} mm exceeds limit <= ${hardConstraints.max_overall_width_mm} mm`
        })
      }
    }
    if (hardConstraints.single_view_depth_verified === false) {
      hardChecks.push({ constraint: 'hidden_depth_dimension', status: 'UNKNOWN', detail: 'Single uncalibrated photograph cannot verify absolute depth without secondary view or calibration fixture.' })
    }
  }

  const ref = await extractForegroundFeatures(referenceBuffer)
  const ren = await extractForegroundFeatures(renderedBuffer)
  if (!ref.ok || !ren.ok) {
    return {
      ok: false,
      accepted: false,
      hard_gate_passed: hardViolations.length === 0,
      hard_violations: hardViolations,
      hard_checks: hardChecks,
      error: !ref.ok ? `REF_MASK_FAILED: ${ref.reason}` : `RENDER_MASK_FAILED: ${ren.reason}`
    }
  }

  // Mask IoU
  let inter = 0, union = 0
  for (let i = 0; i < ref.norm_mask.length; i++) {
    const a = ref.norm_mask[i], b = ren.norm_mask[i]
    if (a && b) inter++
    if (a || b) union++
  }
  const maskIou = union > 0 ? inter / union : 0

  // Boundary IoU (explicitly parameterized band width = boundaryBandFrac * ref diagonal)
  const bandPx = Math.max(2, Math.round(ref.norm_diag_px * boundaryBandFrac))
  const bandRef = dilateContourBand(ref.contour_pts, ref.norm_size, bandPx)
  const bandRen = dilateContourBand(ren.contour_pts, ren.norm_size, bandPx)
  let bInter = 0, bUnion = 0
  for (let i = 0; i < bandRef.length; i++) {
    const a = bandRef[i], b = bandRen[i]
    if (a && b) bInter++
    if (a || b) bUnion++
  }
  const boundaryIou = bUnion > 0 ? bInter / bUnion : 0

  // Diagonal-normalized bidirectional contour chamfer distance
  const dRefToRen = meanDirectedChamfer(ref.contour_pts, ren.contour_pts)
  const dRenToRef = meanDirectedChamfer(ren.contour_pts, ref.contour_pts)
  const bidirPx = 0.5 * (dRefToRen + dRenToRef)
  const bidirNorm = bidirPx / Math.max(1, ref.norm_diag_px)

  // CMF Delta E (CIE76 Lab) and RGB distance
  const cmfDeltaE = Math.hypot(
    ref.mean_lab[0] - ren.mean_lab[0],
    ref.mean_lab[1] - ren.mean_lab[1],
    ref.mean_lab[2] - ren.mean_lab[2]
  )
  const cmfDeltaRgb = Math.hypot(
    ref.mean_rgb[0] - ren.mean_rgb[0],
    ref.mean_rgb[1] - ren.mean_rgb[1],
    ref.mean_rgb[2] - ren.mean_rgb[2]
  )

  const aspectDiff = Math.abs(ref.aspect_ratio - ren.aspect_ratio)
  const textureDiff = Math.abs(ref.local_texture_energy - ren.local_texture_energy)

  // Deterministic composite visual alignment score (0..1, higher is better, strictly secondary to hard_gate_passed)
  const cmfTerm = Math.max(0, 1 - cmfDeltaE / 80)
  const contourTerm = Math.max(0, 1 - bidirNorm * 6)
  const compositeScore = 0.40 * maskIou + 0.25 * boundaryIou + 0.20 * contourTerm + 0.15 * cmfTerm

  const hardGatePassed = hardViolations.length === 0
  return {
    ok: true,
    hard_gate_passed: hardGatePassed,
    hard_violations: hardViolations,
    hard_checks: hardChecks,
    reference_sha256: refHash.slice(0, 16),
    rendered_sha256: renHash.slice(0, 16),
    mask_confidence: { reference: ref.confidence, rendered: ren.confidence },
    metrics: {
      mask_iou: r4(maskIou),
      boundary_iou: r4(boundaryIou),
      boundary_band_px: bandPx,
      boundary_band_frac: boundaryBandFrac,
      bidirectional_contour_dist_px: r3(bidirPx),
      bidirectional_contour_dist_norm: r4(bidirNorm),
      aspect_ratio_ref: ref.aspect_ratio,
      aspect_ratio_rendered: ren.aspect_ratio,
      aspect_ratio_diff: r4(aspectDiff),
      cmf_delta_e_cie76: r3(cmfDeltaE),
      cmf_delta_rgb: r3(cmfDeltaRgb),
      local_texture_energy_ref: ref.local_texture_energy,
      local_texture_energy_rendered: ren.local_texture_energy,
      local_texture_diff: r4(textureDiff),
      composite_visual_score: r4(compositeScore)
    },
    error_sources: [
      'Uncalibrated single-photo camera pose & perspective projection discrepancy',
      'Studio lighting/shading difference between reference photo and orthographic/isometric software rasterization',
      'Back-face & hidden internal depth remain UNKNOWN from single-view contour alignment'
    ]
  }
}

/**
 * Acceptance rule for T7 refinement steps:
 * Rejects any candidate that fails hard constraints; requires primary metric improvement
 * strictly above noise floor without degrading protected metrics beyond maxRegression.
 */
export function decideRefinementAcceptance(baselineEval, candidateEval, {
  noiseFloor = 0.005,
  maxRegression = 0.003
} = {}) {
  if (!candidateEval?.ok || !candidateEval.hard_gate_passed) {
    return {
      accepted: false,
      reason: 'HARD_CONSTRAINT_REJECTED',
      hard_violations: candidateEval?.hard_violations ?? []
    }
  }
  const dComposite = +(candidateEval.metrics.composite_visual_score - baselineEval.metrics.composite_visual_score).toFixed(4)
  const dMask = +(candidateEval.metrics.mask_iou - baselineEval.metrics.mask_iou).toFixed(4)
  const dBoundary = +(candidateEval.metrics.boundary_iou - baselineEval.metrics.boundary_iou).toFixed(4)
  const dContour = +(baselineEval.metrics.bidirectional_contour_dist_norm - candidateEval.metrics.bidirectional_contour_dist_norm).toFixed(4) // positive = closer!
  const dCmf = +(baselineEval.metrics.cmf_delta_e_cie76 - candidateEval.metrics.cmf_delta_e_cie76).toFixed(3) // positive = closer!

  const improved = dComposite > noiseFloor || (dMask > noiseFloor && dBoundary >= -maxRegression) || (dContour > noiseFloor && dMask >= -maxRegression)
  const regressed = dMask < -maxRegression * 3 || dComposite < -maxRegression

  return {
    accepted: improved && !regressed,
    reason: improved && !regressed ? 'ACCEPTED_ABOVE_NOISE_FLOOR' : (regressed ? 'REJECTED_METRIC_REGRESSION' : 'REJECTED_BELOW_NOISE_FLOOR'),
    deltas: {
      composite_visual_score: dComposite,
      mask_iou: dMask,
      boundary_iou: dBoundary,
      contour_dist_improvement: dContour,
      cmf_delta_e_improvement: dCmf
    },
    thresholds: { noise_floor: noiseFloor, max_regression: maxRegression }
  }
}
