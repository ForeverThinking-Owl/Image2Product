// Shared case storage and reinspection admission. Mutations hold the existing product lock.
import fs from 'node:fs/promises';
import path from 'node:path';
import {bytes,sha,digest,safeDir,readRegular,atomic} from '../product/store.js';
import {runApplication} from '../python-domain.js';

export const QUALITY_TYPE='cabinet_integrated_quality_inspection_json';
const SCHEMA='i2p-quality-event/1.0', MAX_EVENTS=24, MAX_TOTAL=5*1024*1024;
export const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export function exact(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('unexpected quality fields')}
const base=store=>path.join(store.dir,'quality-control');
function folder(store,id){if(!uuid(id))throw Error('invalid quality case id');return path.join(base(store),id)}
export function checkReinspectionBinding(fields,type){
 if(!Object.hasOwn(fields,'quality_reinspection'))return;
 const b=fields.quality_reinspection;
 if(type!==QUALITY_TYPE)throw Error('quality reinspection requires integrated inspection');
 exact(b,['case_id','execution_sha256','acquisition_id','source_locator','acquired_after_execution']);
 if(!uuid(b.case_id)||!digest(b.execution_sha256)||typeof b.acquisition_id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/.test(b.acquisition_id)||typeof b.source_locator!=='string'||!b.source_locator.trim()||b.source_locator.length>1000||b.acquired_after_execution!==true)throw Error('invalid actual reinspection acquisition binding');
}
async function replay(store,id,events,signal){return runApplication('quality_case_replay',{case_id:id,events},{...store.domainOptions,signal})}
export async function readCase(store,id,signal){
 const dir=folder(store,id);
 if(await fs.realpath(dir)!==dir)throw Error('unsafe quality case directory');
 const pointer=JSON.parse(await readRegular(store.root,path.join(dir,'HEAD.json'),4096));exact(pointer,['record_sha256']);
 if(!digest(pointer.record_sha256))throw Error('invalid quality case HEAD');
 const events=[],seen=new Set();let current=pointer.record_sha256,total=0;
 while(current!==null){
  if(!digest(current)||seen.has(current)||events.length>=MAX_EVENTS)throw Error('invalid or excessive quality case history');
  seen.add(current);const raw=await readRegular(store.root,path.join(dir,current+'.json'),1024*1024);total+=raw.length;
  if(total>MAX_TOTAL||sha(raw)!==current)throw Error('quality case history limit or digest mismatch');
  const d=JSON.parse(raw);exact(d,['schema_version','run_id','case_id','previous_sha256','recorded_at','event']);
  if(d.schema_version!==SCHEMA||d.run_id!==store.runId||d.case_id!==id||typeof d.recorded_at!=='string')throw Error('quality case record identity mismatch');
  events.push({sha256:current,event:d.event});current=d.previous_sha256;
 }
 events.reverse();const state=await replay(store,id,events,signal);
 return {record_sha256:pointer.record_sha256,events,state,dir,total};
}
export async function appendCase(store,id,prior,event,signal){
 const dir=folder(store,id),record={schema_version:SCHEMA,run_id:store.runId,case_id:id,previous_sha256:prior?.record_sha256??null,recorded_at:new Date().toISOString(),event};
 const raw=bytes(record),hash=sha(raw),events=[...(prior?.events??[]),{sha256:hash,event}];
 if(raw.length>1024*1024||(prior?.total??0)+raw.length>MAX_TOTAL||events.length>MAX_EVENTS)throw Error('quality case storage limit');
 const state=await replay(store,id,events,signal);
 await store.current(state.revision_sha256);
 if(signal?.aborted)throw Error('quality operation cancelled before publication');
 if(prior){
  const head=JSON.parse(await readRegular(store.root,path.join(dir,'HEAD.json'),4096));if(head.record_sha256!==prior.record_sha256)throw Error('quality case changed');
 }else{
  await safeDir(store.root,base(store));
  // Existing or interrupted case directories must be inspected, never overwritten.
  await fs.mkdir(dir);
 }
 const file=path.join(dir,hash+'.json');
 try{await fs.writeFile(file,raw,{flag:'wx'})}catch(e){if(e.code!=='EEXIST'||sha(await readRegular(store.root,file))!==hash)throw e}
 await atomic(path.join(dir,'HEAD.json'),bytes({record_sha256:hash}));
 return {record_sha256:hash,events,state,dir};
}
export async function verifyReinspectionGate(store,fields,revision,signal){
 checkReinspectionBinding(fields,fields.artifact_type);
 if(!Object.hasOwn(fields,'quality_reinspection'))return;
 const b=fields.quality_reinspection,c=await readCase(store,b.case_id,signal);
 if(c.state.phase!=='AWAITING_REINSPECTION'||c.record_sha256!==b.execution_sha256||c.state.execution_sha256!==b.execution_sha256||c.state.revision_sha256!==revision)throw Error('reinspection action or revision is no longer current');
}
