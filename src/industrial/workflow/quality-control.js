// Verify actual integrated jobs before creating quality events; do not mutate Product IR.
import path from 'node:path';
import {bytes,sha,digest,readRegular} from '../product/store.js';
import {runApplication} from '../python-domain.js';
import {providerResult} from '../gateway/index.js';
import {QUALITY_TYPE,uuid,exact,readCase,appendCase,checkReinspectionBinding} from './quality-records.js';

const REPORT='reports/external-validation.json', SOURCE='inputs/external-integrated-quality.json', REQUEST='inputs/request.json';
const same=(a,b)=>bytes(a).equals(bytes(b));
const pick=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,obj[k]]));
async function jobFiles(store,jobId){
 if(!uuid(jobId))throw Error('invalid inspection job id');
 const dir=path.join(store.dir,'jobs',jobId),payload=await readRegular(store.root,path.join(dir,'receipt.json'));
 const receipt=JSON.parse(payload),receiptSha=sha(payload),saved=(await readRegular(store.root,path.join(dir,'receipt.sha256'),1024)).toString().trim();
 if(receiptSha!==saved||receipt.run_id!==store.runId||receipt.job_id!==jobId||receipt.provider?.id!=='image2project.external_integrated_quality'||receipt.provider.transport!=='file_exchange'||receipt.status!=='SUCCEEDED'||receipt.schema_version!=='i2p-provider-result/1.0'||!digest(receipt.input_revision_sha256))throw Error('successful integrated quality receipt required');
 async function artifact(id,items,max){
  const matches=items.filter(a=>a.id===id),file=path.join(dir,id),expected=path.relative(store.root,file).split(path.sep).join('/');
  if(matches.length!==1||matches[0].path!==expected||!digest(matches[0].sha256))throw Error('quality job artifact binding mismatch');
  const raw=await readRegular(store.root,file,max);if(sha(raw)!==matches[0].sha256)throw Error('quality job artifact changed');return raw;
 }
 const report=await artifact(REPORT,receipt.outputs,16*1024*1024),source=await artifact(SOURCE,receipt.inputs,1024*1024),request=JSON.parse(await artifact(REQUEST,receipt.inputs,8*1024*1024));
 if(request.run_id!==store.runId||request.revision_sha256!==receipt.input_revision_sha256||request.external_intake?.artifact_type!==QUALITY_TYPE||request.external_intake.source_sha256!==sha(source))throw Error('quality request binding mismatch');
 checkReinspectionBinding(request.external_intake,QUALITY_TYPE);
 return {receipt,report,source,binding:{job_id:jobId,revision_sha256:receipt.input_revision_sha256,receipt_sha256:receiptSha,report_sha256:sha(report),source_sha256:sha(source),reinspection:request.external_intake.quality_reinspection??null}};
}
async function verifiedSnapshot(store,jobId,config,signal,currentRequired){
 const result=await providerResult(store,jobId,config,signal);
 if(!result.integrity_ok||result.receipt?.status!=='SUCCEEDED'||(currentRequired&&!result.usable_as_draft))throw Error('inspection receipt not verified for required revision');
 const files=await jobFiles(store,jobId);
 if(!same(files.receipt,result.receipt))throw Error('inspection receipt changed during verification');
 const r=JSON.parse(files.report);
 if(r.artifact_type!==QUALITY_TYPE||r.authority!=='ENGINEERING_DRAFT'||r.production_release!=='NONE')throw Error('invalid integrated quality report');
 const report={...pick(r,['revision_sha256','source_sha256','specimen_set_id','inspection_status','declared_design_fit_status']),
  parts:Object.fromEntries(Object.entries(r.parts).map(([k,v])=>[k,pick(v,['status','surface_status','datum_registration_status'])])),
  holes:Object.fromEntries(Object.entries(r.holes).map(([k,v])=>[k,pick(v,['part_id','form_status','base_axis_status'])])),
  connectors:Object.fromEntries(Object.entries(r.connectors).map(([k,v])=>[k,pick(v,['part_ids','status'])]))};
 return runApplication('quality_snapshot',{binding:files.binding,report,evidence_text:files.source.toString('utf8')},{...store.domainOptions,signal});
}
async function checkPrior(store,c,config,signal){
 // Recheck archived binding hashes for every prior inspection and recompute the latest report.
 for(const {event} of c.events){if(event.snapshot){const f=await jobFiles(store,event.snapshot.job_id);if(!same(f.binding,pick(event.snapshot,Object.keys(f.binding))))throw Error('historical inspection binding changed')}}
 const latest=await verifiedSnapshot(store,c.state.latest.job_id,config,signal,false);
 if(!same(latest,c.state.latest))throw Error('quality snapshot differs from recomputed inspection');
}
async function executionRecord(store,c,record,signal){
 exact(record,['actor','source_locator','detail','completed']);
 const rev=await store.head(),old=c.state.latest.revision_sha256;let transition=null;
 const current=await store.current(rev);
 if(c.state.action?.kind==='DESIGN_CHANGE'&&record.completed===true){
  if(rev===old)throw Error('save a changed reviewed Product IR before recording completed design correction');
  const oldRevision=await store.load(old),head=await runApplication('revision_head',{root:store.root,run_id:store.runId},{...store.domainOptions,signal});
  const history=await runApplication('revision_history',{root:store.root,run_id:store.runId,head,limit:1},{...store.domainOptions,signal});
  const link=history.transitions[0];
  if(head.revision_sha256!==rev||link?.from_revision!==old||link?.to_revision!==rev||link.transition_sha256!==head.transition_sha256||same(oldRevision.doc.product_ir,current.doc.product_ir)||!same(oldRevision.doc.source_binding,current.doc.source_binding))throw Error('design correction requires an actual direct reviewed successor with unchanged source identity');
  transition=link.transition_sha256;
 }else if(rev!==old)throw Error('non-design correction requires unchanged reviewed revision');
 return {...record,revision_sha256:rev,transition_sha256:transition};
}
function result(store,id,c,current){return {ok:true,run_id:store.runId,case_id:id,quality_case_sha256:c.record_sha256,current_revision:current,state:c.state,
 history:c.events.map(({sha256,event})=>({sha256,kind:event.kind,...(event.snapshot?{job_id:event.snapshot.job_id,revision_sha256:event.snapshot.revision_sha256,inspection_status:event.snapshot.inspection_status,findings:event.snapshot.findings}:{}),...(event.action?{action:event.action}:{}),...(event.execution?{execution:event.execution}:{})})),production_release:'NONE'}}
