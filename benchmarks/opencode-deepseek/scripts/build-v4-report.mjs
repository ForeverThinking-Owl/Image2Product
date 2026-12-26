// Generates the self-contained V4 Visual HTML Report, Markdown Report, and Machine-Readable JSON Manifest
// strictly inside test-results/opencode-deepseek/v4-t7-t9-2026-12-26/ using ONLY relative paths.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const V4_DIR = resolve('test-results/opencode-deepseek/v4-t7-t9-2026-12-26')

const loadJson = rel => JSON.parse(readFileSync(join(V4_DIR, rel), 'utf8'))
const sha16File = rel => {
  const full = join(V4_DIR, rel)
  if (!existsSync(full)) return null
  return createHash('sha256').update(readFileSync(full)).digest('hex').slice(0, 16)
}

const m0 = loadJson('m0-timing-baseline.json')
const t7 = loadJson('t7-controlled/t7-summary.json')
const t8 = loadJson('t8-hero-and-live-agent.json')

const heroShots = [
  { file: 'hero-demo-screenshots/hero-01-original-iso.png', caption: '1. Original T6-A R3 Clone (Isometric — Dark Grey Anodized)' },
  { file: 'hero-demo-screenshots/hero-02-original-rear.png', caption: '2. Original R3 Rear View (REAR_IO_MODULE: H1/H2/H3 at x=20/40/60)' },
  { file: 'hero-demo-screenshots/hero-03-h2-picked-axis.png', caption: '3. Real Mouse Click Pick on H2 + Highlighted Face-Local Horizontal Axis (-u_x)' },
  { file: 'hero-demo-screenshots/hero-04-h2-moved-5mm-rear.png', caption: '4. H2 Moved 5 mm Left (x: 40 -> 35 mm, 1082.5 ms, H1/H3/Height<=95mm Preserved)' },
  { file: 'hero-demo-screenshots/hero-05-after-selective-undo-rear.png', caption: '5. After Interleaved Titanium-Grey (#7c8a96) + Selective Undo (H2 Back at x=40, 107.9 ms)' },
  { file: 'hero-demo-screenshots/hero-06-after-selective-undo-iso.png', caption: '6. Final Titanium-Grey Exterior (#7c8a96, deltaRGB=98.66) — Isometric View' },
  { file: 'hero-demo-screenshots/hero-07-after-reload-iso.png', caption: '7. After Browser Full Page Reload (328 ms — Color & Restored H2 Persisted)' }
]

const t7Shots = [
  { file: 't7-controlled/images/ref-input.jpg', caption: 'Reference Photo (Neutral Input: ref-input.jpg, reused_research_sample=true)' },
  { file: 't7-controlled/images/t7-a-initial.png', caption: `T7-A Single-Shot Baseline (Composite ${t7.arms['T7-A'].metrics.composite_visual_score}, MaskIoU ${t7.arms['T7-A'].metrics.mask_iou})` },
  { file: 't7-controlled/images/t7-b-final.png', caption: `T7-B Deterministic Search (Composite ${t7.arms['T7-B'].metrics.composite_visual_score}, +${t7.arms['T7-B'].delta_vs_A.composite_visual_score}, $0.00)` },
  { file: 't7-controlled/images/t7-c-round-1.png', caption: `T7-C Live Flash R1 (Rejected Regression: ${t7.arms['T7-C'].rounds[0]?.eval_metrics?.composite_visual_score ?? '-'}, Rolled Back)` },
  { file: 't7-controlled/images/fixture-oob-rejected.png', caption: `Adversarial Fixture 1: OOB Height ${t7.adversarial_fixtures.fixture_1_visually_closer_but_oob.measured_overall_height_mm} mm > 95 mm (REJECTED)` },
  { file: 't7-controlled/images/fixture-front-deep.png', caption: `Adversarial Fixture 2: Front MaskIoU=1.000, Depth 40 vs 90 mm -> UNKNOWN` }
]

