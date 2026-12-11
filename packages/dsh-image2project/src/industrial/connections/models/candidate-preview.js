// Early Web review is not final delivery and cannot approve a model or move Product IR HEAD.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {currentContext,selectionDigest} from '../../../guard.js';
import {runDirOf,resolveRunArtifact,sha256File,toStoredPath} from '../../../paths.js';
import {runEngine} from '../../../engine.js';
import {loadViewerAssets,buildWebPage,INLINE_MODEL_LIMIT} from '../../../web.js';
import {safeDir,readRegular,sha,bytes} from '../../product/store.js';
import {formatEngineeringNumber} from '../../product/display-number.js';

const ASSETS=fileURLToPath(new URL('../../../../assets/three/',import.meta.url));
const INSPECTOR=fileURLToPath(new URL('../../../../engine/shape_proportions.py',import.meta.url));
const MAX_GLB=256*1024*1024;

function inspectGlbHeader(data){
 if(data.length<20||data.toString('ascii',0,4)!=='glTF'||data.readUInt32LE(4)!==2||data.readUInt32LE(8)!==data.length)throw Error('invalid GLB v2 header');
 const size=data.readUInt32LE(12);
 if(size<2||size>16*1024*1024||20+size>data.length||data.toString('ascii',16,20)!=='JSON')throw Error('invalid GLB JSON chunk');
 const doc=JSON.parse(data.toString('utf8',20,20+size));
 if(doc.asset?.version!=='2.0'||!Array.isArray(doc.meshes)||!doc.meshes.some(m=>m.primitives?.some(p=>Number.isInteger(p.attributes?.POSITION))))throw Error('candidate has no declared mesh positions');
 // No external model resources: preview must not silently fetch a remote asset.
 for(const r of [...(doc.buffers??[]),...(doc.images??[])]){
  if(r.uri!==undefined&&(typeof r.uri!=='string'||!r.uri.startsWith('data:')))throw Error('external GLB resources are unsupported');
 }
 return !(doc.animations?.length||doc.skins?.length||doc.meshes.some(m=>m.primitives?.some(p=>p.targets?.length)));
}

async function inspectProportions(file,{config,signal,staticMesh}){
 if(!staticMesh)return {status:'UNAVAILABLE',reason:'Animated, skinned or morph-target candidates require a reviewed pose inspector.'};
 // Use the configured engineering Python first; no downloads or package installation.
 const python=process.env.I2P_CAD_PYTHON||config.pythonPath||process.env.I2P_PYTHON||(process.platform==='win32'?'python':'python3');
 try{
  const result=await runEngine(python,INSPECTOR,{input:{model:file},timeoutMs:60000,signal});
  const valid=a=>Array.isArray(a)&&a.length===3&&a.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0);
  if(!valid(result.extent_model_units)||!valid(result.normalized_to_largest)||Math.abs(Math.max(...result.normalized_to_largest)-1)>1e-12||result.authority!=='GENERATED_SHAPE_PROPORTIONS_ONLY')throw Error('invalid shape inspector result');
  return {status:'AVAILABLE',...result};
 }catch(e){
  if(signal?.aborted)throw e;
  return {status:'UNAVAILABLE',reason:'Local static-mesh inspection unavailable; configure a Python environment with trimesh and NumPy.',detail:String(e.message||e).slice(0,500)};
 }
}

