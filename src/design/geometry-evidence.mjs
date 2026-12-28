import { createHash } from 'node:crypto'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { measuredBounds } from '../engineering/part-cache.mjs'
import { inspectStepForManufacturing } from '../engineering/occt-manufacturing.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
import { compileDesign } from './compile.mjs'

const directory = head => join(head.base, 'ai-native', 'geometry')

// Only inputs to the CAD worker determine whether an existing STEP can be reread.
const geometryKey = candidate => digest(JSON.stringify(
  compileDesign(candidate.parameters).inputs
))

export async function recordStep(head, candidate, cad, summary) {
  await mkdir(directory(head), { recursive: true })
  await writeFile(join(directory(head), summary.step_sha256 + '.step'), cad.files['assembly.step'])
  summary.geometry_input_sha256 = geometryKey(candidate)
  summary.solid_ids = cad.result.report.members.map(m => m.id)
  summary.volumes_mm3 = cad.result.report.members.map(m => m.volume_mm3)
}

// Re-read a sealed artifact. Never rebuild a candidate, change evidence or discard a preview.
async function sealedStep(head,candidate){
  const check = candidate.geometry_check
  const matches=check?.geometry_input_sha256===geometryKey(candidate)
  if (!/^[a-f0-9]{64}$/.test(check?.step_sha256 ?? '') || !matches)
    throw new Error('CONSTRUCT_GEOMETRY_REQUIRED')
  const bytes = await readFile(join(directory(head), check.step_sha256 + '.step'))
  if (digest(bytes) !== check.step_sha256) throw new Error('STEP_HASH_MISMATCH')
  return bytes
}
export async function inspectDraftPart(head,candidate,id){
  const bytes=await sealedStep(head,candidate)
  const {solid_ids:ids,volumes_mm3:volumes,status}=candidate.geometry_check
  const index=ids.indexOf(id)
  if(index<0 || status!=='PASS')throw Error('DFM_REQUIRES_VERIFIED_PART')
  const {roots,solids}=await inspectStepForManufacturing(bytes,{solidIndex:index})
  const solid=solids[0]
  if (roots!==ids.length || new Set(ids).size!==ids.length || solid?.solid_index!==index ||
      !solid.is_closed || !solid.is_valid || !(volumes[index]>0) ||
      !(Math.abs(solid.volume_mm3-volumes[index])<=Math.max(.001,volumes[index]*1e-5)))
    throw Error('STEP_PART_MAPPING_UNVERIFIED')
  return solid
}
export async function verifyStep(head,candidate){
  const check=candidate.geometry_check
  const { solids } = await inspectStepForManufacturing(await sealedStep(head,candidate))
  const bounds_mm=measuredBounds(solids,check.solid_ids.map((_,i)=>i))
  const solidOk = solids.length === check.volumes_mm3.length &&
    bounds_mm.every((v,i)=>Math.abs(v-check.bounds_mm[i])<=1e-5) &&
    solids.every((s,i) => s.is_valid && s.is_closed && s.volume_mm3 > 0 &&
      Math.abs(s.volume_mm3 - check.volumes_mm3[i]) <= Math.max(0.001, s.volume_mm3 * 1e-5))
  const ok=solidOk && check.status==='PASS'
  return { ok, solid_status:solidOk?'PASS':'FAIL',assembly:check.assembly,bounds_mm, bounds_source:'occt_step_brep', tool: 'run_geometry_check', candidate_id: candidate.candidate_id,
    status: ok ? 'PASS' : 'FAIL', step_sha256: check.step_sha256,
    solids: solids.map(({is_closed,is_valid,volume_mm3}) => ({is_closed,is_valid,volume_mm3})) }
}
