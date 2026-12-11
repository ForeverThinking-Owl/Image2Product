// Native-first execution boundary; the closed registry owns public contracts.
// Only fixed commands and finite typed numeric arguments reach the executable.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {sha256File} from '../../paths.js';
import {exact,identifier} from './contracts.js';
import {shapeRatioInputs,shapeRatioResult} from './geometry/shape-scale.js';
import {planInput,planOutput,verifyInput,verifyOutput} from './manufacturing/native-guillotine.js';
import {nativePreflightInput,nativePreflightResult} from '../industries/furniture/parameter-solver.js';
import {algorithmCatalog,executeAlgorithm} from './registry.js';
import {cabinetFromNative} from '../industries/furniture/cabinet.js';
const exec=promisify(execFile);
export const NATIVE_VERSION='i2p-native/0.5.0';
const num=v=>{if(typeof v!=='number'||!Number.isFinite(v))throw Error('finite number required');return v};
const tuple=(v,n)=>{if(!Array.isArray(v)||v.length!==n)throw Error('invalid numeric array');return v.map(num)};
const xyz=v=>{exact(v,['x','y','z'],'Cartesian coordinates');return [v.x,v.y,v.z].map(num)};
const fields=(v,keys)=>keys.map(k=>num(v[k]));
const nativeOnly=new Set(['linear.solve_dense','geometry.vector3_metrics']);
const axes=['x','y','z'];
function contactInput(a){
 if(!Array.isArray(a.parts)||a.parts.length<1||a.parts.length>512)throw Error('invalid part array');
 const ids=new Set();
 const values=a.parts.flatMap(p=>{identifier(p?.id,'part id');if(ids.has(p.id))throw Error('duplicate part id');ids.add(p.id);return [...xyz(p.origin_mm),...xyz(p.size_mm)]});
 return [a.parts.length,...values];
}
function contactOutput(r,a){
 return {contacts:r.contacts.map(row=>{
  if(!Array.isArray(row)||row.length!==11||!row.every(Number.isFinite))throw Error('invalid native contact row');
  const [i,j,axis,coordinate_mm,area_mm2,u,ulo,uhi,v,vlo,vhi]=row;
  if(!Number.isInteger(i)||!Number.isInteger(j)||i<0||j<=i||j>=a.parts.length||![axis,u,v].every(k=>Number.isInteger(k)&&k>=0&&k<3)||new Set([axis,u,v]).size!==3||area_mm2<=0)throw Error('invalid native contact indices');
  return {from:a.parts[i].id,to:a.parts[j].id,normal_axis:axes[axis],coordinate_mm,area_mm2,face_bounds:[{axis:axes[u],min_mm:ulo,max_mm:uhi},{axis:axes[v],min_mm:vlo,max_mm:vhi}]};
 }),authority:'CALCULATED',note:'Nominal contact surfaces only. No fastener design, physical contact or load rating is established.'};
}
function rectificationInput(a){
 if(!Array.isArray(a.quad_px)||a.quad_px.length!==4||!Array.isArray(a.points_px)||a.points_px.length>1024)throw Error('invalid quadrilateral or point array');
 return [num(a.image_width_px),num(a.image_height_px),...a.quad_px.flatMap(p=>tuple(p,2)),a.points_px.length,...a.points_px.flatMap(p=>tuple(p,2))];
}
function rectificationOutput(r,a){
 if(!Array.isArray(r.rectified_uv)||r.rectified_uv.length!==a.points_px.length||!r.rectified_uv.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))||!Array.isArray(r.unit_to_image_matrix)||r.unit_to_image_matrix.length!==9||!r.unit_to_image_matrix.every(Number.isFinite)||!Number.isFinite(r.corner_mapping_error_px)||r.corner_mapping_error_px<0)throw Error('invalid native rectification response');
 return {...r,authority:'PROJECTIVE_COORDINATES_ONLY',note:'Maps an annotated plane to unit coordinates. Four-corner residual is a numerical check, not measurement accuracy. No metric aspect or physical scale is implied.'};
}
const bulkOperations=new Set(['face-contacts','rectify-plane','guillotine-plan','guillotine-verify']);
const commands=new Map([
 ['geometry.shape_ratio_scale',{op:'planar-ratio',args:shapeRatioInputs,decode:r=>shapeRatioResult(r.value_mm)}],
 ['manufacturing.guillotine_plan',{op:'guillotine-plan',args:planInput,decode:planOutput}],
 ['manufacturing.guillotine_verify',{op:'guillotine-verify',args:verifyInput,decode:verifyOutput}],
 ['vision.rectify_plane',{op:'rectify-plane',args:rectificationInput,decode:rectificationOutput}],
 ['furniture.open_cabinet_preflight',{op:'cabinet-preflight',args:a=>nativePreflightInput(a.parameters),decode:(r,a)=>nativePreflightResult(a.parameters,r)}],
 ['geometry.face_contacts',{op:'face-contacts',args:contactInput,decode:contactOutput}],
 ['geometry.planar_ratio',{op:'planar-ratio',args:a=>fields(a,['anchor_mm','observed_px','anchor_px']),decode:r=>({...r,authority:'INFERRED',assumptions:['same plane','perspective corrected','uniform scale'],release:'NONE'})}],
 ['geometry.even_openings',{op:'even-openings',args:a=>fields(a,['span_mm','thickness_mm','divider_count'])}],
 ['geometry.centered_row',{op:'centered-row',args:a=>fields(a,['span_mm','pitch_mm','count'])}],
 ['geometry.orthographic_box',{op:'box-projections',args:a=>[...xyz(a.origin_mm),...xyz(a.size_mm)],decode:r=>({...r,authority:'CALCULATED',note:'Axis-aligned orthographic projected bounds, not hidden-line removal or a released drawing.'})}],
 ['manufacturing.panel_blank',{op:'panel-blank',args:a=>{exact(a.bands,['uMin','uMax','vMin','vMax'],'edge bands');return [...fields(a,['finished_u_mm','finished_v_mm']),...fields(a.bands,['uMin','uMax','vMin','vMax'])]},decode:r=>({...r,authority:'CALCULATED',assumption:'finished size includes additive bands, no trimming allowance; actual process profile required'})}],
 ['manufacturing.panel_metrics',{op:'panel-metrics',args:a=>fields(a,['u_mm','v_mm','thickness_mm','density_kg_m3']),decode:r=>({...r,authority:'CALCULATED',note:'Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging.'})}],
 ['engineering.shelf_beam',{op:'shelf-beam',args:a=>fields(a,['span_mm','depth_mm','thickness_mm','total_load_N','elastic_modulus_MPa']),decode:r=>({...r,authority:'ENGINEERING_ESTIMATE',assumptions:['simply supported','uniform total load including relevant self-weight','linear elastic beam bending','effective modulus along span','no creep/shear/joint failure'],release:'NONE'})}],
 ['furniture.open_cabinet',{op:'open-cabinet',args:a=>fields(a,['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count']),decode:(r,a)=>cabinetFromNative(a,r)}],
 ['geometry.vector3_metrics',{op:'vector3-metrics',args:a=>[...tuple(a.a,3),...tuple(a.b,3)],decode:r=>({...r,authority:'CALCULATED'})}],
 ['linear.solve_dense',{op:'solve-dense',args:a=>{const n=a.matrix?.length;if(!Array.isArray(a.matrix)||!Number.isInteger(n)||n<1||n>16)throw Error('matrix order must be 1..16');return [n,...a.matrix.flatMap(row=>tuple(row,n)),...tuple(a.rhs,n)]},decode:r=>({...r,authority:'CALCULATED',note:'Backward residual checked; no condition-number or forward-error guarantee.'})}]
]);
export function backendPolicy(id){
 return commands.has(id)?(nativeOnly.has(id)?'native_required':'native_preferred'):'js_compatibility';
}
export async function resolveNativeKernel(){
 const explicit=process.env.I2P_NATIVE_KERNEL;
 if(explicit){
  if(!path.isAbsolute(explicit)||!(await fs.stat(explicit)).isFile())throw Error('I2P_NATIVE_KERNEL must be an operator-selected absolute executable path');
  return explicit;
 }
 const bin=process.platform==='win32'?'i2p-native.exe':'i2p-native';
 // A repository build or a packaged binary. Never select a command from the agent or PATH.
 const candidates=[new URL('../../../native/bin/'+bin,import.meta.url),
 new URL('../../../../../build/native/'+bin,import.meta.url),
 new URL('../../../../../build/native/Release/'+bin,import.meta.url)];
 for(const url of candidates){const file=fileURLToPath(url);if(await fs.stat(file).then(s=>s.isFile(),()=>false))return file;}
 return null;
}
export async function runNative(op,args,signal){
 const executable=await resolveNativeKernel();
 if(!executable)return null;
 const hash=await sha256File(executable);
 const opts={signal,timeout:15000,maxBuffer:32*1024*1024,windowsHide:true};
 const version=(await exec(executable,['--version'],opts)).stdout.trim();
 if(version!==NATIVE_VERSION)throw Error('native kernel version mismatch: expected '+NATIVE_VERSION);
 const values=args.map(v=>String(num(v)));
 const bulk=bulkOperations.has(op);
 const running=exec(executable,bulk?[op]:[op,...values],opts);
 if(bulk){running.child.stdin.on('error',()=>{});running.child.stdin.end(values.join(' ')+'\n');}
 const {stdout}=await running;
 const result=JSON.parse(stdout);
 if(!result||typeof result!=='object'||Array.isArray(result))throw Error('invalid native response');
 if(await sha256File(executable)!==hash)throw Error('native kernel changed during execution');
 return {result,execution_backend:{kind:'native_cpp',version,binary_sha256:hash}};
}
function finiteResult(value){
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('nonfinite native result');
 if(value&&typeof value==='object')for(const x of Object.values(value))finiteResult(x);
}
export async function executePreferredAlgorithm(id,inputs,{signal}={}){
 const entry=algorithmCatalog().find(a=>a.id===id),command=commands.get(id);
 if(!entry)return executeAlgorithm(id,inputs);
 const compat=()=>({...executeAlgorithm(id,inputs),execution_backend:{kind:'js_compatibility',reason:command?'native kernel not installed':'native port not implemented'}});
 if(!command)return compat();
 try{
  exact(inputs,entry.input_fields,'algorithm inputs');
  const values=command.args(inputs);
  const native=await runNative(command.op,values,signal);
  if(!native){
   if(nativeOnly.has(id)||process.env.I2P_REQUIRE_NATIVE==='1')return {ok:false,error:'NATIVE_KERNEL_REQUIRED',algorithm_id:id,algorithm_version:entry.version};
   return compat();
  }
  const result=command.decode?command.decode(native.result,inputs):native.result;
  finiteResult(result);
  // Old cabinet revision identity depends on identical values. Block divergence,
  // never silently fall back to the JS result. Other supported ports have parity tests.
  if(id==='furniture.open_cabinet'||id==='geometry.face_contacts'){
   const expected=executeAlgorithm(id,inputs);
   if(!expected.ok||JSON.stringify(result)!==JSON.stringify(expected.result))throw Error('native geometry differs from existing revision contract');
  }
  return {ok:true,algorithm_id:id,algorithm_version:entry.version,inputs,result,execution_backend:native.execution_backend,authority:'CALCULATED_OR_INFERRED_AS_DECLARED',production_release:'NONE'};
 }catch(e){
  return {ok:false,error:String(e.message||e).slice(0,500),algorithm_id:id,algorithm_version:entry.version,execution_backend:{kind:'native_execution_blocked'}};
 }
}
