// Self-contained verification for all 5 CORE defects escalated in B0001 -> A0002:
// D-B0001-01 (bookcase pinned width <= 960 mm), D-B0001-02 (offline OCCT worker fileURLToPath),
// D-B0001-03 (rounded_box 3-hole plate STEP 4x R6 fillets + 3 hole cylinders + local edit/undo),
// D-B0001-04 (panel_furniture alias), D-B0001-05 (CLI --help), C0001 BLOCKER-1 (first-party MIT workspace assets).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRuntime } from '../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from '../packages/ai-native/runtime.mjs'
import { inspectStepForManufacturing } from '../packages/ai-native/occt-manufacturing.mjs'

const home = mkdtempSync(join(tmpdir(), 'i2p-a0002-check-'))
const env = { ...process.env, I2P_HOME: home, I2P_RUNS_ROOT: join(home, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }

try {
  // 1. D-B0001-05: CLI --help / -h / help exit 0
  for (const flag of ['--help', '-h', 'help']) {
    const out = execFileSync(process.execPath, ['packages/ai-native/cli.mjs', flag], { encoding: 'utf8' })
    assert.match(out, /Image2Product AI-Native CLI/)
    assert.match(out, /Commands:/)
  }

  // 2. C0001 BLOCKER-1: First-party MIT workspace assets integrity & provenance
  const assetDir = resolve('packages/ai-native/workspace-assets')
  const manifest = JSON.parse(readFileSync(join(assetDir, 'ibl-manifest.json'), 'utf8'))
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.provenance, 'first-party-procedural')
  assert.equal(manifest.third_party_assets, false)
  assert.equal(statSync(join(assetDir, manifest.brdf_file)).size, manifest.brdf_size * manifest.brdf_size * 12)
  for (const e of manifest.envs) {
    assert.equal(statSync(join(assetDir, e.irr_file)).size, e.irr_w * e.irr_h * 12)
    assert.equal(statSync(join(assetDir, e.pref_file)).size, e.pref_w * e.pref_h * 12)
  }
  for (const jpg of ['wood-albedo.jpg', 'wood-normal.jpg', 'wood-rough.jpg']) {
    const buf = readFileSync(join(assetDir, jpg))
    assert.equal(buf[0], 0xff)
    assert.equal(buf[1], 0xd8)
    assert.equal(buf[2], 0xff)
  }

  // 3. D-B0001-02: OCCT manufacturing worker uses fileURLToPath(offlineEngine) and probes cleanly
  const workerSrc = readFileSync(resolve('packages/ai-native/occt-manufacturing-worker.mjs'), 'utf8')
  assert.match(workerSrc, /fileURLToPath\(offlineEngine\)/)

  const core = await createRuntime({ probe: true, env })
  const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })

  const caps = await rt.callTool('inspect_product_capabilities', { probe_occt_manufacturing: true })
  assert.equal(caps.ok, true)
  assert.equal(caps.occt_manufacturing_api?.all_8_verified, true)

  // 4. D-B0001-04: start_product({ product_type: 'panel_furniture' }) succeeds & normalizes
  const startedBook = await rt.callTool('start_product', {
    brief: 'Stepped bookcase max width 960 mm',
    product_type: 'panel_furniture',
    request_id: 'a2-start-book'
  })
  assert.equal(startedBook.ok, true)
  assert.equal(startedBook.product_type, 'stepped_6_bay_bookcase')
  const bookPid = startedBook.project_id

  // 5. D-B0001-01: Bookshelf pinned width <= 960 mm overflow MUST be intercepted in update_parameter & evolve_product
  const cBook = await rt.callTool('create_candidate', {
    project_id: bookPid,
    request_id: 'a2-book-c1',
    label: '960mm Baseline',
    construction_family: 'panel_furniture',
    parameters: { bay_width_mm: 296, bay_height_mm: 335, depth_mm: 300, thickness_mm: 18 }
  })
  assert.equal(cBook.ok, true)
  const bookCid = cBook.candidate.candidate_id

  await rt.callTool('construct_geometry', { project_id: bookPid, candidate_id: bookCid, request_id: 'a2-book-g1' })
  const prop1 = await rt.callTool('propose_revision', { project_id: bookPid, candidate_id: bookCid, request_id: 'a2-book-p1' })
  const comm1 = await rt.callTool('commit_revision', {
    project_id: bookPid,
    candidate_id: bookCid,
    request_id: 'a2-book-cm1',
    preview_sha256: prop1.preview_sha256,
    authorization: { approved: true, actor: 'user', decision_ref: prop1.decision_id }
  })
  assert.equal(comm1.revision, 1)

  const pinW = await rt.callTool('update_parameter', {
    project_id: bookPid,
    candidate_id: bookCid,
    request_id: 'a2-book-pin',
    local_op: { op: 'pin_parameter', key: 'overall_width_mm', value: 960, max: 960 }
  })
  assert.equal(pinW.ok, true)

  const blockedUpdate = await rt.callTool('update_parameter', {
    project_id: bookPid,
    candidate_id: bookCid,
    request_id: 'a2-book-upd21',
    changes: { thickness_mm: 21, material_id: 'METSA_BIRCH_21' },
    user_confirmed: false
  })
  assert.equal(blockedUpdate.ok, false)
  assert.equal(blockedUpdate.blocked, true)
  assert.equal(blockedUpdate.error, 'PINNED_PARAMETER_VIOLATION')
  assert.equal(blockedUpdate.measured_overall_width_mm, 972)
  assert.equal(blockedUpdate.pinned_limit_mm, 960)
  assert.equal(blockedUpdate.overflow_mm, 12)
  assert.ok(blockedUpdate.feasible_alternatives.some(a => a.changes?.bay_width_mm === 292 && a.resulting_overall_width_mm === 960))
  assert.equal(blockedUpdate.preserved_parameters.thickness_mm, 18)
  assert.equal(blockedUpdate.preserved_parameters.bay_width_mm, 296)

  const blockedEvolve = await rt.callTool('evolve_product', {
    project_id: bookPid,
    natural_language_edit: '把立板厚度改为21mm，总宽上限960mm，如超限请拦截不要擅自缩窄格宽',
    approve_commit: false
  })
  assert.equal(blockedEvolve.ok, false)
  assert.equal(blockedEvolve.blocked, true)
  assert.equal(blockedEvolve.stop_reason, 'CONFLICT_BLOCKED')
  assert.equal(blockedEvolve.error, 'PINNED_PARAMETER_VIOLATION')
  assert.equal(blockedEvolve.head_preserved_at_revision, 1)
  assert.ok(blockedEvolve.feasible_alternatives.some(a => a.changes?.bay_width_mm === 292))

  // 6. D-B0001-03: Native rounded_box 3-hole plate exported STEP has 4x R6 fillets + 3 hole cylinders
  const startedPlate = await rt.callTool('start_product', {
    brief: '3-hole rounded mounting plate 120x40x4 mm R6',
    product_type: 'custom_product',
    request_id: 'a2-start-plate'
  })
  const platePid = startedPlate.project_id
  const cPlate = await rt.callTool('create_candidate', {
    project_id: platePid,
    request_id: 'a2-plate-c1',
    label: '3-Hole Rounded Plate',
    construction_family: 'custom_product',
    parameters: {
      display_name: '3-Hole Rounded Mounting Plate',
      industry: 'industrial_instruments',
      parts_spec: [{
        id: 'MOUNTING_PLATE',
        role: 'primary_body',
        shape: 'rounded_box',
        corner_radius_ratio: 0.15,
        origin_mm: [0, 0, 0],
        size_mm: [120, 40, 4],
        material_id: 'AL_6061_ANODIZED_DARK_GREY',
        holes: [
          { id: 'H1', x: 24, y: 20, diameter: 8, face: 'A', through: true },
          { id: 'H2', x: 60, y: 20, diameter: 6, face: 'A', through: true },
          { id: 'H3', x: 96, y: 20, diameter: 10, face: 'A', through: true }
        ]
      }]
    }
  })
  const plateCid = cPlate.candidate.candidate_id
  await rt.callTool('construct_geometry', { project_id: platePid, candidate_id: plateCid, request_id: 'a2-plate-g1' })
  const pProp = await rt.callTool('propose_revision', { project_id: platePid, candidate_id: plateCid, request_id: 'a2-plate-p1' })
  const pComm = await rt.callTool('commit_revision', {
    project_id: platePid,
    candidate_id: plateCid,
    request_id: 'a2-plate-cm1',
    preview_sha256: pProp.preview_sha256,
    authorization: { approved: true, actor: 'user', decision_ref: pProp.decision_id }
  })
  assert.equal(pComm.revision, 1)

  const pkg = await rt.callTool('export_pdf_package', { project_id: platePid })
  assert.equal(pkg.ok, true)
  const stepText = readFileSync(pkg.step_path, 'latin1')
  const cylMatches = [...stepText.matchAll(/CYLINDRICAL_SURFACE\s*\([^,]*,[^,]*,\s*([0-9.eE+-]+)\s*\)/g)]
  const radii = cylMatches.map(m => +Number(m[1]).toFixed(3)).sort((a, b) => a - b)
  const filletR6 = radii.filter(r => Math.abs(r - 6) < 0.01)
  const holeRadii = radii.filter(r => Math.abs(r - 6) >= 0.01)
  assert.equal(filletR6.length, 4, `Expected 4 R6 corner fillets, got radii=${JSON.stringify(radii)}`)
  assert.deepEqual(holeRadii, [3, 4, 5], `Expected hole radii [3,4,5], got ${JSON.stringify(holeRadii)}`)

  const stepInspect = await inspectStepForManufacturing(readFileSync(pkg.step_path))
  assert.equal(stepInspect.solids[0].is_valid, true)

  // Verify local move -5mm + color change + selective undo on the rounded_box plate
  const moveRes = await rt.callTool('update_parameter', {
    project_id: platePid,
    candidate_id: plateCid,
    request_id: 'a2-plate-move',
    local_op: {
      op: 'move_feature',
      target: { part_id: 'MOUNTING_PLATE', feature_id: 'H2' },
      frame: 'face_local',
      delta_mm: [-5, 0]
    }
  })
  assert.equal(moveRes.ok, true)
  const colorRes = await rt.callTool('update_parameter', {
    project_id: platePid,
    candidate_id: plateCid,
    request_id: 'a2-plate-color',
    local_op: {
      op: 'set_appearance',
      target: { part_id: 'MOUNTING_PLATE' },
      material_id: 'AL_6061_ANODIZED_TITANIUM_GREY'
    }
  })
  assert.equal(colorRes.ok, true)
  const undoRes = await rt.callTool('update_parameter', {
    project_id: platePid,
    candidate_id: plateCid,
    request_id: 'a2-plate-undo',
    local_op: { op: 'selective_undo', target_op_type: 'move_feature' }
  })
  assert.equal(undoRes.ok, true)

  console.log(JSON.stringify({
    ok: true,
    suite: 'check-a0002-core-fixes',
    verified: {
      cli_help: true,
      mit_workspace_assets: true,
      offline_occt_worker_url_fix: true,
      panel_furniture_alias: true,
      bookcase_960mm_overflow_blocked: {
        update_parameter: blockedUpdate.error,
        evolve_product: blockedEvolve.stop_reason
      },
      rounded_box_step_cylinders: {
        total: radii.length,
        fillet_r6_count: filletR6.length,
        hole_radii_mm: holeRadii,
        step_valid: stepInspect.solids[0].is_valid
      },
      plate_move_color_selective_undo: true
    }
  }, null, 2))
} finally {
  rmSync(home, { recursive: true, force: true })
}