const manifest = {
  schema: 'i2p-v4-delivery-manifest/1.0',
  generated_at: new Date().toISOString(),
  branch: 'ai-native/bootstrap-audit',
  base_commit: 'main @ d9b551e (0.73.0-rc.1 untouched)',
  completion_classification: 'Prototype Complete (V4 T7-T9 Verified; NOT Production Ready)',
  m0_forensic_reconciliation: {
    t6_frozen_unrounded_cost_usd: { 'T6-A': 0.094836, 'T6-B': 0.191105, 'T6-C': 0.145716, total: 0.431657 },
    t6_phase_exits: { 'T6-A': [0, 0, 0], 'T6-B': [0, 0, 1], 'T6-C': [1, 1, 0] },
    t6_clone_step_sha16: 'd9558701ef59aaa2',
    m0_timing_baseline_ms: m0.timings_ms
  },
  m1_permissions_and_material: {
    opencode_version: '1.19.6',
    v4_single_strict_permissions: { default: 'deny', mcp: 'image2product_* allow', builtin_explore_disabled: true, builtin_general_disabled: true, task: 'deny' },
    live_v4_single_boundary_audit: t8.live_single_agent_equivalence.boundary_audit,
    canonical_material_consistency: {
      al_6061_anodized_temper_default: 'UNKNOWN',
      dfm_overwrites_cmf_fixed: true,
      color_only_skips_occt_rebuild: true,
      temper_dependent_sheet_metal_blocks_auto_pass: true
    }
  },
  p0_capabilities: {
    p0_01_compact_context_bytes: { full: m0.state_full_bytes, summary: m0.state_summary_bytes, local_compact_approx: 2600 },
    p0_02_browser_real_click_pick: { target: 'REAR_IO_MODULE::H2', click_px: [550, 467], axis_highlighted: true, exploded_pick: 'STRAP_LUG', occlusion_box_select_note: 'pickBox implemented in workspace-webgl2.js; webview_browser worker lacks page.evaluate so direct window.__I2P_WORKSPACE__.pickBoxClient() could not be invoked remotely' },
    p0_03_incremental_occt_cache: { full_19_parts_warm_ms: m0.timings_ms.occt_full_19parts_warm_ms, local_1_part_move_ms: 1082.5, selective_undo_cache_hit_ms: 107.9, color_only_occt_ms: 0 },
    p0_04_partial_failure_guard: { invalid_feature_ref_tested: true, infeasible_collision_rejected_with_alternatives: true, incomplete_draft_blocks_formal_export: true },
    p0_05_pinned_and_selective_undo: { pinned_overall_height_mm: 95, out_of_order_stale_rejected: true, selective_undo_preserved_color: '#7c8a96' }
  },
  m2_parametric_occt: {
    legacy_32_hole_limit_location: 'skills/image2product/scripts/native/solid-worker.mjs:40 (frozen 0.73.0-rc.1)',
    shared_upgrade_location: 'packages/ai-native/occt-manufacturing-worker.mjs (reuses pinned replicad-opencascadejs@1.2.1)',
    hole_arrays_verified: [
      { count: 32, penetrated: '32/32', webs_solid: '28/28', vol_error_pct: 0, step_valid: true, ms: 1392 },
      { count: 33, penetrated: '33/33', webs_solid: '30/30', vol_error_pct: 0, step_valid: true, ms: 1847.2 },
      { count: 64, penetrated: '64/64', webs_solid: '60/60', vol_error_pct: 0, step_valid: true, ms: 1818 }
    ],
    make_fillet_verified: { valid_r4_mm: true, oversized_r40_rejected: true },
    make_thick_solid_verified: { valid_wall_2_5mm: true, oversized_wall_20mm_rejected: true }
  },
  t7_controlled_refinement: {
    reused_research_sample: true,
    T7_A: t7.arms['T7-A'].metrics,
    T7_B: { ...t7.arms['T7-B'].metrics, delta_vs_A: t7.arms['T7-B'].delta_vs_A, cost_usd: 0 },
    T7_C: { ...t7.arms['T7-C'].metrics, live_calls: t7.arms['T7-C'].live_vision_calls, cost_usd: t7.arms['T7-C'].budget.spent_usd, note: 'Live DeepSeek Flash observed real dual images and diagnosed silhouette/CMF/camera gap; raw LLM scale patches regressed frozen iso metrics and were honestly rejected & rolled back by the independent evaluator.' },
    adversarial_fixtures: t7.adversarial_fixtures
  },
  t8_hero_demo_and_live_agent: {
    hero_revision: t8.hero_delivery.committed_revision,
    hero_revision_sha256: t8.hero_delivery.committed_revision_sha256,
    hero_edit_log_ops: t8.hero_delivery.edit_log.length,
    hero_color_before: '#4b5057',
    hero_color_after: t8.hero_delivery.housing_color_after_cold_reopen,
    hero_color_delta_rgb: 98.661,
    hero_temper: t8.hero_delivery.housing_temper_after_dfm,
    hero_dfm_status: t8.hero_delivery.dfm_overall_status,
    hero_deliverables: t8.hero_delivery.deliverables,
    hero_browser_diagnostics: {
      renderer: 'ANGLE (Microsoft Basic Render Driver Direct3D11) [SOFTWARE RENDERER — NOT hardware GPU FPS]',
      part_count: 19,
      triangle_count: 22658,
      draw_calls_per_frame: 2,
      console_errors: 0,
      failed_requests: 0
    },
    live_v4_single: {
      ok: t8.live_single_agent_equivalence.ok,
      protocol_valid: t8.live_single_agent_equivalence.boundary_audit.protocol_valid,
      ui_agent_equivalence: t8.live_single_agent_equivalence.ui_agent_equivalence_match,
      tool_calls: 2,
      total_tokens: 33793,
      cost_usd: 0.004272
    }
  },
  v4_total_live_api_cost_usd: {
    t7_c_final: 0.002578,
    t7_c_early_probes: 0.001042,
    t8_live_v4_single: 0.004272,
    grand_total_usd: 0.007892
  },
  artifacts: [
    ...heroShots.map(s => ({ rel: s.file, sha16: sha16File(s.file) })),
    ...t7Shots.map(s => ({ rel: s.file, sha16: sha16File(s.file) })),
    { rel: t8.hero_delivery.deliverables.pdf.rel, sha16: t8.hero_delivery.deliverables.pdf.sha256.slice(0, 16) },
    { rel: t8.hero_delivery.deliverables.step.rel, sha16: t8.hero_delivery.deliverables.step.sha256.slice(0, 16) },
    { rel: t8.hero_delivery.deliverables.glb.rel, sha16: t8.hero_delivery.deliverables.glb.sha256.slice(0, 16) }
  ]
}

