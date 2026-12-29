import {isDeepStrictEqual} from 'node:util'
import {requireValue as check} from '../engineering/dimensions.mjs'
import {buildAssemblyIncremental} from '../engineering/part-cache.mjs'
import {compileDesign,edgeClearance,extractPartManufacturingSpecs,checkSheetDeclarations} from './compile.mjs'
import {fields,solveAxis,verifyAxis} from './axis-constraints.mjs'
import {checkDraftVersion,assertExpectedRevision,loadCandidate,loadMeta,loadIntent} from './state.mjs'
import {canonicalStringify,validatePins} from './local-edit.mjs'
import {checkDimensions,dimensionLimits,extractConfirmedRequirements,stableHash} from './intent.mjs'
export {axisSchema} from './axis-constraints.mjs'

function checkLimits(candidate,limits,graph){
  checkDimensions(limits,graph.envelope_mm)
  const violation=validatePins(candidate,graph)
  if(violation)throw Error(violation.error+' '+violation.key)
}

// Called under the existing project writer lock. Recompute from source on apply.
// Temporary solids never become delivery evidence or alter the stored STEP.
export async function axisPlan(head,args,apply){
  const {project_id,candidate_id,expected_revision,expected_revision_sha256,expected_draft_seq,expected_draft_digest}=args
  check(project_id===head.doc.project_id&&expected_revision!==undefined&&expected_revision_sha256!==undefined,'AXIS_REVISION_REQUIRED')
  assertExpectedRevision(head,expected_revision,expected_revision_sha256)
  const candidate=await loadCandidate(head,candidate_id)
  await checkDraftVersion(head,candidate,expected_draft_seq,expected_draft_digest)
  check(!(await loadMeta(head)).pending_limits,'PENDING_LIMIT_REVIEW')
  const input=structuredClone(apply?args.axis_apply:args.axis_preview)
  fields(input,['target_span_mm',...(input?.layout!==undefined?['layout']:[]),...(apply?['preview_sha256']:[])])
  const {target_span_mm}=input
  const p=candidate.parameters
  const layout=input.layout===undefined?p.axis_layout:input.layout
  check(layout,'AXIS_MISSING layout')
  check(!p.axis_layout||isDeepStrictEqual(p.axis_layout,layout),'AXIS_SAVED_CONSTRAINT_CONFLICT')
  check(layout.span_mm!==target_span_mm,'AXIS_UNCHANGED_SPAN')
  const prior=compileDesign(p)
  const {index}=verifyAxis(prior,layout,edgeClearance)
  const axis_layout={...layout,span_mm:target_span_mm}
  const {targets,free_mm}=solveAxis(axis_layout)
  const part_patches={},members=[]
  for(const [part_id,t] of targets){
    const part=prior.inputs.parts[part_id]
    const before={origin_mm:part.origin_mm,size_mm:part.size_mm}
    const patch={}
    const move=t.origin!==part.origin_mm[index],resize=t.size!==part.size_mm[index]
    check(!move||!t.lock_position,'AXIS_POSITION_LOCK '+part_id)
    if(move)patch.origin_mm=part.origin_mm.with(index,t.origin)
    if(resize)patch.size_mm=part.size_mm.with(index,t.size)
    if(move||resize)part_patches[part_id]=patch
    members.push({part_id,before,after:{...before,...patch},action:resize?'REBUILD':move?'TRANSLATE':'KEEP'})
  }
  check(Object.keys(part_patches).length,'AXIS_UNCHANGED_SPAN')
  const basis={project_id,candidate_id,expected_revision,expected_revision_sha256,expected_draft_seq,expected_draft_digest}
  const intent=await loadIntent(head)
  const limits=dimensionLimits(intent)
  // Other stated dimensions can change without advancing the draft. Bind
  // them for review without treating them as additional solver constraints.
  const dimensions=Object.fromEntries(Object.entries(extractConfirmedRequirements(intent))
    .filter(([key,field])=>key.endsWith('_mm')||['mm','cm','m','in'].includes(field.unit)))
  const changes={part_patches,axis_layout}
  const preview_sha256=stableHash(canonicalStringify({basis,limits:dimensions,layout,changes}))
  if(apply)check(input.preview_sha256===preview_sha256,'STALE_AXIS_PREVIEW')
  const merged={...p.part_patches}
  for(const [id,patch] of Object.entries(part_patches))merged[id]={...merged[id],...patch}
  const graph=compileDesign({...p,axis_layout,part_patches:merged})
  for(const [id,part] of Object.entries(prior.inputs.parts)){
    if(!Object.hasOwn(part_patches,id))check(isDeepStrictEqual(graph.inputs.parts[id],part),'AXIS_OUTSIDE_TARGET '+id)
  }
  checkSheetDeclarations(graph,extractPartManufacturingSpecs(graph,{part_overrides:candidate.part_manufacturing_overrides}).parts)
  checkLimits(candidate,limits,graph)
  const {bounds_mm,measurements,cad}=await buildAssemblyIncremental(graph,{bypassCache:true})
  check(!cad.result.report.collisions.length&&!cad.result.failed_connections.length,'AXIS_ASSEMBLY_CONFLICT')
  checkLimits(candidate,limits,{envelope_mm:bounds_mm})
  for(const [id,t] of targets){
    const box=measurements[id].bounds_mm
    check(Math.abs(box[index]-t.origin)<=1e-5&&Math.abs(box[index+3]-(t.origin+t.size))<=1e-5,'AXIS_MEASUREMENT_CONFLICT '+id)
  }
  const preview={basis,preview_sha256,free_mm,members,axis_layout,
    envelope_before_mm:prior.envelope_mm,measured_envelope_after_mm:bounds_mm,
    affected_interfaces:graph.interfaces.filter(i=>i.parts.some(id=>Object.hasOwn(part_patches,id))),
    measured_relations:cad.result.report.relations,invalidated_checks:['geometry','engineering'],
    physical_fit:'UNVERIFIED',purchased_or_fabricated_parts:'UNKNOWN',
    next_action:apply?'REBUILD_AND_CHECK':'REVIEW_CHANGES'}
  return {preview,changes}
}
