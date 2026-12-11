// Software adapter: trusted Python script, explicit installation, no arbitrary command.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {loadViewerAssets,buildWebPage,INLINE_MODEL_LIMIT} from '../../../web.js';
import {readRegular,sha} from '../../product/store.js';
import {checkNativeCabinet} from './native-kernel.js';
const exec=promisify(execFile);
const script=fileURLToPath(new URL('../../../../engine/cadquery_cabinet.py',import.meta.url));
const assetsDir=fileURLToPath(new URL('../../../../assets/three/',import.meta.url));
const options=signal=>({signal,windowsHide:true,timeout:240000,maxBuffer:8*1024*1024});
export async function probe(config={},signal){
 const explicit=process.env.I2P_CAD_PYTHON||config.cadPythonPath;
 const choices=explicit?[explicit]:[config.pythonPath,process.env.I2P_PYTHON,process.platform==='win32'?'python':'python3'].filter(Boolean);
 for(const python of new Set(choices)){
  if(signal?.aborted)throw Error('cancelled');
  try{
   const {stdout}=await exec(python,[script,'--probe'],{...options(signal),timeout:30000});
   const p=JSON.parse(stdout.trim().split('\n').pop());
   if(p.ok===true&&typeof p.version==='string'&&typeof p.mesh_validator==='string')return {available:true,python,version:p.version,mesh_validator:p.mesh_validator};
  }catch(e){if(signal?.aborted)throw e}
 }
 return {available:false,version:'unavailable',reason:'CadQuery and trimesh required in I2P_CAD_PYTHON environment; no automatic installation.'};
}
const close=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=Math.max(1e-5,2e-6*Math.abs(b));
const vector=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>close(x,b[i]));
export async function execute({jobDir,request,rev,configuration,signal,environment,printScale}){
 const ir=rev.doc.product_ir,m=ir.nominal_geometry,n=m.nominal_inputs;
 const native=await checkNativeCabinet(m,signal,{configured:configuration?.pythonPath});
 for(const folder of ['scripts','reports','logs'])await fs.mkdir(path.join(jobDir,folder));
 const snapshot=path.join(jobDir,'scripts','cadquery_cabinet.py');
 await fs.copyFile(script,snapshot,fs.constants.COPYFILE_EXCL);
 const scriptSha=sha(await readRegular(jobDir,snapshot));
 let stdout,stderr;
 try{({stdout,stderr}=await exec(environment.python,[snapshot,request],{...options(signal),cwd:jobDir}));}
 catch(e){
  await fs.writeFile(path.join(jobDir,'logs','execution-status.json'),JSON.stringify({status:'FAILED_OR_INTERRUPTED',exit_code:typeof e.code==='number'?e.code:null,signal:e.signal??null,script_sha256:scriptSha},null,2)+'\n',{flag:'wx'});
  throw e;
 }
 const r=JSON.parse(stdout.trim().split('\n').pop());
 if(sha(await readRegular(jobDir,snapshot))!==scriptSha)throw Error('execution script changed');
 await fs.writeFile(path.join(jobDir,'logs','execution-status.json'),JSON.stringify({status:'RETURNED',script_sha256:scriptSha,provider_version:environment.version,mesh_validator:environment.mesh_validator,stdout_sha256:sha(Buffer.from(stdout)),stderr_sha256:sha(Buffer.from(stderr||''))},null,2)+'\n',{flag:'wx'});
 const stored=JSON.parse(await readRegular(jobDir,path.join(jobDir,'reports','geometry-report.json')));
 const check=(report)=>{
  const b=report.step_roundtrip,p=report.prototype;
  if(report.ok!==true||report.version!==environment.version||report.mesh_validator!==environment.mesh_validator||report.revision_sha256!==rev.revision||report.geometry_units!=='mm'||report.glb_units!=='m'||b?.solids!==m.parts.length||b.valid!==true||!vector(b.min_mm,[0,0,0])||!vector(b.bbox_mm,[n.width_mm,n.depth_mm,n.height_mm])||!close(b.volume_mm3,m.derived.solid_volume_mm3))throw Error('assembly CAD check failed');
  if(!vector(report.glb_extent_m,[n.width_mm/1000,n.height_mm/1000,n.depth_mm/1000])||p?.watertight!==true||p.winding_consistent!==true||p.connected_components!==1||p.scale!==printScale||!vector(p.bbox_mm,[n.width_mm*printScale,n.depth_mm*printScale,n.height_mm*printScale])||!close(p.volume_mm3,m.derived.solid_volume_mm3*printScale**3))throw Error('preview/print geometry check failed');
  if(!Array.isArray(report.panel_roundtrip)||report.panel_roundtrip.length!==m.parts.length)throw Error('part count mismatch');
  for(const part of m.parts){
   const row=report.panel_roundtrip.find(x=>x.part_id===part.id),q=row?.roundtrip,d=part.finished_panel_mm;
   if(!q||q.solids!==1||q.valid!==true||!vector(q.min_mm,[0,0,0])||!vector(q.bbox_mm,[d.u,d.v,d.thickness])||!close(q.volume_mm3,part.volume_mm3))throw Error('panel verification failed: '+part.id);
  }
 };
 check(r);check(stored);
 const model=await readRegular(jobDir,path.join(jobDir,'web','model.glb'));
 if(model.length<20||model.toString('ascii',0,4)!=='glTF'||model.readUInt32LE(4)!==2||model.readUInt32LE(8)!==model.length||model.length>INLINE_MODEL_LIMIT)throw Error('GLB framing or size invalid');
 const assets=await loadViewerAssets(assetsDir);
 const html=buildWebPage({assets,model:{inline:true,base64:model.toString('base64')},sheet:null,materials:[],meta:{title:ir.product.name,runId:rev.doc.run_id,variant:rev.revision.slice(0,12),viewer:assets.version,sha256:sha(model),file:'model.glb',bytes:model.length,mode:'CAD nominal appearance preview',lockedAt:rev.review.reviewed_at,acceptance:rev.review.user_answer,note:'Nominal cabinet geometry and illustrative colors; no manufacturing or physical acceptance.'}}).replace('Lock time','Parameter review time').replace('Acceptance words','Review statement');
 await fs.writeFile(path.join(jobDir,'web','index.html'),html,{flag:'wx'});
 await fs.writeFile(path.join(jobDir,'reports','native-kernel-check.json'),JSON.stringify(native,null,2)+'\n',{flag:'wx'});
 return {files:[
  ['web/model.glb','GLB','CONCEPT'],['web/index.html','web_preview','CONCEPT'],
  ['print/prototype.stl','STL','VERIFIED_DIGITAL_ARTIFACT'],['print/prototype.json','print_report','ENGINEERING_DRAFT'],
  ['engineering/assembly.step','STEP_ASSEMBLY','VERIFIED_DIGITAL_ARTIFACT'],
  ...m.parts.map(p=>['engineering/parts/'+p.id+'.step','STEP_PART','VERIFIED_DIGITAL_ARTIFACT']),
  ['engineering/panel-schedule.csv','nominal_panel_schedule','ENGINEERING_DRAFT'],['engineering/cabinet-views.svg','nominal_projected_bounds','ENGINEERING_DRAFT'],
  ['reports/geometry-report.json','geometry_report','VERIFIED_DIGITAL_ARTIFACT'],['reports/summary.md','human_readable_summary','ENGINEERING_DRAFT'],
  ['scripts/cadquery_cabinet.py','rebuild_adapter','ENGINEERING_DRAFT'],['reports/native-kernel-check.json','native_kernel_check','ENGINEERING_DRAFT'],['logs/execution-status.json','execution_log','ENGINEERING_DRAFT']
 ],checks:[
  {id:'native_kernel_parity',status:native.status==='PASS'?'PASS':'NOT_RUN',method:native.kernel_version??'native kernel not available',scope:native.scope??native.reason},
  {id:'step_roundtrip',status:'PASS',method:'CadQuery B-Rep validity and readback; independently calculated dimensions and volume',scope:'assembly and each rectangular panel'},
  {id:'glb_bounds',status:'PASS',method:'trimesh scene bounds and expected axes/scale',scope:'digital appearance preview'},
  {id:'prototype_mesh',status:'PASS',method:'trimesh watertightness, winding, connectivity, bounds and volume',scope:'digital mesh only; no slicer or printer test'},
  {id:'machine_fit',status:'NOT_RUN',method:'requires actual hardware profile',scope:'physical prototype and manufacture'},
  {id:'engineering_release',status:'NOT_RUN',method:'material, joinery, loads, tolerances and process rules unresolved',scope:'no production release'}
 ],warnings:['Nominal design only. STEP validity is not proof of manufacturability.','Projected rectangles are not a full hidden-line/dimensioned production drawing.','Prototype scale '+printScale+'; nominal thinnest panel '+r.prototype.nominal_min_panel_mm+' mm. Device fit and slicing not checked.',...m.engineering_blockers]};
}
