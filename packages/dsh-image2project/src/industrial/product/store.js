// Versioned engineering data. Only the first cabinet profile is implemented.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {runDirOf} from '../../paths.js';
import {executeAlgorithm} from '../math/registry.js';
import {solveOpenCabinet} from '../industries/furniture/parameter-solver.js';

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
export function buildCabinetIR(parameters,name,intent){
 if(typeof name!=='string'||!name.trim()||name.length>500||!intents.includes(intent))throw Error('invalid product title/intent');
 const solved=executeAlgorithm('furniture.open_cabinet',parameters);
 if(!solved.ok)throw Error(solved.error);
 const contacts=executeAlgorithm('geometry.face_contacts',{parts:solved.result.parts});
 if(!contacts.ok)throw Error(contacts.error);
 return {schema_version:'i2p-product/1.0',profile_id:solved.result.profile_id,
  product:{name,category:'panel_furniture',intent},
  parameters:Object.keys(parameters).sort().map(id=>({id,value:parameters[id],unit:id==='shelf_count'?'count':'mm',evidence:'USER_DEFINED_NOMINAL_TARGET',measured:false})),
  evidence:[{id:'user-nominal-targets',type:'USER_DEFINED',note:'Accepted design targets, not measurements inferred from a photo.'},{id:'derived',type:'ENGINEERED',note:'Deterministic registered geometry.'},{id:'unknown',type:'UNKNOWN',note:'Material, hardware, tolerances and production constraints are not yet established.'}],
  calculations:[{algorithm_id:solved.algorithm_id,version:solved.algorithm_version},{algorithm_id:contacts.algorithm_id,version:contacts.algorithm_version}],
  nominal_geometry:solved.result,assembly:contacts.result.contacts,
  unresolved:solved.result.engineering_blockers,authority:'ENGINEERING_DRAFT',production_release:'NONE'};
}
export async function openProductStore({runsRoot,repoRoot,runId}){
 const declared=runDirOf(runsRoot,runId),root=await fs.realpath(declared),runs=await fs.realpath(runsRoot);
 if(path.dirname(root)!==runs||(await fs.lstat(declared)).isSymbolicLink())throw Error('invalid run root');
 const dir=path.join(root,'industrial'),revisions=path.join(dir,'revisions'),reviews=path.join(dir,'reviews');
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
 async function head(){
  try{const h=JSON.parse(await readRegular(root,path.join(dir,'HEAD.json')));if(!digest(h.revision_sha256))throw Error('invalid Product IR HEAD');return h.revision_sha256}
  catch(e){if(e.code==='ENOENT')return null;throw e}
 }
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
  const ir=doc.product_ir,rebuilt=buildCabinetIR(ir.nominal_geometry.nominal_inputs,ir.product.name,ir.product.intent);
  if(canonical(ir)!==canonical(rebuilt))throw Error('Product IR geometry differs from current registered algorithms; regenerate revision');
  return {doc,file,revision:rev};
 }
 async function review(rev){
  const file=path.join(reviews,rev+'.json'),r=JSON.parse(await readRegular(root,file));
  if(r.run_id!==runId||r.revision_sha256!==rev||r.confirmed!==true||typeof r.user_answer!=='string'||!r.user_answer.trim()||r.scope!=='NOMINAL_DESIGN_ONLY')throw Error('invalid user review');
  return r;
 }
 async function current(rev){
  if(await head()!==rev)throw Error('Product IR revision is not current');
  const loaded=await load(rev),binding=await source();
  if(canonical(binding)!==canonical(loaded.doc.source_binding))throw Error('source changed; review a new Product IR revision');
  if(['replicate','redesign'].includes(loaded.doc.product_ir.product.intent)&&!binding.recognition_sha256)throw Error('RECOGNITION_REQUIRED: archive and recognize the reference product before software execution');
  return {...loaded,review:await review(rev)};
 }
 async function save(args){
  return locked(async()=>{
   const {expected_revision,source_binding_sha256,parameters,intent,approval}=args;
   if(expected_revision!==null&&!digest(expected_revision))throw Error('expected_revision must be null or SHA256');
   if(await head()!==expected_revision)throw Error('HEAD changed; regenerate parameter form');
   const binding=await source();
   if(sha(bytes(binding))!==source_binding_sha256)throw Error('source changed; regenerate parameter form');
   if(approval?.confirmed!==true||typeof approval.user_answer!=='string'||!approval.user_answer.trim()||approval.user_answer.length>4000)throw Error('explicit user confirmation of nominal targets required');
   if(['replicate','redesign'].includes(intent)&&!binding.recognition_sha256)return {ok:false,error:'RECOGNITION_REQUIRED',next_action:'RECOGNIZE_REFERENCE_PRODUCT',expected_revision,source_binding_sha256};
   const preflight=solveOpenCabinet(parameters);
   if(preflight.state!=='MATH_SOLVED')return {ok:false,error:'CABINET_PARAMETERS_NOT_SOLVED',preflight,expected_revision,source_binding_sha256,parameters,production_release:'NONE'};
   const ir=buildCabinetIR(parameters,binding.title,intent);
   const doc={schema_version:'i2p-product-revision/1.0',run_id:runId,source_binding:binding,product_ir:ir};
   const payload=bytes(doc),revision=sha(payload),file=path.join(revisions,revision+'.json');
   await safeDir(root,revisions);await safeDir(root,reviews);
   try{await fs.writeFile(file,payload,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(root,file))!==revision)throw Error('revision file changed')}
   await atomic(path.join(reviews,revision+'.json'),bytes({run_id:runId,revision_sha256:revision,confirmed:true,user_answer:approval.user_answer,reviewed_at:new Date().toISOString(),scope:'NOMINAL_DESIGN_ONLY'}));
   await atomic(path.join(dir,'HEAD.json'),bytes({revision_sha256:revision}));
   return {ok:true,revision_sha256:revision,product_ir:ir,file,production_release:'NONE'};
  });
 }
 async function get(){
  const binding=await source(),rev=await head(),base={ok:true,run_id:runId,head_revision:rev,source_binding:binding,source_binding_sha256:sha(bytes(binding))};
  if(!rev)return {...base,status:'EMPTY'};
  const loaded=await load(rev),matches=canonical(binding)===canonical(loaded.doc.source_binding);
  const needsRecognition=['replicate','redesign'].includes(loaded.doc.product_ir.product.intent)&&!binding.recognition_sha256;
  return {...base,status:!matches?'STALE_SOURCE':needsRecognition?'NEEDS_RECOGNITION':'CURRENT',product_ir:loaded.doc.product_ir,review:await review(rev),file:loaded.file,production_release:'NONE'};
 }
 return {root,dir,runId,source,head,locked,load,current,save,get};
}
