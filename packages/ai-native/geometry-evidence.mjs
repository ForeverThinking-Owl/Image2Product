import { createHash } from 'node:crypto'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inspectStepForManufacturing } from './occt-manufacturing.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
import { compileProductGraph } from './construction-graph.mjs'

const directory = head => join(head.base, 'ai-native', 'geometry')

// Only inputs to the CAD worker determine whether an existing STEP can be reread.
const geometryKey = candidate => digest(JSON.stringify(
  compileProductGraph(candidate.construction_family,candidate.parameters).inputs
))

export async function recordStep(head, candidate, cad, summary) {
  await mkdir(directory(head), { recursive: true })
  await writeFile(join(directory(head), summary.step_sha256 + '.step'), cad.files['assembly.step'])
  summary.geometry_input_sha256 = geometryKey(candidate)
  summary.volumes_mm3 = cad.result.report.members.map(m => m.volume_mm3)
}

// Re-read a sealed artifact. Never rebuild a candidate, change evidence or discard a preview.
export async function verifyStep(head, candidate) {
  const check = candidate.geometry_check
  const matches=check?.geometry_input_sha256===geometryKey(candidate)
  if (!/^[a-f0-9]{64}$/.test(check?.step_sha256 ?? '') || !matches)
    throw new Error('CONSTRUCT_GEOMETRY_REQUIRED')
  const bytes = await readFile(join(directory(head), check.step_sha256 + '.step'))
  if (digest(bytes) !== check.step_sha256) throw new Error('STEP_HASH_MISMATCH')
  const { solids } = await inspectStepForManufacturing(bytes)
  const ok = check.status === 'PASS' && solids.length === check.volumes_mm3.length &&
    solids.every((s,i) => s.is_valid && s.is_closed && s.volume_mm3 > 0 &&
      Math.abs(s.volume_mm3 - check.volumes_mm3[i]) <= Math.max(0.001, s.volume_mm3 * 1e-5))
  return { ok, tool: 'run_geometry_check', candidate_id: candidate.candidate_id,
    status: ok ? 'PASS' : 'FAIL', step_sha256: check.step_sha256,
    solids: solids.map(({is_closed,is_valid,volume_mm3}) => ({is_closed,is_valid,volume_mm3})) }
}