export async function qualityControl(store,args,config,signal){
 const op=args.operation;const expected={open:['run_id','operation','job_id'],get:['run_id','operation','case_id'],review:['run_id','operation','case_id','expected_case_sha256','action'],record_execution:['run_id','operation','case_id','expected_case_sha256','execution'],reinspect:['run_id','operation','case_id','expected_case_sha256','job_id']}[op];
 if(!expected)throw Error('unsupported quality operation');exact(args,expected);
 const id=op==='open'?args.job_id:args.case_id;if(!uuid(id))throw Error('invalid quality case id');
 return store.locked(async()=>{
  if(op==='open'){
   const snapshot=await verifiedSnapshot(store,args.job_id,config,signal,true);
   return result(store,id,await appendCase(store,id,null,{kind:'OPEN',snapshot},signal),true);
  }
  const prior=await readCase(store,id,signal);await checkPrior(store,prior,config,signal);
  if(op==='get'){
   let current=true;try{await store.current(prior.state.revision_sha256)}catch{current=false}
   return result(store,id,prior,current);
  }
  if(!digest(args.expected_case_sha256)||args.expected_case_sha256!==prior.record_sha256)throw Error('quality case HEAD changed; read case before retry');
  let event;
  if(op==='review')event={kind:'REVIEW',action:args.action};
  if(op==='record_execution')event={kind:'EXECUTION',execution:await executionRecord(store,prior,args.execution,signal)};
  if(op==='reinspect'){
   if(prior.state.phase!=='AWAITING_REINSPECTION')throw Error('completed action required');
   event={kind:'REINSPECT',snapshot:await verifiedSnapshot(store,args.job_id,config,signal,true)};
  }
  return result(store,id,await appendCase(store,id,prior,event,signal),true);
 });
}
