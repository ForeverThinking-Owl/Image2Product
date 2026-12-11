// Auditable, closed registry: no eval, dynamic code, web search or LLM arithmetic.
import {readFileSync} from 'node:fs';
import {exact} from './contracts.js';
import {scaleShapeRatio} from './geometry/shape-scale.js';
import {scalePlanarRatio,evenOpenings,centeredRow} from './geometry/planar.js';
import {orthographicBox,contactRectangles} from './geometry/boxes.js';
import {panelBlank} from './manufacturing/board.js';
import {panelMetrics} from './manufacturing/panel-metrics.js';
import {guillotinePlan,verifyGuillotine} from './manufacturing/guillotine.js';
import {simplySupportedShelf} from './structures/beam.js';
import {deriveCabinet} from '../industries/furniture/cabinet.js';
import {solveOpenCabinet} from '../industries/furniture/parameter-solver.js';
import {rectifyPlane} from './geometry/projective.js';
import {fitCabinetReference} from '../industries/furniture/reference-fit.js';
const implementations=new Map([
 ['geometry.planar_ratio',a=>scalePlanarRatio(a.anchor_mm,a.observed_px,a.anchor_px)],
 ['geometry.shape_ratio_scale',scaleShapeRatio],
 ['geometry.even_openings',a=>({value_mm:evenOpenings(a.span_mm,a.thickness_mm,a.divider_count)})],
 ['geometry.centered_row',a=>({positions_mm:centeredRow(a.span_mm,a.pitch_mm,a.count)})],
 ['geometry.orthographic_box',orthographicBox],
 ['geometry.face_contacts',contactRectangles],
 ['manufacturing.panel_blank',a=>panelBlank(a.finished_u_mm,a.finished_v_mm,a.bands)],
 ['manufacturing.panel_metrics',panelMetrics],
 ['engineering.shelf_beam',simplySupportedShelf],
 ['manufacturing.guillotine_plan',guillotinePlan],
 ['manufacturing.guillotine_verify',verifyGuillotine],
 ['furniture.open_cabinet',deriveCabinet],
 ['furniture.open_cabinet_preflight',a=>solveOpenCabinet(a.parameters)],
 ['vision.rectify_plane',rectifyPlane],
 ['furniture.open_cabinet_reference_fit',fitCabinetReference],
 ['linear.solve_dense',()=>({ok:false,error:'NATIVE_KERNEL_REQUIRED'})],
 ['geometry.vector3_metrics',()=>({ok:false,error:'NATIVE_KERNEL_REQUIRED'})]
]);
const manifest=JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_math/registry/algorithms.json',import.meta.url),'utf8'));
export const NATIVE_VERSION=manifest.native_version;
const registry=new Map(manifest.algorithms.map(a=>[a.id,a]));
if(registry.size!==manifest.algorithms.length||registry.size!==implementations.size||[...registry.keys()].some(id=>!implementations.has(id)))throw Error('math compatibility registry mismatch');
export function mathDefinition(id){const record=registry.get(id);return record?structuredClone(record):null}
export function algorithmCatalog(group){
 return [...registry.values()].filter(x=>!group||x.group===group).map(({backend_policy,native_operation,native_transport,input_adapter,fallback_backend,...meta})=>structuredClone(meta));
}
export function executeAlgorithm(id,inputs){
 const entry=registry.get(id);
 if(!entry)return {ok:false,error:'ALGORITHM_NOT_REGISTERED',algorithm_id:id,next:'Request a missing capability with the engineering inputs and evidence; do not invent a formula or execute generated code. Research is a separate development workflow.'};
 try{
  exact(inputs,entry.input_fields,'algorithm inputs');
  const result=implementations.get(id)(inputs);
  if(result?.ok===false)return {ok:false,error:result.error,algorithm_id:id,algorithm_version:entry.version};
  return {ok:true,algorithm_id:id,algorithm_version:entry.version,inputs,result,authority:'CALCULATED_OR_INFERRED_AS_DECLARED',production_release:'NONE'};
 }catch(e){return {ok:false,error:String(e.message||e),algorithm_id:id,algorithm_version:entry.version}}
}
