// Versioned engineering data with immutable, profile-specific reconstruction.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {runDirOf} from '../../paths.js';
import {sniffImage,MAX_IMAGE_BYTES} from '../../image.js';
import {classify} from '../../scope.js';
import {executePreferredAlgorithm} from '../math/native-execution.js';

import {runApplication,runDomain} from '../python-domain.js';
import {shelfMedia} from './rotating-shelf.js';
import {profileForIR,shelf} from './historical-replay.js';
import {readShapeEvidence,verifyHistoricalShapeBinding} from './shape-reference.js';
import {normalizeHostAnnotations} from './host-annotations.js';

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
export async function openProductStore({runsRoot,repoRoot,runId,pythonPath,signal}){
 const domainOptions={configured:pythonPath,signal};
 const declared=runDirOf(runsRoot,runId),root=await fs.realpath(declared),runs=await fs.realpath(runsRoot);
 if(path.dirname(root)!==runs||(await fs.lstat(declared)).isSymbolicLink())throw Error('invalid run root');
 const dir=path.join(root,'industrial'),revisions=path.join(dir,'revisions'),references=path.join(dir,'references');
 const app=(operation,args={},options=domainOptions)=>runApplication(operation,{root,run_id:runId,...args},options);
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
 async function recognizedSource(binding){
  const m=await manifest(),recFile=m.recognition?.file;
  if(typeof recFile!=='string')throw Error('recognition missing');
  const file=path.isAbsolute(recFile)?recFile:path.resolve(repoRoot,recFile),data=await readRegular(root,file);
  if(sha(data)!==binding.recognition_sha256)throw Error('recognition hash mismatch');
  const doc=JSON.parse(data);
  if(doc.run_id!==runId||doc.source?.sha256!==binding.image_sha256)throw Error('recognition identity mismatch');
  const selection=m.object_selection?.subject_ids??[];
  if(!Array.isArray(selection)||!Array.isArray(doc.subjects))throw Error('invalid recognition scope');
  return {doc,subjects:doc.subjects,selection};
 }
 async function discoverySource(){
  const binding=await source(),{info}=await referenceImage(binding);
  const snapshot={run_id:runId,source_binding_sha256:sha(bytes(binding)),
   image_sha256:binding.image_sha256,width_px:info.width,height_px:info.height,
   recognition_sha256:binding.recognition_sha256,selection:[],subjects:[]};
  if(!binding.recognition_sha256)return snapshot;
  const {doc,subjects,selection}=await recognizedSource(binding);
  if(subjects.length>256||new Set(subjects.map(s=>s.id)).size!==subjects.length)
    throw Error('Invalid or oversized subject inventory');
  snapshot.selection=selection;
  snapshot.subjects=subjects.map(s=>({
    id:s.id,name:s.name,category:s.category,
    admitted:['ACCEPT','ACCEPT_WITH_CROP'].includes(classify(doc,[s.id]).status),
    ...(s.bbox_normalized?{bbox_normalized:s.bbox_normalized}:{})
  }));
  return snapshot;
 }
 async function referenceSubject(binding,subjectId){
  if(!binding.recognition_sha256)throw Error('RECOGNITION_REQUIRED: recognize the archived reference first');
  if(typeof subjectId!=='string'||!subjectId.trim()||subjectId.length>128)throw Error('explicit recognized subject_id required');
  const {doc,subjects,selection}=await recognizedSource(binding);
  if(subjects.filter(s=>String(s.id)===subjectId).length!==1)throw Error('subject_id not found uniquely in recognition');
  if(selection.length){if(selection.length!==1||String(selection[0])!==subjectId)throw Error('reference subject differs from selected target')}
  else if(subjects.length!==1)throw Error('multiple recognized subjects: first obtain user selection and record it with i2p_confirm');
  const scope=classify(doc,[subjectId]);
  if(!['ACCEPT','ACCEPT_WITH_CROP'].includes(scope.status))throw Error('recognized subject is outside admitted artificial objects: '+scope.reason);
  return subjects.find(s=>String(s.id)===subjectId);
 }
 async function calculateReference(profile,input,options=domainOptions){
  if(profile===shelf){
   const {observation,known_parameters}=input;
   const analysis=await runDomain('rotating_shelf_reference',{observation,known_parameters},options);
   return {algorithm_id:shelf.referenceAlgorithm,algorithm_version:'1.0',analysis};
  }
  if(!input.observation?.front_quad_px||!input.observation.features)throw Error('Cabinet front_quad_px and features required');
  const r=await executePreferredAlgorithm(profile.referenceAlgorithm,input,options);
  if(!r.ok)throw Error(r.error);
  return {algorithm_id:r.algorithm_id,algorithm_version:r.algorithm_version,analysis:r.result,
          ...(r.execution_backend?{execution_backend:r.execution_backend}:{})};
 }
 async function loadReference(id,binding,profile){
  if(!digest(id))throw Error('invalid reference_sha256');
  const file=path.join(references,id+'.json'),payload=await readRegular(root,file);
  if(sha(payload)!==id)throw Error('reference analysis hash mismatch');
  const doc=JSON.parse(payload);
  if(doc.schema_version!=='i2p-reference-analysis/1.0'||doc.run_id!==runId||canonical(doc.source_binding)!==canonical(binding))throw Error('reference analysis does not belong to current image/recognition/selection');
  await referenceSubject(binding,doc.subject_id);
  const {info}=await referenceImage(binding);
  if(doc.input.image_width_px!==info.width||doc.input.image_height_px!==info.height)throw Error('reference raster dimensions changed');
  if(doc.annotation_context!==undefined)await normalizeHostAnnotations(doc.annotation_context,binding,info,domainOptions);
  if(doc.algorithm_id!==profile.referenceAlgorithm)throw Error('Reference does not match furniture profile');
  const recomputed=await calculateReference(profile,doc.input);
  if(recomputed.algorithm_id!==doc.algorithm_id||recomputed.algorithm_version!==doc.algorithm_version||canonical(recomputed.analysis)!==canonical(doc.analysis))throw Error('reference calculation changed; regenerate with the current registered algorithm');
  if(profile===shelf){
   if(doc.profile_id!==profile.id)throw Error('Mismatched shelf profile');
   await shelfMedia(root,references,doc.motion_media,doc.analysis.observation.poses,false);
  }
  return {...doc,reference_sha256:id,file};
 }
 async function headRecord(){return app('revision_head')}
 async function head(){return (await headRecord())?.revision_sha256??null}
 async function locked(fn){
  await safeDir(root,dir);
  const file=path.join(dir,'.product.lock');let lock;
  try{lock=await fs.open(file,'wx')}catch(e){if(e.code==='EEXIST')throw Error('industrial run busy or interrupted; inspect before clearing lock');throw e}
  const lockToken=randomUUID();
  let bound=false;
  try{await lock.writeFile(lockToken,'utf8');bound=true;return await fn(lockToken)}
  finally{
   await lock.close();
   // Never remove a different owner's lock. A failed write leaves a lock for inspection.
   if(bound&&(await fs.readFile(file,'utf8').catch(()=>null))===lockToken)await fs.rm(file,{force:true});
  }
 }
 async function load(rev){
  if(!digest(rev))throw Error('invalid revision SHA256');
  const file=path.join(revisions,rev+'.json'),doc=await app('revision_read',{revision:rev});
  const ir=doc.product_ir,profile=profileForIR(ir);
  const rebuilt=await profile.build({
   parameters:ir.nominal_geometry.nominal_inputs,name:ir.product.name,intent:ir.product.intent,
   proposals:ir.design_completion?.proposals,sources:ir.parameter_research?.sources,plans:ir,motion_intent:ir.motion_intent
  },domainOptions);
  if(!rebuilt.ok)throw Error(rebuilt.detail);
  if(canonical(ir)!==canonical(rebuilt.ir))throw Error('Product IR geometry differs from current registered algorithms; regenerate revision');
  if(doc.shape_binding){
   const shape=await loadShapeReference(doc.shape_binding.request,doc.source_binding,{current:false});
   await verifyHistoricalShapeBinding(shape,ir.nominal_geometry.nominal_inputs,doc.shape_binding,domainOptions);
  }
  return {doc,file,revision:rev};
 }
 async function review(rev){return app('revision_review',{revision:rev})}
 async function current(rev){
  const record=await headRecord();
  if(record?.revision_sha256!==rev)throw Error('Product IR revision is not current');
  const loaded=await load(rev),binding=await source();
  if(canonical(binding)!==canonical(loaded.doc.source_binding))throw Error('source changed; review a new Product IR revision');
  if(['replicate','redesign'].includes(loaded.doc.product_ir.product.intent)&&!binding.recognition_sha256)throw Error('RECOGNITION_REQUIRED: archive and recognize the reference product before software execution');
  if(loaded.doc.reference_binding)await loadReference(loaded.doc.reference_binding.reference_sha256,binding,profileForIR(loaded.doc.product_ir));
  if(loaded.doc.shape_binding)await loadShapeReference(loaded.doc.shape_binding.request,binding);
  return {...loaded,review:await review(rev),transition_sha256:record.transition_sha256};
 }
 async function get(){
  const binding=await source(),headState=await headRecord(),rev=headState?.revision_sha256??null,base={ok:true,run_id:runId,head_revision:rev,head_transition_sha256:headState?.transition_sha256??null,source_binding:binding,source_binding_sha256:sha(bytes(binding))};
  if(!rev)return {...base,status:'EMPTY'};
  const loaded=await load(rev),matches=canonical(binding)===canonical(loaded.doc.source_binding);
  const needsRecognition=['replicate','redesign'].includes(loaded.doc.product_ir.product.intent)&&!binding.recognition_sha256;
  if(matches&&loaded.doc.reference_binding)await loadReference(loaded.doc.reference_binding.reference_sha256,binding,profileForIR(loaded.doc.product_ir));
  return {...base,status:!matches?'STALE_SOURCE':needsRecognition?'NEEDS_RECOGNITION':'CURRENT',product_ir:loaded.doc.product_ir,calculation_backend:loaded.doc.calculation_backend??null,calculation_backends:loaded.doc.calculation_backends??null,reference_binding:loaded.doc.reference_binding??null,shape_binding:loaded.doc.shape_binding??null,review:await review(rev),file:loaded.file,production_release:'NONE'};
 }
 return {root,dir,runId,domainOptions,source,head,locked,load,current,get,loadReference,referenceImage,loadShapeReference,discoverySource};
}
