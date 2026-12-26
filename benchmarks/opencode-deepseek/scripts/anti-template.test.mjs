import { fileURLToPath as fixturePath } from 'node:url'
const fixtureServer = fixturePath(new URL('./lib/fixture-server.mjs', import.meta.url))
// Anti-template E2E verification for general feature-driven `custom_product` construction:
// Proves distinct product forms compile to real zero-interference OCCT B-Rep solids,
// support 3 consecutive modifications (overall max height incl. protrusions, dark-grey anodized CMF,
// local structural part patch), and export a dynamic CJK-capable audited PDF+STEP+GLB package.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExternalMcpClient } from './lib/mcp-client.mjs'
import { evaluateRequirementFidelity } from './lib/requirements.mjs'

test('Anti-template custom_product: builds distinct non-cylindrical speaker, runs 3 edits, verifies overall<=190mm, exports 5-page dynamic PDF', async () => {
  const tmpHome = mkdtempSync(join(tmpdir(), 'i2p-antitemplate-'))
  const client = new ExternalMcpClient({ serverScript: fixtureServer, role: 'anti-template-test', i2pHome: tmpHome, timeoutMs: 120000 })
  try {
    await client.connect()

    const started = await client.callTool('start_product', {
      brief: '从参考图片创建圆角矩形便携无线音箱原型（带顶部提手与侧按键）',
      source_type: 'simulation',
      request_id: 'at-start-1'
    })
    assert.equal(started.ok, true)
    const pid = started.result.project_id

    // Candidate A: Rounded rectangular portable speaker with top handle & tactile button bar (NOT a cylinder!)
    const candA = await client.callTool('create_candidate', {
      project_id: pid,
      request_id: 'at-cand-a',
      candidate_id: 'cand-a-rect',
      label: 'Candidate A: Rounded-Box Portable Speaker with Top Handle',
      summary: 'Faithful rounded rectangular body with front acoustic fabric grille, rear port trim, and top carry handle.',
      construction_family: 'custom_product',
      activate: true,
      parameters: {
        product_category: 'wireless_speaker',
        industry: 'consumer_electronics',
        display_name: 'Portable Rounded-Box Wireless Speaker',
        form_style: 'rounded_box',
        material_id: 'ABS_MATTE_CHARCOAL',
        feature_mapping: [
          { visual_feature: 'Rounded rectangular silhouette', product_feature: 'Main acoustic enclosure', construction_op: 'bezier_rounded_box', part_ids: ['MAIN_HOUSING'], source_status: 'VISUALLY_OBSERVED' },
          { visual_feature: 'Front woven speaker grille', product_feature: 'Acoustic mesh face', construction_op: 'front_bezier_panel', part_ids: ['FRONT_GRILLE'], source_status: 'VISUALLY_OBSERVED' },
          { visual_feature: 'Top carry handle bridge', product_feature: 'Ergonomic grab handle', construction_op: 'top_post_and_bar', part_ids: ['HANDLE_L', 'HANDLE_R', 'HANDLE_BAR'], source_status: 'VISUALLY_OBSERVED' },
          { visual_feature: 'Rear charging recess', product_feature: 'USB-C & AUX interface plate', construction_op: 'rear_box_with_hole', part_ids: ['REAR_PORT_PLATE'], source_status: 'AI_PROPOSED' }
        ],
        parts_spec: [
          { id: 'BASE_FOOT_L', role: 'ANTI_SLIP_FOOT', shape: 'rounded_box', origin_mm: [-72, -32, 0], size_mm: [28, 64, 5], corner_radius_ratio: 0.3, material_id: 'SILICONE_SHORE60', process: 'INJECTION_MOLD' },
          { id: 'BASE_FOOT_R', role: 'ANTI_SLIP_FOOT', shape: 'rounded_box', origin_mm: [44, -32, 0], size_mm: [28, 64, 5], corner_radius_ratio: 0.3, material_id: 'SILICONE_SHORE60', process: 'INJECTION_MOLD' },
          { id: 'MAIN_HOUSING', role: 'MAIN_HOUSING', is_housing: true, shape: 'rounded_box', origin_mm: [-90, -38, 5], size_mm: [180, 76, 175], corner_radius_ratio: 0.22, material_id: 'ABS_MATTE_CHARCOAL', process: 'INJECTION_MOLD' },
          { id: 'FRONT_GRILLE', role: 'ACOUSTIC_GRILLE', shape: 'rounded_box', origin_mm: [-80, -41, 16], size_mm: [160, 3, 152], corner_radius_ratio: 0.2, material_id: 'FABRIC_CHARCOAL_WEAVE', process: 'WRAP_TEXTILE' },
          { id: 'REAR_PORT_PLATE', role: 'INTERFACE_PLATE', shape: 'box', origin_mm: [-24, 38, 22], size_mm: [48, 3, 24], material_id: 'AL_6061_ANODIZED', process: 'CNC_MILL' },
          { id: 'BTN_POWER', role: 'TACTILE_BUTTON', is_protrusion: true, shape: 'cylinder', origin_mm: [-40, -6, 180], size_mm: [12, 12, 4], material_id: 'BRUSHED_BRASS_ACCENT', process: 'CNC_TURN' },
          { id: 'BTN_PLAY', role: 'TACTILE_BUTTON', is_protrusion: true, shape: 'cylinder', origin_mm: [-6, -6, 180], size_mm: [12, 12, 4], material_id: 'BRUSHED_BRASS_ACCENT', process: 'CNC_TURN' },
          { id: 'HANDLE_L', role: 'CARRY_HANDLE_POST', is_protrusion: true, shape: 'box', origin_mm: [-68, -8, 180], size_mm: [12, 16, 18], material_id: 'AL_6061_ANODIZED', process: 'CNC_MILL' },
          { id: 'HANDLE_R', role: 'CARRY_HANDLE_POST', is_protrusion: true, shape: 'box', origin_mm: [56, -8, 180], size_mm: [12, 16, 18], material_id: 'AL_6061_ANODIZED', process: 'CNC_MILL' },
          { id: 'HANDLE_BAR', role: 'CARRY_HANDLE', is_protrusion: true, shape: 'rounded_box', origin_mm: [-68, -8, 198], size_mm: [136, 16, 10], corner_radius_ratio: 0.35, material_id: 'AL_6061_ANODIZED', process: 'CNC_MILL' }
        ],
        interfaces: [
          { id: 'IF_FEET_HOUSING', parts: ['BASE_FOOT_L', 'BASE_FOOT_R', 'MAIN_HOUSING'], method: 'PSA_AND_LOCATING_BOSS', axis: 'Z' },
          { id: 'IF_GRILLE_HOUSING', parts: ['FRONT_GRILLE', 'MAIN_HOUSING'], method: 'PERIMETER_SNAP_FIT', axis: 'Y' },
          { id: 'IF_HANDLE_HOUSING', parts: ['HANDLE_L', 'HANDLE_R', 'HANDLE_BAR', 'MAIN_HOUSING'], method: 'M4_INTERNAL_BOLTS', axis: 'Z' }
        ]
      }
    })
    assert.equal(candA.ok, true)
    assert.equal(candA.result.candidate.compiled_summary.envelope_mm[2], 208)
    assert.equal(candA.result.candidate.compiled_summary.body_envelope_mm[2], 180)

    const builtA = await client.callTool('construct_geometry', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-build-a'
    })
    assert.equal(builtA.ok, true)
    assert.equal(builtA.result.geometry.status, 'PASS')
    assert.equal(builtA.result.geometry.step_solids, 10)

    // Edit 1: Limit overall total height <= 190 mm INCLUDING top carry handle & buttons!
    const edit1 = await client.callTool('update_parameter', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-edit-1',
      changes: { max_overall_height_mm: 190 },
      user_confirmed: true,
      actor: 'benchmark_human_approver'
    })
    assert.equal(edit1.ok, true)
    assert.ok(edit1.result.compiled_summary.envelope_mm[2] <= 190.001, `Expected overall height <= 190 mm, got ${edit1.result.compiled_summary.envelope_mm[2]}`)

    // Edit 2: Change main housing shell to Dark Grey Anodized Aluminum
    const edit2 = await client.callTool('assign_material', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-edit-2',
      material_id: 'AL_6061_ANODIZED_DARK_GREY',
      finish: 'DARK_GREY_BEAD_BLAST_ANODIZED',
      cmf_color_hex: '#4b5057'
    })
    assert.equal(edit2.ok, true)

    // Edit 3: Local structural edit — add a volume control knob on the top deck via part_patches
    const edit3 = await client.callTool('update_parameter', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-edit-3',
      changes: {
        part_patches: {
          BTN_VOL_PLUS: {
            role: 'TACTILE_BUTTON',
            is_protrusion: true,
            shape: 'cylinder',
            origin_mm: [28, -6, 180],
            size_mm: [12, 12, 4],
            material_id: 'BRUSHED_BRASS_ACCENT',
            process: 'CNC_TURN'
          }
        }
      },
      user_confirmed: true,
      actor: 'benchmark_human_approver'
    })
    assert.equal(edit3.ok, true)
    assert.equal(edit3.result.compiled_summary.part_count, 11)
    assert.ok(edit3.result.compiled_summary.envelope_mm[2] <= 190.001)

    // Rebuild OCCT geometry + engineering check + propose & commit R1 + export dynamic 5-page PDF
    const rebuilt = await client.callTool('construct_geometry', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-rebuild'
    })
    assert.equal(rebuilt.ok, true)
    assert.equal(rebuilt.result.geometry.status, 'PASS')
    assert.equal(rebuilt.result.geometry.step_solids, 11)
    assert.notEqual(rebuilt.result.geometry.step_sha256, builtA.result.geometry.step_sha256)

    const eng = await client.callTool('run_engineering_check', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-eng'
    })
    assert.equal(eng.ok, true)

    const prop = await client.callTool('propose_revision', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-prop'
    })
    assert.equal(prop.ok, true)

    const commit = await client.callTool('commit_revision', {
      project_id: pid,
      candidate_id: 'cand-a-rect',
      request_id: 'at-commit',
      preview_sha256: prop.result.preview_sha256,
      authorization: {
        approved: true,
        actor: 'benchmark_human_approver',
        decision_ref: prop.result.decision_id
      }
    })
    assert.equal(commit.ok, true)
    assert.equal(commit.result.revision, 1)

    const exp = await client.callTool('export_pdf_package', { project_id: pid })
    assert.equal(exp.ok, true)
    assert.equal(exp.result.audit.verified, true)
    assert.ok(exp.result.audit.page_count >= 5, 'Dynamic PDF should add Page 5 for feature_mapping traceability')
    assert.equal(exp.result.revision_sha256, commit.result.revision_sha256)
    assert.equal(existsSync(exp.result.pdf_path), true)
    assert.equal(existsSync(exp.result.step_path), true)
    assert.ok(readFileSync(exp.result.step_path, 'utf8').includes('ISO-10303-21'))

    // Verify Requirement Fidelity independently against persisted state + candidate
    const stRes = await client.callTool('get_product_state', { project_id: pid, detail_level: 'summary' })
    const st = stRes.result.state
    const rf = evaluateRequirementFidelity({
      requirements: [
        {
          requirement_id: 'REQ_MAX_H_190',
          source: 'user_edit',
          original_statement: 'Limit overall height <= 190 mm including top handle',
          type: 'max_envelope',
          priority: 'MUST',
          field: 'height_mm',
          target: 190,
          comparator: 'max',
          scope: 'overall_bounding_box',
          unit: 'mm',
          tolerance: 0.5
        },
        {
          requirement_id: 'REQ_MAT_DARK_AL',
          source: 'user_edit',
          original_statement: 'Main housing dark grey anodized aluminum',
          type: 'material',
          priority: 'MUST',
          target: ['AL_6061_ANODIZED_DARK_GREY'],
          scope: 'material'
        },
        {
          requirement_id: 'REQ_LOCAL_BTN',
          source: 'user_edit',
          original_statement: 'Added BTN_VOL_PLUS button',
          type: 'part',
          priority: 'MUST',
          required_part_pattern: '^BTN_VOL_PLUS$',
          scope: 'assembly_envelope'
        },
        {
          requirement_id: 'REQ_DELIVERY',
          source: 'user_prompt',
          original_statement: 'Audited PDF + STEP matching R1',
          type: 'delivery',
          priority: 'MUST',
          target: true,
          scope: 'delivery'
        }
      ],
      state: { ...st, cmf_by_part: Object.fromEntries((st.part_ids || []).map(id => [id, {}])) },
      candidate: st.active_candidate,
      delivery: {
        pdf_exists: true,
        step_exists: true,
        step_iso_header: true,
        audit_verified: exp.result.audit.verified,
        revision: exp.result.revision,
        revision_sha256: exp.result.revision_sha256
      }
    })
    assert.equal(rf.hard_gate_failed, false, JSON.stringify(rf.unsatisfied))
    assert.equal(rf.score_0_100, 100)
  } finally {
    await client.close()
    rmSync(tmpHome, { recursive: true, force: true })
  }
})
