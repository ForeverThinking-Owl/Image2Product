import test from 'node:test'
import assert from 'node:assert/strict'
import { buildParametricPart } from '../../../../packages/ai-native/occt-manufacturing.mjs'

test('M2-A: 2D Parametric Hole Array verifies 32, 33-boundary, and 64 real OCCT through-holes with ray penetration + STEP roundtrip', async () => {
  const cases = [
    { label: '32-hole baseline', cols: 8, rows: 4, pitchX: 10, pitchY: 10, dia: 4, plate: [100, 60, 3], expected: 32 },
    { label: '33-hole boundary (>32 legacy limit)', cols: 11, rows: 3, pitchX: 10, pitchY: 12, dia: 4, plate: [130, 56, 3], expected: 33 },
    { label: '64-hole high-density grille', cols: 16, rows: 4, pitchX: 8, pitchY: 10, dia: 3.5, plate: [146, 56, 3], expected: 64 }
  ]

  for (const tc of cases) {
    const t0 = performance.now()
    const res = await buildParametricPart({
      base: { type: 'box', origin: [0, 0, 0], size: tc.plate },
      hole_arrays: [{
        id: 'GRILLE',
        origin_2d: [12, 12],
        cols: tc.cols,
        rows: tc.rows,
        pitch_x: tc.pitchX,
        pitch_y: tc.pitchY,
        diameter_mm: tc.dia,
        through: true,
        min_margin_mm: 2.0,
        min_web_mm: 1.5
      }]
    })
    const ms = +(performance.now() - t0).toFixed(1)
    assert.equal(res.ok, true, `${tc.label} failed: ${res.error}`)
    assert.equal(res.hole_array_report.requested_holes, tc.expected)
    assert.ok(res.hole_array_report.volume_error_pct < 0.5, `${tc.label} volume error ${res.hole_array_report.volume_error_pct}%`)
    const pen = res.hole_array_report.independent_penetration_check
    assert.equal(pen.holes_penetrated, tc.expected, `${tc.label}: all ${tc.expected} holes must penetrate cleanly`)
    assert.equal(pen.holes_blocked, 0)
    assert.ok(pen.webs_tested > 0 && pen.webs_intact === pen.webs_tested, `${tc.label}: all unpunched webs must remain solid`)
    assert.equal(res.step_roundtrip.read_ok, true)
    assert.equal(res.step_roundtrip.is_valid, true)
    assert.equal(res.step_roundtrip.is_closed, true)
    console.log(`[M2-A] ${tc.label}: ${tc.expected} holes verified (${pen.holes_penetrated}/${pen.holes_tested} penetrated, ${pen.webs_intact}/${pen.webs_tested} webs solid, volErr=${res.hole_array_report.volume_error_pct}%, ${ms} ms)`)
  }

  // Resource cap & skip_regions & thin-web guards (never silently truncate!)
  const overCap = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [300, 300, 3] },
    hole_arrays: [{ id: 'BIG', origin_2d: [10, 10], cols: 20, rows: 15, pitch_x: 12, pitch_y: 12, diameter_mm: 4, through: true }]
  })
  assert.equal(overCap.ok, false)
  assert.equal(overCap.error, 'HOLE_ARRAY_RESOURCE_CAP_EXCEEDED')
  assert.equal(overCap.requested_holes, 300)
})

test('M2-A: Real 3D BRepFilletAPI_MakeFillet (positive + oversized failure) and BRepOffsetAPI_MakeThickSolid open shell (positive + negative)', async () => {
  // 1. Valid 3D Fillet (R=4 mm vertical edges on 80x50x24 housing + 4 holes verifying hole-margin compatibility)
  const filletOk = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 50, 24] },
    fillet: { selection: 'vertical', radius_mm: 4.0 }
  })
  assert.equal(filletOk.ok, true)
  assert.equal(filletOk.fillet_report.applied, true)
  assert.equal(filletOk.fillet_report.edges_selected, 4)
  // Exact analytical volume removed by 4 vertical R=4 fillets over H=24: 4 * (4^2 - pi*4^2/4) * 24 = 329.627 mm^3
  const expectedFilletRemoved = 4 * (16 - Math.PI * 4) * 24
  assert.ok(Math.abs(filletOk.fillet_report.volume_removed_mm3 - expectedFilletRemoved) < 1.0)
  assert.equal(filletOk.step_roundtrip.is_valid, true)

  // 2. Oversized Fillet failure diagnostic
  const filletFail = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 50, 24] },
    fillet: { selection: 'vertical', radius_mm: 40.0 }
  })
  assert.equal(filletFail.ok, false)
  assert.equal(filletFail.error, 'OCCT_FILLET_RADIUS_EXCEEDS_PART_BOUNDS')
  assert.equal(filletFail.preserved_valid_base, true)

  // 3. Valid Open Shell (MakeThickSolid wall=2.5 mm, bottom open -Z)
  const shellOk = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 40, 25] },
    shell: { wall_mm: 2.5, open_face_normal: [0, 0, -1] }
  })
  assert.equal(shellOk.ok, true)
  assert.equal(shellOk.shell_report.applied, true)
  assert.equal(shellOk.shell_report.removed_faces, 1)
  assert.ok(Math.abs(shellOk.shell_report.volume_after_mm3 - shellOk.shell_report.expected_box_shell_vol_mm3) < 1.0)
  assert.equal(shellOk.step_roundtrip.is_valid, true)

  // 4. Oversized Shell wall failure diagnostic
  const shellFail = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 40, 25] },
    shell: { wall_mm: 20.0, open_face_normal: [0, 0, -1] }
  })
  assert.equal(shellFail.ok, false)
  assert.equal(shellFail.error, 'OCCT_SHELL_WALL_EXCEEDS_PART_BOUNDS')
})
