// Native-first execution boundary; the closed registry owns public contracts.
// Only fixed commands and finite typed numeric arguments reach the executable.
import {runMath} from '../python-domain.js';
import {exact,identifier} from './contracts.js';
import {planInput,planOutput,verifyInput,verifyOutput} from './manufacturing/native-guillotine.js';
import {nativePreflightInput,nativePreflightResult} from '../industries/furniture/parameter-solver.js';
import {mathDefinition,executeAlgorithm,NATIVE_VERSION} from './registry.js';
import {cabinetFromNative} from '../industries/furniture/cabinet.js';
export {NATIVE_VERSION};
const num=v=>{if(typeof v!=='number'||!Number.isFinite(v))throw Error('finite number required');return v};
const tuple=(v,n)=>{if(!Array.isArray(v)||v.length!==n)throw Error('invalid numeric array');return v.map(num)};
const xyz=v=>{exact(v,['x','y','z'],'Cartesian coordinates');return [v.x,v.y,v.z].map(num)};
const fields=(v,keys)=>keys.map(k=>num(v[k]));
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
const commands=new Map([
 ['manufacturing.guillotine_plan',{op:'guillotine-plan',args:planInput,decode:planOutput}],
 ['manufacturing.guillotine_verify',{op:'guillotine-verify',args:verifyInput,decode:verifyOutput}],
 ['vision.rectify_plane',{op:'rectify-plane',args:rectificationInput,decode:rectificationOutput}],
 ['furniture.open_cabinet_preflight',{op:'cabinet-preflight',args:a=>nativePreflightInput(a.parameters),decode:(r,a)=>nativePreflightResult(a.parameters,r)}],
 ['geometry.face_contacts',{op:'face-contacts',args:contactInput,decode:contactOutput}],
 ['furniture.open_cabinet',{op:'open-cabinet',args:a=>fields(a,['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count']),decode:(r,a)=>cabinetFromNative(a,r)}],
]);
export function backendPolicy(id){return mathDefinition(id)?.backend_policy??'js_compatibility'}
export async function resolveNativeKernel(options={}){return (await runMath('native_probe',{},options)).path}
export async function runNative(op,args,signal,options={}){
 if(op!=='open-cabinet')throw Error('unsupported independent native check');
 return runMath('native_check',{algorithm_id:'furniture.open_cabinet',native_values:args},{...options,signal});
}
function finiteResult(value){
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('nonfinite native result');
 if(value&&typeof value==='object')for(const x of Object.values(value))finiteResult(x);
}
export async function executePreferredAlgorithm(id,inputs,options={}){
 const entry=mathDefinition(id);
 if(!entry)return executeAlgorithm(id,inputs);
 const command=commands.get(id);
 try{
  exact(inputs,entry.input_fields,'algorithm inputs');
  let request={algorithm_id:id,inputs};
  if(entry.input_adapter==='host_native'){
   if(!command)throw Error('missing reviewed host native adapter');
   // Preserve the typed legacy adapter without duplicating deep cut-tree JSON.
   request={algorithm_id:id,host_fields:Object.keys(inputs),native_values:command.args(inputs)};
  }
  const routed=await runMath('execute',request,options);
  if(routed.route==='blocked')return {ok:false,error:routed.error,algorithm_id:id,algorithm_version:entry.version};
  if(routed.route==='compatibility')return {...executeAlgorithm(id,inputs),execution_backend:{kind:'js_compatibility',reason:routed.reason}};
  if(!['result','native_transport'].includes(routed.route))throw Error('invalid math dispatch route');
  const result=routed.route==='native_transport'&&command?.decode?command.decode(routed.result,inputs):routed.result;
  finiteResult(result);
  // Retain exact historical geometry comparison for content-addressed revisions.
  if(id==='furniture.open_cabinet'||id==='geometry.face_contacts'){
   const expected=executeAlgorithm(id,inputs);
   if(!expected.ok||JSON.stringify(result)!==JSON.stringify(expected.result))throw Error('native geometry differs from existing revision contract');
  }
  return {ok:true,algorithm_id:id,algorithm_version:entry.version,inputs,result,execution_backend:routed.execution_backend,authority:'CALCULATED_OR_INFERRED_AS_DECLARED',production_release:'NONE'};
 }catch(e){
  return {ok:false,error:String(e.message||e).slice(0,500),algorithm_id:id,algorithm_version:entry.version,execution_backend:{kind:'native_execution_blocked'}};
 }
}
