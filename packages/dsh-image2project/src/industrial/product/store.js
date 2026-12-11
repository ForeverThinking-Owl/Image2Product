// Versioned engineering data. Only the first cabinet profile is implemented.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {runDirOf} from '../../paths.js';
import {sniffImage,MAX_IMAGE_BYTES} from '../../image.js';
import {classify} from '../../scope.js';
import {executeAlgorithm} from '../math/registry.js';
import {executePreferredAlgorithm} from '../math/native-execution.js';

import {designCompletionRecord} from './design-completion.js';
import {parameterSourceRecord} from './parameter-sources.js';
import {readShapeEvidence,buildShapeBinding,verifyHistoricalShapeBinding} from './shape-reference.js';
import {normalizeHostAnnotations} from './host-annotations.js';
import {checkReferenceRectification} from '../math/geometry/reference-rectification-check.js';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function canonical(v){
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 if(v===undefined||(typeof v==='number'&&!Number.isFinite(v)))throw Error('non-JSON value');
 return JSON.stringify(v);
}
export const bytes=v=>Buffer.from(canonical(v)+'\n','utf8');
function inside(root,file){const r=path.relative(root,file);return !!r&&!r.startsWith('..')&&!path.isAbsolute(r)}
export async function safeDir(root,dir){
 if(!inside(root,dir))throw Error('directory escapes run');
 let current=root;
 for(const name of path.relative(root,dir).split(path.sep)){
  current=path.join(current,name);await fs.mkdir(current).catch(e=>{if(e.code!=='EEXIST')throw e});
  const st=await fs.lstat(current);if(!st.isDirectory()||st.isSymbolicLink())throw Error('unsafe directory '+name);
 }
 return dir;
}
export async function readRegular(root,file,max=64*1024*1024){
 const real=await fs.realpath(file),st=await fs.lstat(file);
 if(!inside(root,real)||!st.isFile()||st.isSymbolicLink()||st.size>max)throw Error('unsafe/oversized file '+path.basename(file));
 return fs.readFile(file);
}
export async function atomic(file,data){
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{await fs.writeFile(tmp,data,{flag:'wx'});await fs.rename(tmp,file)}finally{await fs.rm(tmp,{force:true})}
}
export const intents=['replicate','redesign','new_design','concept'];
export function buildCabinetIR(parameters,name,intent,designProposals={},parameterSources={},computed=null,computedContacts=null){
 if(typeof name!=='string'||!name.trim()||name.length>500||!intents.includes(intent))throw Error('invalid product title/intent');
 const solved=computed??executeAlgorithm('furniture.open_cabinet',parameters);
 if(!solved.ok)throw Error(solved.error);
 const completion=designCompletionRecord(parameters,designProposals);
 const sourceRecord=parameterSourceRecord(parameters,parameterSources);
 const contacts=computedContacts??executeAlgorithm('geometry.face_contacts',{parts:solved.result.parts});
 if(!contacts.ok)throw Error(contacts.error);
 return {schema_version:'i2p-product/1.0',profile_id:solved.result.profile_id,
  product:{name,category:'panel_furniture',intent},
  parameters:Object.keys(parameters).sort().map(id=>({id,value:parameters[id],unit:id==='shelf_count'?'count':'mm',evidence:'USER_DEFINED_NOMINAL_TARGET',measured:false})),
  evidence:[{id:'user-nominal-targets',type:'USER_DEFINED',note:'Accepted design targets, not measurements inferred from a photo.'},{id:'derived',type:'ENGINEERED',note:'Deterministic registered geometry.'},{id:'unknown',type:'UNKNOWN',note:'Material, hardware, tolerances and production constraints are not yet established.'}],
  calculations:[{algorithm_id:solved.algorithm_id,version:solved.algorithm_version},{algorithm_id:contacts.algorithm_id,version:contacts.algorithm_version}],
  nominal_geometry:solved.result,assembly:contacts.result.contacts,
  unresolved:solved.result.engineering_blockers,...(completion?{design_completion:completion}:{}),...(sourceRecord?{parameter_research:sourceRecord}:{}),authority:'ENGINEERING_DRAFT',production_release:'NONE'};
}
export async function openProductStore({runsRoot,repoRoot,runId}){
 const declared=runDirOf(runsRoot,runId),root=await fs.realpath(declared),runs=await fs.realpath(runsRoot);
 if(path.dirname(root)!==runs||(await fs.lstat(declared)).isSymbolicLink())throw Error('invalid run root');
 const dir=path.join(root,'industrial'),revisions=path.join(dir,'revisions'),reviews=path.join(dir,'reviews'),references=path.join(dir,'references');
 async function manifest(){return JSON.parse(await readRegular(root,path.join(root,'manifest.json')))}
 async function source(){
  const m=await manifest();
  if(m.run_id!==runId||m.status?.historical_stress_sample)throw Error('invalid run identity or historical sample');
  async function verify(record,field){
   if(!record||!digest(record.sha256)||typeof record[field]!=='string')throw Error('missing source evidence '+field);
   const file=path.isAbsolute(record[field])?record[field]:path.resolve(repoRoot,record[field]);
   if(sha(await readRegular(root,file))!==record.sha256)throw Error('source hash mismatch '+field);
   return record.sha256;
  }
  const imageSha=await verify(m.input,'archived_path');
  let recognitionSha=null;
  if(m.recognition?.file){
   recognitionSha=await verify(m.recognition,'file');
   const recFile=path.isAbsolute(m.recognition.file)?m.recognition.file:path.resolve(repoRoot,m.recognition.file);
   const recBytes=await readRegular(root,recFile),rec=JSON.parse(recBytes);
   if(sha(recBytes)!==recognitionSha||rec.run_id!==runId||rec.source?.sha256!==imageSha)throw Error('recognition identity or image binding mismatch');
  }
  return {image_sha256:imageSha,recognition_sha256:recognitionSha,selection_sha256:sha(bytes({selection:m.object_selection??null,mode:m.mode_choice??null})),title:String(m.title??runId)};
 }
 async function loadShapeReference(request,binding,options){return readShapeEvidence({root,runsRoot,repoRoot,runId},request,binding,options)}
 async function referenceImage(binding){
  const m=await manifest(),record=m.input;
  if(!record||typeof record.archived_path!=='string')throw Error('missing archived image');
  const file=path.isAbsolute(record.archived_path)?record.archived_path:path.resolve(repoRoot,record.archived_path);
  const data=await readRegular(root,file,MAX_IMAGE_BYTES);
  if(sha(data)!==binding.image_sha256)throw Error('reference image hash mismatch');
  const info=sniffImage(data);
  if(!info||!Number.isInteger(info.width)||!Number.isInteger(info.height)||info.width<16||info.height<16)throw Error('unsupported or too small reference raster');
  return {data,info};
 }
 async function referenceSubject(binding,subjectId){
  if(!binding.recognition_sha256)throw Error('RECOGNITION_REQUIRED: recognize the archived reference first');
  if(typeof subjectId!=='string'||!subjectId.trim()||subjectId.length>128)throw Error('explicit recognized subject_id required');
  const m=await manifest(),recFile=m.recognition?.file;
  if(typeof recFile!=='string')throw Error('recognition missing');
  const file=path.isAbsolute(recFile)?recFile:path.resolve(repoRoot,recFile),data=await readRegular(root,file);
  if(sha(data)!==binding.recognition_sha256)throw Error('recognition hash mismatch');
  const doc=JSON.parse(data);
  if(doc.run_id!==runId||doc.source?.sha256!==binding.image_sha256)throw Error('recognition identity mismatch');
  const subjects=doc.subjects??[];
  if(!Array.isArray(subjects)||subjects.filter(s=>String(s.id)===subjectId).length!==1)throw Error('subject_id not found uniquely in recognition');
  const selection=m.object_selection?.subject_ids??[];
  if(selection.length){if(selection.length!==1||String(selection[0])!==subjectId)throw Error('reference subject differs from selected target')}
  else if(subjects.length!==1)throw Error('multiple recognized subjects: first obtain user selection and record it with i2p_confirm');
  const scope=classify(doc,[subjectId]);
  if(!['ACCEPT','ACCEPT_WITH_CROP'].includes(scope.status))throw Error('recognized subject is outside admitted artificial objects: '+scope.reason);
  return subjects.find(s=>String(s.id)===subjectId);
 }
 function calculateReference(input){
  const r=executeAlgorithm('furniture.open_cabinet_reference_fit',input);
  if(!r.ok)throw Error(r.error);
  return {algorithm_id:r.algorithm_id,algorithm_version:r.algorithm_version,analysis:r.result};
 }
 async function analyzeReference({subject_id,observation,known_parameters={},annotation_context},{signal}={}){
  return locked(async()=>{
   const binding=await source(),subject=await referenceSubject(binding,subject_id);
   const {info}=await referenceImage(binding);
   const input={image_width_px:info.width,image_height_px:info.height,observation,known_parameters};
   const context=normalizeHostAnnotations(annotation_context,binding,info);
   const calculation=calculateReference(input);
   const rectification_checks=await checkReferenceRectification(input,calculation.analysis,{signal});
   if(canonical(await source())!==canonical(binding))throw Error('reference source changed during calculation');
   const doc={schema_version:'i2p-reference-analysis/1.0',run_id:runId,subject_id,source_binding:binding,input,...calculation,annotation_authority:'HOST_OR_USER_ANNOTATIONS_NOT_AUTOMATIC_DETECTION',...(context?{annotation_context:context}:{}),rectification_checks};
   const payload=bytes(doc),id=sha(payload);
   await safeDir(root,references);
   const file=path.join(references,id+'.json');
   try{await fs.writeFile(file,payload,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(root,file))!==id)throw Error('reference evidence file changed')}
   const check=calculation.analysis.status==='CANDIDATE_NEEDS_CONFIRMATION'?await executePreferredAlgorithm('furniture.open_cabinet_preflight',{parameters:calculation.analysis.candidate_parameters},{signal}):null;
   if(check&&!check.ok)return {ok:false,error:'CABINET_PREFLIGHT_BLOCKED',detail:check.error,reference_sha256:id,production_release:'NONE'};
   const preflight=check?.result??null;
   return {ok:true,run_id:runId,reference_sha256:id,source_binding_sha256:sha(bytes(binding)),subject:{id:subject_id,name:subject.name??null,category:subject.category??null},analysis:calculation.analysis,annotation_context:context,rectification_checks,preflight,preflight_backend:check?.execution_backend??null,file,next_action:calculation.analysis.status==='CANDIDATE_NEEDS_CONFIRMATION'?'REVIEW_REFERENCE_AND_SOLVE_PARAMETERS':'OBTAIN_PROFILE_EVIDENCE_OR_REPORT_UNSUPPORTED',production_release:'NONE'};
  });
 }
 async function loadReference(id,binding){
  if(!digest(id))throw Error('invalid reference_sha256');
  const file=path.join(references,id+'.json'),payload=await readRegular(root,file);
  if(sha(payload)!==id)throw Error('reference analysis hash mismatch');
  const doc=JSON.parse(payload);
  if(doc.schema_version!=='i2p-reference-analysis/1.0'||doc.run_id!==runId||canonical(doc.source_binding)!==canonical(binding))throw Error('reference analysis does not belong to current image/recognition/selection');
  await referenceSubject(binding,doc.subject_id);
  const {info}=await referenceImage(binding);
  if(doc.input.image_width_px!==info.width||doc.input.image_height_px!==info.height)throw Error('reference raster dimensions changed');
  if(doc.annotation_context!==undefined)normalizeHostAnnotations(doc.annotation_context,binding,info);
  const recomputed=calculateReference(doc.input);
  if(recomputed.algorithm_id!==doc.algorithm_id||recomputed.algorithm_version!==doc.algorithm_version||canonical(recomputed.analysis)!==canonical(doc.analysis))throw Error('reference calculation changed; regenerate with the current registered algorithm');
  return {...doc,reference_sha256:id,file};
 }
 async function headRecord(){
  try{const h=JSON.parse(await readRegular(root,path.join(dir,'HEAD.json')));if(!digest(h.revision_sha256)||h.transition_sha256!==undefined&&!digest(h.transition_sha256))throw Error('invalid Product IR HEAD');return h}
  catch(e){if(e.code==='ENOENT')return null;throw e}
 }
 async function head(){return (await headRecord())?.revision_sha256??null}
 async function locked(fn){
  await safeDir(root,dir);
  const file=path.join(dir,'.product.lock');let lock;
  try{lock=await fs.open(file,'wx')}catch(e){if(e.code==='EEXIST')throw Error('industrial run busy or interrupted; inspect before clearing lock');throw e}
  try{return await fn()}finally{await lock.close();await fs.rm(file,{force:true})}
 }
 async function load(rev){
  if(!digest(rev))throw Error('invalid revision SHA256');
  const file=path.join(revisions,rev+'.json'),data=await readRegular(root,file);
  if(sha(data)!==rev)throw Error('Product IR hash mismatch');
  const doc=JSON.parse(data);
  if(doc.run_id!==runId||doc.schema_version!=='i2p-product-revision/1.0')throw Error('invalid revision identity');
  const ir=doc.product_ir,rebuilt=buildCabinetIR(ir.nominal_geometry.nominal_inputs,ir.product.name,ir.product.intent,ir.design_completion?.proposals??{},ir.parameter_research?.sources??{});
  if(canonical(ir)!==canonical(rebuilt))throw Error('Product IR geometry differs from current registered algorithms; regenerate revision');
  if(doc.shape_binding){
   const shape=await loadShapeReference(doc.shape_binding.request,doc.source_binding,{current:false});
   await verifyHistoricalShapeBinding(shape,ir.nominal_geometry.nominal_inputs,doc.shape_binding);
  }
  return {doc,file,revision:rev};
 }
 async function review(rev){
  const h=await headRecord();
  let r;
  if(h?.revision_sha256===rev&&h.transition_sha256){
   const data=await readRegular(root,path.join(dir,'history',h.transition_sha256+'.json'));
   if(sha(data)!==h.transition_sha256)throw Error('revision transition hash mismatch');
   const transition=JSON.parse(data);
   if(transition.run_id!==runId||transition.to_revision!==rev)throw Error('revision transition identity mismatch');
   r=transition.review;
  }else r=JSON.parse(await readRegular(root,path.join(reviews,rev+'.json')));
  if(r.run_id!==runId||r.revision_sha256!==rev||r.confirmed!==true||typeof r.user_answer!=='string'||!r.user_answer.trim()||r.scope!=='NOMINAL_DESIGN_ONLY')throw Error('invalid user review');
  return r;
 }
 async function current(rev){
  if(await head()!==rev)throw Error('Product IR revision is not current');
  const loaded=await load(rev),binding=await source();
  if(canonical(binding)!==canonical(loaded.doc.source_binding))throw Error('source changed; review a new Product IR revision');
  if(['replicate','redesign'].includes(loaded.doc.product_ir.product.intent)&&!binding.recognition_sha256)throw Error('RECOGNITION_REQUIRED: archive and recognize the reference product before software execution');
  if(loaded.doc.reference_binding)await loadReference(loaded.doc.reference_binding.reference_sha256,binding);
  if(loaded.doc.shape_binding)await loadShapeReference(loaded.doc.shape_binding.request,binding);
  return {...loaded,review:await review(rev)};
 }
 async function save(args,{signal}={}){
  return locked(async()=>{
   const {expected_revision,source_binding_sha256,parameters,intent,approval,reference_sha256,shape_reference,design_proposals={},parameter_sources={}}=args;
   if(expected_revision!==null&&!digest(expected_revision))throw Error('expected_revision must be null or SHA256');
   const previous=await headRecord();
   if((previous?.revision_sha256??null)!==expected_revision)throw Error('HEAD changed; regenerate parameter form');
   const binding=await source();
   if(sha(bytes(binding))!==source_binding_sha256)throw Error('source changed; regenerate parameter form');
   if(approval?.confirmed!==true||typeof approval.user_answer!=='string'||!approval.user_answer.trim()||approval.user_answer.length>4000)throw Error('explicit user confirmation of nominal targets required');
   if(['replicate','redesign'].includes(intent)&&!binding.recognition_sha256)return {ok:false,error:'RECOGNITION_REQUIRED',next_action:'RECOGNIZE_REFERENCE_PRODUCT',expected_revision,source_binding_sha256};
   const check=await executePreferredAlgorithm('furniture.open_cabinet_preflight',{parameters},{signal});
   if(!check.ok)return {ok:false,error:'CABINET_PREFLIGHT_BLOCKED',detail:check.error,expected_revision,source_binding_sha256,parameters,design_proposals,parameter_sources,reference_sha256:reference_sha256??null,production_release:'NONE'};
   const preflight=check.result;
   if(preflight.state!=='MATH_SOLVED')return {ok:false,error:'CABINET_PARAMETERS_NOT_SOLVED',preflight,expected_revision,source_binding_sha256,parameters,design_proposals,parameter_sources,reference_sha256:reference_sha256??null,production_release:'NONE'};
   let referenceBinding=null;
   if(reference_sha256!==undefined&&reference_sha256!==null){
    const ref=await loadReference(reference_sha256,binding);
    if(ref.analysis.status!=='CANDIDATE_NEEDS_CONFIRMATION')return {ok:false,error:'CABINET_REFERENCE_NOT_MATCHED',reference_sha256,analysis:ref.analysis,production_release:'NONE'};
    const suggested=ref.analysis.suggestions;
    referenceBinding={reference_sha256,subject_id:ref.subject_id,algorithm_id:ref.algorithm_id,algorithm_version:ref.algorithm_version,scope:'PHOTO_REFERENCE_NOT_MEASUREMENT',
     parameters:Object.keys(parameters).sort().map(id=>({id,authority:'USER_CONFIRMED_NOMINAL_TARGET',initial_reference_suggestion:Object.hasOwn(suggested,id)?suggested[id]:null,initial_suggestion_adopted:Object.hasOwn(suggested,id)&&parameters[id]===suggested[id]}))};
   }
   const shapeBinding=shape_reference?await buildShapeBinding(await loadShapeReference(shape_reference,binding),parameters,{signal}):null;
   const computed=await executePreferredAlgorithm('furniture.open_cabinet',parameters,{signal});
   if(!computed.ok)return {ok:false,error:'CABINET_COMPUTE_BLOCKED',detail:computed.error,preflight,expected_revision,source_binding_sha256,parameters,production_release:'NONE'};
   const contacts=await executePreferredAlgorithm('geometry.face_contacts',{parts:computed.result.parts},{signal});
   if(!contacts.ok)return {ok:false,error:'CABINET_CONTACT_CHECK_BLOCKED',detail:contacts.error,expected_revision,source_binding_sha256,parameters,design_proposals,parameter_sources,reference_sha256:reference_sha256??null,production_release:'NONE'};
   const ir=buildCabinetIR(parameters,binding.title,intent,design_proposals,parameter_sources,computed,contacts);
   const calculation_backends={preflight:check.execution_backend,geometry:computed.execution_backend,contacts:contacts.execution_backend};
   const doc={schema_version:'i2p-product-revision/1.0',run_id:runId,source_binding:binding,product_ir:ir,calculation_backend:computed.execution_backend,calculation_backends,...(referenceBinding?{reference_binding:referenceBinding}:{}),...(shapeBinding?{shape_binding:shapeBinding}:{})};
   const payload=bytes(doc),revision=sha(payload),file=path.join(revisions,revision+'.json');
   await safeDir(root,revisions);await safeDir(root,reviews);
   try{await fs.writeFile(file,payload,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(root,file))!==revision)throw Error('revision file changed')}
   const reviewed={run_id:runId,revision_sha256:revision,confirmed:true,user_answer:approval.user_answer,reviewed_at:new Date().toISOString(),scope:'NOMINAL_DESIGN_ONLY'};
   const history=await safeDir(root,path.join(dir,'history'));
   const transition={schema_version:'i2p-revision-transition/1.0',run_id:runId,from_revision:previous?.revision_sha256??null,to_revision:revision,previous_transition_sha256:previous?.transition_sha256??null,review:reviewed};
   const transitionBytes=bytes(transition),transitionSha=sha(transitionBytes),transitionFile=path.join(history,transitionSha+'.json');
   try{await fs.writeFile(transitionFile,transitionBytes,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(root,transitionFile))!==transitionSha)throw Error('history record changed')}
   await atomic(path.join(reviews,revision+'.json'),bytes(reviewed));
   await atomic(path.join(dir,'HEAD.json'),bytes({revision_sha256:revision,transition_sha256:transitionSha}));
   return {ok:true,revision_sha256:revision,parent_revision_sha256:previous?.revision_sha256??null,transition_sha256:transitionSha,product_ir:ir,calculation_backend:computed.execution_backend,calculation_backends,reference_binding:referenceBinding,shape_binding:shapeBinding,file,production_release:'NONE'};
  });
 }
 async function get(){
  const binding=await source(),headState=await headRecord(),rev=headState?.revision_sha256??null,base={ok:true,run_id:runId,head_revision:rev,head_transition_sha256:headState?.transition_sha256??null,source_binding:binding,source_binding_sha256:sha(bytes(binding))};
  if(!rev)return {...base,status:'EMPTY'};
  const loaded=await load(rev),matches=canonical(binding)===canonical(loaded.doc.source_binding);
  const needsRecognition=['replicate','redesign'].includes(loaded.doc.product_ir.product.intent)&&!binding.recognition_sha256;
  if(matches&&loaded.doc.reference_binding)await loadReference(loaded.doc.reference_binding.reference_sha256,binding);
  return {...base,status:!matches?'STALE_SOURCE':needsRecognition?'NEEDS_RECOGNITION':'CURRENT',product_ir:loaded.doc.product_ir,calculation_backend:loaded.doc.calculation_backend??null,calculation_backends:loaded.doc.calculation_backends??null,reference_binding:loaded.doc.reference_binding??null,shape_binding:loaded.doc.shape_binding??null,review:await review(rev),file:loaded.file,production_release:'NONE'};
 }
 return {root,dir,runId,source,head,locked,load,current,save,get,analyzeReference,loadReference,referenceImage,loadShapeReference};
}