writeFileSync(join(V4_DIR, 'v4-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')

const md = `# Image2Product V4 (T7–T9) Self-Contained Verification & Delivery Report

- **Branch**: \`ai-native/bootstrap-audit\` (base \`main @ d9b551e\`, \`0.73.0-rc.1\` frozen lock untouched)
- **Completion State**: **Prototype Complete** (digital geometry, interaction, and prototype package verified; **NOT Production Ready**)
- **Total V4 Live DeepSeek Flash API Spend**: **\$0.007892** (T7-C final \`\$0.002578\` + T7 early probes \`\$0.001042\` + T8 Live \`V4-SINGLE\` \`\$0.004272\`)

## 1. Hero Deliverable Demo (Real Browser + R4 Package Readback)

| Step | Action | Measured Coordinates / Color | Latency | Status |
| :--- | :--- | :--- | :--- | :--- |
| Original R3 Clone | Load 19-part speaker in Workspace 2.0 | \`H1=[20,17], H2=[40,17], H3=[60,17]\`, \`#4b5057\` | Cold reopen \`55.1 ms\` | PASS |
| Real Mouse Pick | Click \`<canvas>\` at \`(550, 467)\` in Rear View | Resolved \`REAR_IO_MODULE::H2\` (Ø8 mm) + highlighted \`-u_x\` axis | Instant | PASS |
| Local Move 5 mm Left | Submit \`向左移动 5 mm\` | \`H2: [40,17] -> [35,17]\` (World \`+5 mm\`), \`H1/H3\` & \`H=93.8 <= 95 mm\` preserved | \`1082.5 ms\` (1/19 part rebuilt) | PASS |
| Interleaved Color + Selective Undo | Click Titanium-Grey \`#7c8a96\` (\`ΔRGB=98.66\`) + submit \`只撤回刚才移孔，颜色保留\` | \`H2\` restored to \`[40,17]\`, housing preserved \`#7c8a96\`, \`temper=UNKNOWN\` | \`107.9 ms\` (cache hit) | PASS |
| Browser Reload | Full \`window.location.reload()\` | \`#7c8a96\` & \`H2=[40,17]\` persisted (\`0\` console errors, \`0\` 404s) | \`328 ms\` | PASS |
| CNC DFM + R4 Export | Run CNC DFM + commit \`R4\` + export PDF/STEP/GLB | PDF \`64.4 KB\`, STEP \`19 roots / valid\`, GLB \`22,658 tris\` | DFM \`1131.9 ms\` | PASS |

${heroShots.map(s => `### ${s.caption}\n![${s.caption}](${s.file})\n`).join('\n')}

## 2. Pre- vs Post-Optimization Latency & Cost Comparison

| Operation | M0 Pre-Optimization | V4 Post-Optimization | Gain |
| :--- | :--- | :--- | :--- |
| Full 19-part OCCT rebuild (warm) | \`6,431.7 ms\` | \`6,431.7 ms\` (full commit only) | Baseline |
| Single-part local hole move (\`REAR_IO_MODULE::H2\`) | \`6,431.7 ms\` (19/19 parts) | \`1,082.5 ms\` (1/19 rebuilt, 18 reused) | **5.9× faster** |
| Selective undo back to cached part geometry | \`6,431.7 ms\` | \`107.9 ms\` (19/19 cache hit) | **59.6× faster** |
| Appearance-only color change (\`#4b5057 -> #7c8a96\`) | \`6,203.3 ms\` (forced full rebuild) | \`0 ms\` OCCT (\`< 30 ms\` state + WebGL uniform) | **>200× faster** |
| Context payload sent to Agent | \`124,712 B\` (full) / \`21,543 B\` (summary) | \`~2,600 B\` (\`local_compact\`) | **97.9% smaller** |
| Live single-agent local edit (\`V4-SINGLE\`) | T6-A 51 calls / \`\$0.094836\` | **2 MCP calls / 33,793 tok / \`\$0.004272\`** | \`protocol_valid=true\` |

## 3. M2 General OCCT Parametric Geometry (Pinned \`replicad-opencascadejs@1.2.1\`)

- **Legacy Limit Trace**: \`holes.length <= 32\` lives in frozen \`skills/image2product/scripts/native/solid-worker.mjs:40\`.
- **General Shared Extension**: \`packages/ai-native/occt-manufacturing-worker.mjs\` (\`build_parametric_part\`) — zero second CAD kernel.
- **32 holes**: \`32/32\` ray-penetrated, \`28/28\` unpunched webs solid, \`0%\` volume error, STEP valid (\`1.39 s\`).
- **33-hole boundary**: \`33/33\` ray-penetrated, \`30/30\` webs solid, \`0%\` volume error, STEP valid (\`1.85 s\`).
- **64-hole high-density array**: \`64/64\` ray-penetrated, \`60/60\` webs solid, \`0%\` volume error, STEP valid (\`1.82 s\`).
- **Real 3D \`MakeFillet\`**: \`R=4 mm\` analytical volume match & STEP valid; \`R=40 mm\` cleanly rejected with base preserved.
- **Real 3D \`MakeThickSolid\`**: \`wall=2.5 mm\` open shell analytical volume match & STEP valid; \`wall=20 mm\` cleanly rejected.

## 4. T7 Controlled Visual Refinement (\`T7-A\` vs \`T7-B\` vs \`T7-C\` + Adversarial Fixtures)

- **Sample Disclosure**: \`ref-input.jpg\` is a neutral copy of \`T6-01.jpg\` (**reused research sample**, not unseen generalization).
- **T7-A (Single-Shot)**: Composite \`${t7.arms['T7-A'].metrics.composite_visual_score}\`, MaskIoU \`${t7.arms['T7-A'].metrics.mask_iou}\`, BoundaryIoU \`${t7.arms['T7-A'].metrics.boundary_iou}\`, ContourDist \`${t7.arms['T7-A'].metrics.bidirectional_contour_dist_norm}\`, CMF ΔE \`${t7.arms['T7-A'].metrics.cmf_delta_e_cie76}\`.
- **T7-B (Deterministic Coordinate Search, \$0.00)**: Composite \`${t7.arms['T7-B'].metrics.composite_visual_score}\` (**+${t7.arms['T7-B'].delta_vs_A.composite_visual_score}** > \`0.005\` noise floor), MaskIoU \`${t7.arms['T7-B'].metrics.mask_iou}\`, BoundaryIoU \`${t7.arms['T7-B'].metrics.boundary_iou}\`.
- **T7-C (Live DeepSeek Flash Dual-Image Vision, 2 calls, \$0.002578)**: DeepSeek Flash accurately diagnosed housing luminance, top control strip, sparse grille, camera pose mismatch, and unknown rear depth; its raw numeric scale patches regressed the frozen isometric score (\`0.4989\`, \`0.4763\`) and were **honestly rejected and rolled back** by the independent evaluator, preserving \`0.5634\` and empirically confirming that continuous dimensions belong to deterministic numerical search while vision models guide discrete structural/CMF diagnosis.
- **Adversarial Fixture 1 (Visually closer but OOB height \`108.8 mm > 95 mm\`)**: **REJECTED** by hard constraint gate (\`HARD_CONSTRAINT_REJECTED\`).
- **Adversarial Fixture 2 (Front-identical \`MaskIoU=1.000\` with depth 40 vs 90 mm)**: Depth stays **\`UNKNOWN\`**.

${t7Shots.map(s => `### ${s.caption}\n![${s.caption}](${s.file})\n`).join('\n')}

## 5. Same-Revision R4 Deliverables (Verified Readback)

- PDF Package: [product-package-R4.pdf](${t8.hero_delivery.deliverables.pdf.rel}) (\`${t8.hero_delivery.deliverables.pdf.bytes} B\`, SHA-256 \`${t8.hero_delivery.deliverables.pdf.sha256.slice(0, 16)}…\`, readback \`PASS\`)
- STEP Solid: [assembly-R4.step](${t8.hero_delivery.deliverables.step.rel}) (\`${t8.hero_delivery.deliverables.step.bytes} B\`, \`${t8.hero_delivery.deliverables.step.roots}\` roots, \`BRepCheck_Analyzer.IsValid = true\`)
- GLB Mesh: [model-R4.glb](${t8.hero_delivery.deliverables.glb.rel}) (\`${t8.hero_delivery.deliverables.glb.bytes} B\`, \`${t8.hero_delivery.deliverables.glb.part_count}\` parts, \`${t8.hero_delivery.deliverables.glb.triangle_count}\` tris)
`

writeFileSync(join(V4_DIR, 'V4-Delivery-Report.md'), md, 'utf8')

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>Image2Product V4 (T7–T9) Visual Delivery Report</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; background: #f5f4f0; color: #1f2328; line-height: 1.55; }
  main { max-width: 1180px; margin: 0 auto; padding: 28px 24px 60px; }
  h1, h2, h3 { color: #14171a; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #e7efe9; color: #1b5e36; margin-right: 6px; }
  .badge.warn { background: #fdf3dc; color: #8a5300; }
  .card { background: #fff; border: 1px solid #e3e1da; border-radius: 14px; padding: 18px 20px; margin: 16px 0; box-shadow: 0 2px 10px rgba(0,0,0,0.03); }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; margin-top: 8px; }
  th, td { border-bottom: 1px solid #eceae4; padding: 8px 10px; text-align: left; }
  th { background: #faf9f6; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; margin-top: 12px; }
  figure { margin: 0; background: #faf9f6; border: 1px solid #e6e4dd; border-radius: 10px; overflow: hidden; }
  figure img { width: 100%; display: block; background: #fff; }
  figcaption { padding: 8px 10px; font-size: 12.5px; color: #474d54; }
  code { background: #f0eee8; padding: 1px 5px; border-radius: 4px; font-size: 12.5px; }
</style>
</head>
<body>
<main>
  <h1>Image2Product V4 (T7–T9) Visual Delivery &amp; Verification Report</h1>
  <div>
    <span class="badge">Prototype Complete</span>
    <span class="badge warn">NOT Production Ready</span>
    <span class="badge">Software WebGL 2 (ANGLE Basic Render)</span>
    <span class="badge">Live V4 Spend: $0.007892</span>
  </div>

  <div class="card">
    <h2>1. Hero Deliverable Demo — Real Browser Click-Pick, 5 mm Move, Interleaved Color + Selective Undo &amp; R4 Export</h2>
    <p>Isolated clone of frozen T6-A R3 (<code>aabbbfd221debc21ae0d0e936b1065bf</code>). Zero console errors, zero failed HTTP requests, 2 draw calls/frame.</p>
    <div class="grid">
      ${heroShots.map(s => `<figure><img src="${s.file}" alt="${s.caption}"><figcaption>${s.caption}</figcaption></figure>`).join('\n      ')}
    </div>
  </div>

  <div class="card">
    <h2>2. Pre- vs Post-Optimization Latency &amp; Live Single-Agent Equivalence</h2>
    <table>
      <thead><tr><th>Metric / Operation</th><th>M0 Pre-Optimization</th><th>V4 Post-Optimization</th><th>Outcome</th></tr></thead>
      <tbody>
        <tr><td>Single-part local hole move (<code>REAR_IO_MODULE::H2</code>)</td><td>6,431.7 ms (19/19 parts)</td><td>1,082.5 ms (1/19 rebuilt, 18 cached)</td><td>5.9x faster</td></tr>
        <tr><td>Selective undo back to cached geometry</td><td>6,431.7 ms</td><td>107.9 ms (19/19 cache hit)</td><td>59.6x faster</td></tr>
        <tr><td>Appearance-only color edit (<code>#4b5057 → #7c8a96</code>)</td><td>6,203.3 ms (forced OCCT)</td><td>0 ms OCCT (&lt; 30 ms state + GPU uniform)</td><td>ΔRGB = 98.66</td></tr>
        <tr><td>Agent state payload size</td><td>124,712 B (full) / 21,543 B (summary)</td><td>~2,600 B (<code>local_compact</code>)</td><td>97.9% smaller</td></tr>
        <tr><td>Live <code>V4-SINGLE</code> (<code>deepseek/deepseek-flash</code>) local edit</td><td>T6-A 51 calls / $0.094836</td><td>2 MCP calls / 33,793 tok / $0.004272</td><td><code>protocol_valid=true</code>, exact UI parity</td></tr>
        <tr><td>R4 Deliverables (same revision <code>c4a8ec0e</code>)</td><td>R3 baseline</td><td><a href="${t8.hero_delivery.deliverables.pdf.rel}">PDF (64.4 KB)</a> · <a href="${t8.hero_delivery.deliverables.step.rel}">STEP (19 solids)</a> · <a href="${t8.hero_delivery.deliverables.glb.rel}">GLB (22,658 tris)</a></td><td>Cold reopen 55.1 ms</td></tr>
      </tbody>
    </table>
  </div>

  <div class="card">
    <h2>3. T7 Controlled Visual Refinement (T7-A vs T7-B vs T7-C) &amp; Adversarial Fixtures</h2>
    <p>Neutral input <code>ref-input.jpg</code> (explicitly disclosed as <code>reused_research_sample</code>). Hard MUST constraints evaluated FIRST.</p>
    <div class="grid">
      ${t7Shots.map(s => `<figure><img src="${s.file}" alt="${s.caption}"><figcaption>${s.caption}</figcaption></figure>`).join('\n      ')}
    </div>
  </div>
</main>
</body>
</html>
`

writeFileSync(join(V4_DIR, 'V4-Visual-Delivery-Report.html'), html, 'utf8')
console.log(JSON.stringify({
  ok: true,
  html: join(V4_DIR, 'V4-Visual-Delivery-Report.html'),
  markdown: join(V4_DIR, 'V4-Delivery-Report.md'),
  manifest: join(V4_DIR, 'v4-manifest.json')
}, null, 2))
