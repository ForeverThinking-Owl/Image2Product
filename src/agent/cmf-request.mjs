// Only used behind an authenticated, claimed workspace reference.
import {compileDesign} from '../design/compile.mjs'
import {loadCandidate,loadIntent,saveMeta} from '../design/state.mjs'
import {reviewTarget,referenceBytes} from '../design/visual-review.mjs'
import {validateOptions} from '../design/cmf-options.mjs'
import {listAllMaterials} from '../engineering/materials.mjs'
import {digest} from '../design/journal.mjs'
import {stableHash} from '../design/intent.mjs'

const text={type:'string',minLength:1}
const base={project_id:text,request_id:text,owner:text,claim_generation:{type:'integer'}}
function tool(name,description,extra={}){
  const properties={...base,...extra}
  return {name,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
    annotations:{readOnlyHint:name==='cmf_context',openWorldHint:false}}
}
export const proposalTools=[
  tool('cmf_context','After RECEIVED, read only selected part specifications, current CMF, allowed image hashes and basis_ref.'),
  tool('propose_cmf','After cmf_context, submit 3–5 distinct choices unless requested otherwise. Each option needs part_ids, reason, source (proposal, catalog, user or image_estimate), assumptions, preserve, verify, sparse cmf and/or material_id. Image estimates require authorized image_sha256, subject, region and method. No guessing image data. Saves advice and closes this request without editing the draft.',
    {proposal_id:text,basis_ref:text,answer_text:text,options:{type:'array',items:{type:'object'}}})
]
export async function cmfRequest(head,meta,ref,name,input,check){
  const schema=proposalTools.find(t=>t.name===name).inputSchema
  if(Object.keys(input).some(k=>!Object.hasOwn(schema.properties,k))||schema.required.some(k=>input[k]==null)||
     Buffer.byteLength(JSON.stringify(input))>1024*1024)throw Error('INVALID_CMF_REQUEST')
  const {project_id,request_id,owner,claim_generation,proposal_id,basis_ref,answer_text,options}=input
  const record=meta.workspace_delivery?.[ref],lease=meta.claims?.[request_id]
  const item=meta.workspace_messages?.find(m=>m.request_id===request_id)
  const allowed=()=>record?.id===request_id&&item?.purpose==='CMF'&&check(meta,record)&&
    ['SENDING','ACCEPTED','SUBMITTED','UNKNOWN'].includes(item.delivery)&&item.claim_generation===claim_generation&&
    typeof owner==='string'&&lease?.owner===digest(owner)&&lease.generation===claim_generation&&lease.until>Date.now()
  if(!allowed())throw Error('CLAIM_REQUIRED')
  const ctx=item.selection_context,ids=ctx.part_ids??[ctx.part_id]
  const c=await loadCandidate(head,ctx.candidate_id),intent=await loadIntent(head)
  const basis=reviewTarget(project_id,c,intent)
  if(meta.active_candidate_id!==ctx.candidate_id||ctx.draft_digest!==basis.draft_digest||ctx.draft_seq!==basis.draft_seq||
     head.doc.revision!==ctx.revision||(head.doc.head??'')!==(ctx.revision_sha256??'')||!allowed())throw Error('STALE_CMF_OPTIONS')
  if(ctx.image_sha256){
    const image=intent?.media_attachments?.find(a=>a.sha256===ctx.image_sha256)
    if(!image)throw Error('STALE_REFERENCE')
    await referenceBytes(head,image)
    if(!allowed())throw Error('CLAIM_REQUIRED')
  }
  const pin=stableHash([basis,request_id,ids,record.generation,claim_generation])
  const g=compileDesign(c.parameters)
  if(name==='cmf_context'){
    if(!['RECEIVED','PROCESSING'].includes(item.status))throw Error('REQUEST_CLOSED')
    return {basis_ref:pin,units:'mm',parts:ids.map(id=>({id,size_mm:g.inputs.parts[id].size_mm,cmf:g.cmf_by_part[id]})),
      catalog:listAllMaterials().map(({id,name,thickness_mm})=>({id,name,thickness_mm})),
      image_sha256:(intent?.media_attachments??[]).filter(a=>ctx.image_sha256===a.sha256).map(a=>a.sha256)}
  }
  if(pin!==basis_ref)throw Error('STALE_CMF_OPTIONS')
  if(typeof proposal_id!=='string'||!proposal_id.trim()||proposal_id.length>128||
    typeof answer_text!=='string'||!answer_text.trim()||answer_text.length>4000)throw Error('INVALID_PROPOSAL')
  const hash=stableHash(input)
  if(item.proposal){
    if(item.proposal.hash!==hash)throw Error('REQUEST_ID_CONFLICT')
    return {ok:true,proposal_id,replayed:true,design_changed:false}
  }
  if(!['RECEIVED','PROCESSING'].includes(item.status)||meta.workspace_messages.some(m=>m.proposal?.id===proposal_id))
    throw Error('PROPOSAL_CONFLICT')
  const checked=validateOptions(options,g,{media_attachments:intent?.media_attachments?.filter(a=>ctx.image_sha256===a.sha256)},ids)
  if(new Set(checked.map(x=>stableHash([[...x.part_ids].sort(),x.material_id??null,x.cmf]))).size!==checked.length)
    throw Error('DUPLICATE_CMF_OPTION')
  if(!allowed())throw Error('CLAIM_REQUIRED')
  // Retain earlier evidence when a later request replaces the visible set.
  if(meta.cmf_options?.proposal_id)(meta.cmf_history??=[]).push(meta.cmf_options)
  meta.cmf_options={basis,options:checked,request_id,proposal_id,scope:ids}
  Object.assign(item,{status:'DONE',outcome:'PROPOSAL_SAVED',answer_text,answer_version:1,proposal:{id:proposal_id,hash,count:checked.length,saved_at:new Date().toISOString()}})
  await saveMeta(head,meta)
  return {ok:true,proposal_id,count:checked.length,design_changed:false,outcome:item.outcome}
}
