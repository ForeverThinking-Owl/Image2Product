#!/usr/bin/env node
// Offline non-destructive re-scoring script for historical T1 & T3 benchmark runs
// stored under test-results/opencode-deepseek/. Zero API cost; never overwrites originals.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_ROOT } from './lib/config-builder.mjs'
import { ExternalMcpClient } from './lib/mcp-client.mjs'
import { auditProjectViaMcp } from './lib/metrics.mjs'
import { evaluateRequirementFidelity } from './lib/requirements.mjs'

const RESULTS_ROOT = resolve(REPO_ROOT, 'test-results', 'opencode-deepseek')

const HISTORICAL_RUNS = [
  {
    label: 'T1_Arm_A',
    run_dir: 'run-2026-12-25T13-45-13',
    arm: 'A',
    task_spec: {
      id: 'T1_quick_capability_and_geometry',
      requires_dfm: false,
      requires_revision_commit: false,
      requires_pdf_step: false
    }
  },
  {
    label: 'T1_Arm_B',
    run_dir: 'run-2026-12-25T13-45-43',
    arm: 'B',
    task_spec: {
      id: 'T1_quick_capability_and_geometry',
      requires_dfm: false,
      requires_revision_commit: false,
      requires_pdf_step: false
    }
  },
  {
    label: 'T3_Arm_A',
    run_dir: 'run-2026-12-25T13-50-02',
    arm: 'A',
    task_spec: {
      id: 'T3_hard_dfm_defect_diagnosis_and_fix',
      requires_dfm: true,
      requires_revision_commit: true,
      requires_pdf_step: true
    }
  },
  {
    label: 'T3_Arm_B',
    run_dir: 'run-2026-12-25T13-56-25',
    arm: 'B',
    task_spec: {
      id: 'T3_hard_dfm_defect_diagnosis_and_fix',
      requires_dfm: true,
      requires_revision_commit: true,
      requires_pdf_step: true
    }
  }
]

async function main() {
  const rescored = []
  for (const item of HISTORICAL_RUNS) {
    const dir = join(RESULTS_ROOT, item.run_dir)
    const runsFile = join(dir, 'runs.json')
    if (!existsSync(runsFile)) continue
    const orig = JSON.parse(readFileSync(runsFile, 'utf8')).results[0]
    const projectId = orig.project_ids?.[0]
    const i2pHome = join(dir, 'isolated-i2p-home', `db-arm-${item.arm}`)

    const client = new ExternalMcpClient({ role: `rescore-${item.label}`, i2pHome })
    let newAudit
    try {
      await client.connect()
      // Pass read-only audit without re-exporting PDF (use original delivery_detail if present)
      const specNoExport = { ...item.task_spec, requires_pdf_step: false }
      newAudit = await auditProjectViaMcp(client, projectId, specNoExport, { i2pHome })
    } finally {
      await client.close()
    }

    // Re-evaluate requirement fidelity including original persisted delivery_detail
    const origDelivery = orig.audit?.delivery_detail ?? null
    const candPath = join(i2pHome, 'Workspace', 'Projects', projectId, '.image2product', 'ai-native', 'candidates', 'opt-1.json')
    const cand = existsSync(candPath) ? JSON.parse(readFileSync(candPath, 'utf8')) : null
    const stateClient = new ExternalMcpClient({ role: `rescore-state-${item.label}`, i2pHome })
    let fullState = null
    try {
      await stateClient.connect()
      const stRes = await stateClient.callTool('get_product_state', { project_id: projectId })
      fullState = stRes.result.state
    } finally {
      await stateClient.close()
    }

    const reqEval = evaluateRequirementFidelity({
      requirements: (await import('./lib/requirements.mjs')).buildDefaultTaskRequirements(item.task_spec),
      state: fullState,
      candidate: cand,
      delivery: origDelivery ? { ...origDelivery, revision: orig.audit?.current_revision } : null
    })

    const revisedTaskSuccess = Boolean(
      orig.invocation_exit_ok &&
      newAudit.audited &&
      newAudit.geometry_quality.pass &&
      !reqEval.hard_gate_failed &&
      newAudit.revision_verified &&
      (item.task_spec.requires_pdf_step ? Boolean(orig.audit?.delivery_verified) : true) &&
      (!item.task_spec.requires_dfm || (newAudit.dfm_correctness?.score_0_100 ?? 0) >= 70)
    )

    rescored.push({
      label: item.label,
      run_dir: item.run_dir,
      arm: item.arm,
      task_id: orig.task_id,
      project_id: projectId,
      original_task_success: orig.task_success,
      revised_task_success: revisedTaskSuccess,
      original_geometry_score: orig.audit?.geometry_quality?.score_0_100,
      geometry_quality_score: newAudit.geometry_quality.score_0_100,
      requirement_fidelity_score: reqEval.score_0_100,
      must_pass_rate: reqEval.must_pass_rate,
      hard_gate_failed: reqEval.hard_gate_failed,
      unsatisfied_requirements: reqEval.unsatisfied,
      ambiguities: reqEval.ambiguities,
      body_vs_overall: {
        body: reqEval.dimensions_report.body_dimension,
        overall_bounding_box: reqEval.dimensions_report.overall_bounding_box,
        protrusions: reqEval.dimensions_report.protrusions
      },
      dfm_correctness_score: newAudit.dfm_correctness?.score_0_100 ?? null,
      token_cost_usd: orig.metrics?.token_cost_usd,
      tokens_total: orig.metrics?.tokens?.total
    })
  }

  const outJson = join(RESULTS_ROOT, 'rescore-historical-2026-12-26.json')
  const outMd = join(RESULTS_ROOT, 'rescore-historical-2026-12-26.md')
  writeFileSync(outJson, JSON.stringify({ generated_at: new Date().toISOString(), runs: rescored }, null, 2) + '\n', 'utf8')

  const mdLines = [
    '# Historical T1 & T3 Offline Re-Scoring Report (Requirement Fidelity Gate)',
    '',
    '> Zero API cost; original historical run files were read-only and never overwritten.',
    '',
    '| Run | Old Success | New Success | Geometry Score | Req Fidelity Score | MUST Pass Rate | Hard Gate | Body (D×H mm) | Overall BBox (mm) | Ambiguities | Unsatisfied |',
    '|---|---|---|---:|---:|---:|---|---|---|---|---|',
    ...rescored.map(r => {
      const b = r.body_vs_overall.body
      const o = r.body_vs_overall.overall_bounding_box
      const bodyStr = `${b.diameter_mm ?? '?'}×${b.height_mm ?? '?'}`
      const overallStr = o ? `[${o.vector_mm.join(', ')}]` : 'N/A'
      const unsat = r.unsatisfied_requirements.map(u => `${u.requirement_id}(${u.measured_value} vs ${u.target})`).join('; ') || 'None'
      const amb = r.ambiguities.map(a => `${a.requirement_id}: +${a.delta_mm}mm`).join('; ') || 'None'
      return `| ${r.label} | ${r.original_task_success} | **${r.revised_task_success}** | ${r.geometry_quality_score} | **${r.requirement_fidelity_score}** | ${(r.must_pass_rate * 100).toFixed(1)}% | ${r.hard_gate_failed ? 'FAIL' : 'PASS'} | ${bodyStr} | ${overallStr} | ${amb} | ${unsat} |`
    }),
    ''
  ]
  writeFileSync(outMd, mdLines.join('\n'), 'utf8')
  console.log(JSON.stringify({ ok: true, out_json: outJson, out_md: outMd, rescored }, null, 2))
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  await main()
}
