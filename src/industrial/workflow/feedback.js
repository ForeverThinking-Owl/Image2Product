// Content-addressed, revision-bound feedback. No automatic revision edits, releases or paid retry.
import fs from 'node:fs/promises';
import path from 'node:path';
import {bytes,sha,digest,safeDir,readRegular} from '../product/store.js';
import {providerResult} from '../gateway/index.js';
import {planIteration} from './iteration-policy.js';

export async function recordIterationFeedback(store,args,config,signal){
 const {revision_sha256,job_id,source_stage,feedback_kind,channel,detail}=args;
 if(!digest(revision_sha256))throw Error('valid revision_sha256 required');
 const plan=await planIteration({source_stage,feedback_kind,channel,detail},store.domainOptions);
 return store.locked(async()=>{
  const revision=await store.load(revision_sha256),currentHead=await store.head();
  let current=false,currentError=null;
  try{await store.current(revision_sha256);current=true}catch(e){currentError=String(e.message||e)}
  let jobBinding=null;
  if(job_id!==undefined&&job_id!==null){
   const result=await providerResult(store,job_id,config,signal);
   if(result.receipt.input_revision_sha256!==revision_sha256)throw Error('feedback job/revision mismatch');
   jobBinding={job_id,provider_id:result.receipt.provider.id,job_status:result.receipt.status,integrity_ok:result.integrity_ok};
  }
  const doc={schema_version:'i2p-iteration-feedback/1.0',run_id:store.runId,revision_sha256,source_binding:revision.doc.source_binding,job_binding:jobBinding,
    plan,feedback_authority:'HOST_REPORTED_USER_OR_ENGINEERING_FEEDBACK_NOT_VERIFIED',created_at:new Date().toISOString()};
  const payload=bytes(doc),id=sha(payload),dir=await safeDir(store.root,path.join(store.dir,'feedback')),file=path.join(dir,id+'.json');
  try{await fs.writeFile(file,payload,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(store.root,file))!==id)throw Error('feedback integrity mismatch')}
  return {ok:true,feedback_sha256:id,feedback_file:file,record:doc,current_revision:current,current_error:currentError,head_revision:currentHead,
    apply_status:current?'RECORDED_REVIEW_REQUIRED':'HISTORICAL_FEEDBACK_REBASE_REQUIRED',
    note:'Feedback does not edit HEAD, approve a candidate or certify a delivery. Follow the route after reviewing current evidence. The nominal cabinet adapter generates all three draft channels together; the explicit machined STEP mode generates engineering drafts only. Recheck identifies affected channels, not a promise of arbitrary selective regeneration.',
    production_release:'NONE'};
 });
}
