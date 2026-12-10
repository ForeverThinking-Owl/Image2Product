// Local software connector. Proposes pixels, never semantic part identity or dimensions.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {bytes,sha,safeDir,readRegular} from '../../product/store.js';
import {rectifyPlane} from '../../math/geometry/projective.js';
const exec=promisify(execFile);
const script=fileURLToPath(new URL('../../../../engine/opencv_reference.py',import.meta.url));

async function probe(config,signal){
 const explicit=process.env.I2P_VISION_PYTHON||config.visionPythonPath;
 const choices=explicit?[explicit]:[config.pythonPath,process.env.I2P_PYTHON,process.platform==='win32'?'python':'python3'].filter(Boolean);
 for(const python of new Set(choices)){
  if(signal?.aborted)throw Error('cancelled');
  try{
   const {stdout}=await exec(python,[script,'--probe'],{signal,windowsHide:true,timeout:20000,maxBuffer:1024*1024});
   const r=JSON.parse(stdout.trim().split('\n').pop());
   if(r.ok===true&&typeof r.opencv_version==='string'&&r.algorithm_version==='1.0.0')return {python,version:r.opencv_version};
  }catch(e){if(signal?.aborted)throw e}
 }
 return null;
}
export async function detectReferenceEdges(store,{subject_id,bbox_normalized,front_quad_px},config={},signal){
 return store.locked(async()=>{
  const binding=await store.source(),subject=await store.referenceSubject(binding,subject_id),image=await store.referenceImage(binding);
  const w=image.info.width,h=image.info.height;
  if(w*h>40000000)throw Error('reference raster exceeds 40 megapixel budget');
  const bbox=bbox_normalized??subject.bbox_normalized;
  if(!Array.isArray(bbox)||bbox.length!==4||!bbox.every(Number.isFinite)||!(bbox[0]>=0&&bbox[1]>=0&&bbox[2]<=1&&bbox[3]<=1&&bbox[0]<bbox[2]&&bbox[1]<bbox[3]))throw Error('subject needs an actual normalized bounding box from recognition or reviewed host annotation');
  const dims={image_width_px:w,image_height_px:h};
  if(front_quad_px)rectifyPlane({...dims,quad_px:front_quad_px,points_px:[]});
  const p=await probe(config,signal);
  if(!p)return {ok:false,error:'OPENCV_UNAVAILABLE',next_action:'Use the host’s reliable pixel annotations or configure I2P_VISION_PYTHON with cv2 and numpy. No automatic installation.'};
  const request={image_size_px:[w,h],bbox_normalized:bbox,...(front_quad_px?{front_quad_px}:{})};
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'i2p-vision-'));
  try{
   const input=path.join(temp,'request.json');
   await fs.writeFile(path.join(temp,'image.bin'),image.data,{flag:'wx',mode:0o600});
   await fs.writeFile(input,bytes(request),{flag:'wx',mode:0o600});
   const {stdout}=await exec(p.python,[script,input],{signal,windowsHide:true,timeout:60000,maxBuffer:1024*1024,cwd:temp});
   const result=JSON.parse(stdout.trim().split('\n').pop());
   if(result.ok!==true||result.algorithm_version!=='1.0.0'||result.opencv_version!==p.version||result.authority!=='UNCONFIRMED_PIXEL_CANDIDATES'||result.image_size_px?.[0]!==w||result.image_size_px?.[1]!==h||result.mode!==(front_quad_px?'LINE_CANDIDATES':'FACE_CANDIDATES'))throw Error('invalid OpenCV result');
   const pointOk=q=>Array.isArray(q)&&q.length===2&&q.every(Number.isFinite)&&q[0]>=0&&q[0]<w&&q[1]>=0&&q[1]<h;
   if(!Array.isArray(result.face_candidates)||result.face_candidates.length>6)throw Error('invalid face candidates');
   // A weak/noisy contour may fail the stricter math validator. Keep only admissible geometry.
   result.face_candidates=result.face_candidates.filter(c=>{try{rectifyPlane({...dims,quad_px:c.quad_px,points_px:[]});return true}catch{return false}});
   if(front_quad_px){
    for(const key of ['horizontal','vertical']){
     const candidates=result.line_candidates?.[key];
     if(!Array.isArray(candidates)||candidates.length>50||candidates.some(c=>!Number.isFinite(c.position_fraction)||c.position_fraction<0||c.position_fraction>1||!Array.isArray(c.edge_px)||c.edge_px.length!==2||!c.edge_px.every(pointOk)))throw Error('invalid line candidates');
    }
   }
   if(sha(bytes(await store.source()))!==sha(bytes(binding)))throw Error('reference source changed during edge detection');
   const doc={schema_version:'i2p-reference-edge-candidates/1.0',run_id:store.runId,subject_id,source_binding:binding,request,result};
   const data=bytes(doc),id=sha(data),dir=await safeDir(store.root,path.join(store.dir,'edge-candidates')),file=path.join(dir,id+'.json');
   try{await fs.writeFile(file,data,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(store.root,file))!==id)throw Error('candidate report hash mismatch')}
   return {ok:true,report_sha256:id,file,source_binding_sha256:sha(bytes(binding)),subject_id,result,next_action:front_quad_px?'REVIEW_EDGE_MEANING_AND_CALL_I2P_FURNITURE_REFERENCE':'REVIEW_ACTUAL_IMAGE_AND_SELECT_REAL_FRONT_QUAD',note:'Contours/lines are pixel candidates only. Largest contour is not necessarily the front. Empty results are not proof of absence. Do not auto-count shelves, assert coplanarity, or infer camera calibration from these candidates.',production_release:'NONE'};
  }finally{await fs.rm(temp,{recursive:true,force:true})}
 });
}