export async function buildCandidatePreview({runsRoot,repoRoot,runId,variant,config={},signal,inspect=true}){
 const context=await currentContext(runsRoot,repoRoot,runId),candidate=context.manifest.models?.[variant];
 if(!candidate?.file||!candidate.sha256||candidate.stale)throw Error('no current downloaded candidate for this variant');
 if(candidate.source_input_sha256!==context.inputSha||candidate.source_recognition_sha256!==context.recognitionSha||candidate.mode!==context.mode||selectionDigest(candidate.selected_subject_ids??[])!==selectionDigest(context.selection)||candidate.prompt_sha256!==context.manifest.prompt.text_sha256)throw Error('candidate source changed; generate a new candidate');
 const root=await fs.realpath(runDirOf(runsRoot,runId)),runs=await fs.realpath(runsRoot);
 if(path.dirname(root)!==runs||(await fs.lstat(runDirOf(runsRoot,runId))).isSymbolicLink())throw Error('unsafe project root');
 const model=await resolveRunArtifact(runsRoot,repoRoot,runId,candidate.file);
 const data=await readRegular(root,model,MAX_GLB),modelSha=sha(data);
 if(modelSha!==candidate.sha256)throw Error('candidate model digest mismatch');
 const staticMesh=inspectGlbHeader(data);
 const previewId=randomUUID(),dir=await safeDir(root,path.join(root,'industrial','shape-candidates',previewId)),web=await safeDir(root,path.join(dir,'web'));
 const snapshot=path.join(web,'model.glb');
 await fs.writeFile(snapshot,data,{flag:'wx'});
 const proportions=inspect?await inspectProportions(snapshot,{config,signal,staticMesh}):{status:'NOT_REQUESTED'};
 if(await sha256File(snapshot)!==modelSha)throw Error('candidate snapshot changed during inspection');
 const assets=await loadViewerAssets(ASSETS),inline=data.length<=INLINE_MODEL_LIMIT;
 const ratioText=proportions.status==='AVAILABLE'?' Imported scene x:y:z extents normalized to the largest axis: '+proportions.normalized_to_largest.map(v=>formatEngineeringNumber(v)).join(' : ')+'. Semantic axes and absolute scale are unconfirmed.':' Proportions not inspected: '+(proportions.reason??proportions.status)+'.';
 const html=buildWebPage({assets,model:inline?{inline:true,base64:data.toString('base64')}:{inline:false,url:'./model.glb'},sheet:null,materials:[],meta:{
  title:context.manifest.title||runId,runId,variant,sha256:modelSha,file:'model.glb',bytes:data.length,mode:'SHAPE CANDIDATE - NOT ACCEPTED',lockedAt:'Not locked',acceptance:'Not reviewed',viewer:assets.version,
  note:'UNAPPROVED SHAPE PREVIEW. Generated appearance and proportions are design candidates, not measurements of the original. Not a print or engineering release.'+ratioText
 }});
 const index=path.join(web,'index.html');
 await fs.writeFile(index,html,{encoding:'utf8',flag:'wx'});
 const htmlSha=await sha256File(index);
 const receipt={schema_version:'i2p-shape-preview/1.0',run_id:runId,preview_id:previewId,variant,provider_id:candidate.task_id?'tripo':'local_candidate',provider_task_id:candidate.task_id??null,
  source_binding:{image_sha256:context.inputSha,recognition_sha256:context.recognitionSha,prompt_sha256:context.manifest.prompt.text_sha256,selected_subject_ids:context.selection,mode:context.mode},
  model_sha256:modelSha,model_bytes:data.length,html_sha256:htmlSha,artifacts:{web:'web/index.html',model:'web/model.glb'},model_inline:inline,
  proportions,authority:'UNAPPROVED_SHAPE_CANDIDATE',production_release:'NONE',created_at:new Date().toISOString()};
 const receiptFile=path.join(dir,'receipt.json'),record=bytes(receipt);
 await fs.writeFile(receiptFile,record,{flag:'wx'});
 // Do not update the final model lock, final deliverables or the engineering revision.
 return {ok:true,run_id:runId,variant,purpose:'candidate',preview_id:previewId,file:toStoredPath(repoRoot,index),model_file:toStoredPath(repoRoot,snapshot),receipt_file:toStoredPath(repoRoot,receiptFile),receipt_sha256:sha(record),sha256:htmlSha,model_sha256:modelSha,bytes:Buffer.byteLength(html),model_inline:inline,includes_sheet:false,viewer:assets.version,proportions,authority:receipt.authority,production_release:'NONE',next_action:'REVIEW_SHAPE_RECOGNIZE_AND_SOLVE'};
}
