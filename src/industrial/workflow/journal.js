// Append-only project trace. Start and finish are separate; missing finish is unknown.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {runDirOf} from '../../paths.js';
import {PLUGIN_VERSION} from '../../manifest.js';
import {bytes,sha,digest,safeDir,readRegular} from '../product/store.js';
import {runApplication} from '../python-domain.js';
const STAGES=new Map();
for(const [stage,names] of Object.entries({
 RECOGNIZE:['create_project','save_recognition','confirm'],
 SOLVE:['furniture_reference','furniture_parameters','furniture_save','calculate','set_size','build_prompt','prompt_card'],
 PROFESSIONAL_EXECUTION:['design_run','topology_cad','surface_cad','component_cad','structure_cad','structure_process','provider_probe','provider_execute','external_artifact_import','tripo_balance','tripo_submit','tripo_status','render_views','lock_model','fallback_model','connections_refresh'],
 DELIVER:['structure_package','provider_result','web_deliverable','print_deliverable','engineering_deliverable','build_pattern'],
 CONNECT_HARDWARE:['hardware_check'],FEEDBACK:['design_correct','design_remember','iteration_feedback','quality_control']
}))for(const n of names)STAGES.set('i2p_'+n,stage);
export const tracedStage=name=>STAGES.get(name)??null;
const hashJSON=v=>createHash('sha256').update(JSON.stringify(v)??'null').digest('hex');
const rel=(root,file)=>path.relative(root,file).split(path.sep).join('/');
async function projectRoot(runsRoot,runId){
 const declared=runDirOf(runsRoot,runId),root=await fs.realpath(declared),runs=await fs.realpath(runsRoot);
 if(path.dirname(root)!==runs||(await fs.lstat(declared)).isSymbolicLink())throw Error('unsafe project root');
 const m=JSON.parse(await readRegular(root,path.join(root,'manifest.json')));
 if(m.run_id!==runId)throw Error('project identity mismatch');
 return root;
}
async function readMaybe(root,file){try{return await readRegular(root,file)}catch(e){if(e.code==='ENOENT')return null;throw e}}
async function state(root){
 const m=await readRegular(root,path.join(root,'manifest.json')),manifest=JSON.parse(m);
 const h=await readMaybe(root,path.join(root,'industrial','HEAD.json')),head=h?JSON.parse(h):null;
 if(head&&!digest(head.revision_sha256))throw Error('invalid HEAD');
 return {manifest_sha256:sha(m),revision_sha256:head?.revision_sha256??null,transition_sha256:head?.transition_sha256??null,image_sha256:manifest.input?.sha256??null,recognition_sha256:manifest.recognition?.sha256??null};
}
// Restrict duplicated data to engineering inputs and identifiers. No API keys,
// raw provider payloads, signed download URLs, or full conversation transcripts.
const inputKeys=['reviewed_feedback_sha256','remember','search_sha256','reviewed_plan_sha256','stop_after','target_id','run_id','profile_id','revision_sha256','expected_revision','reference_sha256','source_binding_sha256','algorithm_id','parameters','known_parameters','suggestions','design_proposals','parameter_sources','shape_reference','intent','provider_id','capability_id','provider_kind','artifact_type','source_sha256','drawing_sha256','cad_mode','motion_scenario','print_scale','source_units','job_id','case_id','expected_case_sha256','operation','source_stage','feedback_kind','channel','subject_id','subject_ids','mode','variant','purpose','inspect_proportions','target_mm','axis','seam_mm','online'];
const outputKeys=['cad_status','capture_status','case_sha256','plan_sha256','next_step','failed_step','revision_sha256','parent_revision_sha256','transition_sha256','reference_sha256','feedback_sha256','case_id','quality_case_sha256','algorithm_id','algorithm_version','execution_backend','calculation_backend','calculation_backends','preflight_backend','state','status','preflight','current_revision','integrity_ok','usable_as_draft','available','version','provider_id','snapshot_sha256','delivery_index','purpose','preview_id','receipt_sha256','study_id','study_sha256','package_id','package_sha256','topology_id','topology_sha256','surface_id','surface_sha256','component_id','component_sha256','manufacturing_status','model_sha256','proportions','shape_fit','shape_binding','production_release'];
function inputSummary(name,args){
 const selected=Object.fromEntries(inputKeys.filter(k=>Object.hasOwn(args,k)).map(k=>[k,args[k]]));
 if(name==='i2p_calculate')selected.inputs=args.inputs;
 return {sha256:hashJSON(args),selected,approval_present:args.approval?.confirmed===true||args.action?.approval?.confirmed===true};
}
function outputSummary(name,result){
 const r=result&&typeof result==='object'?result:{};
 const selected=Object.fromEntries(outputKeys.filter(k=>Object.hasOwn(r,k)).map(k=>[k,r[k]]));
 if(name==='i2p_calculate'&&r.ok===true)selected.calculation=r.result;
 if(r.receipt)selected.job={job_id:r.receipt.job_id,provider:r.receipt.provider,status:r.receipt.status,output_count:r.receipt.outputs?.length??0};
 if(name==='i2p_quality_control'&&r.state)selected.quality_case={phase:r.state.phase,cycle:r.state.cycle,revision_sha256:r.state.revision_sha256};
 if(r.record?.plan)selected.feedback_route={return_to:r.record.plan.return_to,recheck:r.record.plan.recheck};
 return {sha256:hashJSON(result),ok:r.ok!==false,selected,error_present:!!(r.error||r.errors)};
}
async function begin(root,runId,name,args,startedAt,before){
 const dir=await safeDir(root,path.join(root,'industrial','pipeline','events')),id=randomUUID(),folder=path.join(dir,id);
 await fs.mkdir(folder);
 const data=bytes({schema_version:'i2p-pipeline-event/1.0',event_id:id,run_id:runId,plugin_version:PLUGIN_VERSION,stage:tracedStage(name),tool:name,started_at:startedAt,before,request:inputSummary(name,args)});
 await fs.writeFile(path.join(folder,'start.json'),data,{flag:'wx'});
 return {root,id,folder,startSha:sha(data)};
}
async function finish(trace,name,result,error){
 const {root,id,folder,startSha}=trace;
 let after=null;try{after=await state(root)}catch{}
 const data=bytes({schema_version:'i2p-pipeline-finish/1.0',event_id:id,start_sha256:startSha,finished_at:new Date().toISOString(),after,status:error?'THREW':result?.ok===false?'FAILED_OR_BLOCKED':'RETURNED',result:error?{error_type:String(error.name??'Error')}:outputSummary(name,result)});
 await fs.writeFile(path.join(folder,'finish.json'),data,{flag:'wx'});
 return {event_id:id,event_dir:rel(root,folder)};
}
export async function traceToolCall({name,args,exec,resolveEnv,execute}){
 if(!tracedStage(name)||(!args?.run_id&&name!=='i2p_create_project'))return execute(args,exec);
 const env=await resolveEnv(exec),startedAt=new Date().toISOString();
 let trace=null,result;
 if(name!=='i2p_create_project'){
  const root=await projectRoot(env.runsRoot,args.run_id);
  trace=await begin(root,args.run_id,name,args,startedAt,await state(root));
 }
 try{result=await execute(args,exec)}
 catch(error){if(trace){try{await finish(trace,name,null,error)}catch{}}throw error}
 if(!trace&&name==='i2p_create_project'&&result?.ok&&result.run_id){
  try{const root=await projectRoot(env.runsRoot,result.run_id);trace=await begin(root,result.run_id,name,args,startedAt,null)}
  catch{return {...result,pipeline_warning:'Project created but trace missing; inspect manifest before retry.'}}
 }
 if(!trace)return result;
 try{return {...result,pipeline_event:await finish(trace,name,result,null)}}
 catch{return {...result,pipeline_warning:'Operation returned but finish record failed. Inspect original records; do not automatically repeat paid calls.',pipeline_event:{event_id:trace.id,event_dir:rel(trace.root,trace.folder)}}}
}
export async function projectHistory(runsRoot,runId,{limit=50,pythonPath,signal}={}){
 if(!Number.isInteger(limit)||limit<1||limit>250)throw Error('limit must be 1..250');
 const root=await projectRoot(runsRoot,runId),current=await state(root),dir=path.join(root,'industrial','pipeline','events');
 const names=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e});
 const events=[];
 for(const id of names.filter(n=>/^[a-f0-9-]{36}$/.test(n))){
  const folder=path.join(dir,id);
  try{
   const s=await readRegular(root,path.join(folder,'start.json')),start=JSON.parse(s),f=await readMaybe(root,path.join(folder,'finish.json')),end=f?JSON.parse(f):null;
   if(start.event_id!==id||start.run_id!==runId||end&&(end.event_id!==id||end.start_sha256!==sha(s)))throw Error('event identity/hash mismatch');
   events.push({event_id:id,stage:start.stage,tool:start.tool,started_at:start.started_at,finished_at:end?.finished_at??null,status:end?.status??'UNKNOWN_OR_INTERRUPTED',before:start.before,after:end?.after??null,result:end?.result?.selected??null,record_dir:rel(root,folder)});
  }catch{events.push({event_id:id,status:'CORRUPT_OR_UNREADABLE',record_dir:rel(root,folder)})}
 }
 events.sort((a,b)=>String(b.started_at??'').localeCompare(String(a.started_at??''))||a.event_id.localeCompare(b.event_id));
 const head=current.revision_sha256?{revision_sha256:current.revision_sha256,...(current.transition_sha256?{transition_sha256:current.transition_sha256}:{})}:null;
 const {transitions,more_transitions}=head?await runApplication('revision_history',{root,run_id:runId,head,limit},{configured:pythonPath,signal}):{transitions:[],more_transitions:false};
 const dirs=['original','recognition','industrial/revisions','industrial/reviews','industrial/references','industrial/forms','industrial/shape-candidates','industrial/feedback','industrial/quality-control','industrial/history','industrial/jobs','industrial/pipeline/events','models','web','print','engineering','reports','logs','submissions','patterns'];
 const directories=[];
 for(const d of dirs)if(await fs.stat(path.join(root,d)).then(s=>s.isDirectory(),()=>false))directories.push(d);
 return {ok:true,run_id:runId,run_dir:root,current,total_events:events.length,events:events.slice(0,limit),transitions,more_transitions,directories,history_scope:'Project-bound tool calls since journal introduction; legacy files remain in place, no fabricated historical events.',production_release:'NONE'};
}
