// Auditable, closed registry: no eval, dynamic code, web search or LLM arithmetic.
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
const registry=new Map();
function add(id,group,keys,description,formula,assumptions,fn,source=null){
 if(registry.has(id))throw Error('duplicate algorithm '+id);
 registry.set(id,{id,group,version:'1.0.0',status:'implemented',input_fields:keys,description,formula,assumptions,source,fn});
}
add('geometry.planar_ratio','vision',['anchor_mm','observed_px','anchor_px'],'Same-plane proportional dimension suggestion','L=Lref*p/pref',['same plane','perspective corrected','not calibrated measurement'],a=>scalePlanarRatio(a.anchor_mm,a.observed_px,a.anchor_px),'https://www.robots.ox.ac.uk/~vgg/publications/2000/Criminisi00a/');
add('geometry.shape_ratio_scale','geometry',['anchor_mm','target_ratio','anchor_ratio'],'Scale a reviewed generated-shape ratio from an independent dimension','L = L_anchor * r_target / r_anchor',['normalized positive ratios in [1e-6,1]','semantic axes reviewed','uniform design scaling; not a measurement of the original'],scaleShapeRatio);
add('geometry.even_openings','geometry',['span_mm','thickness_mm','divider_count'],'Equal clear openings','clear=(span-n*t)/(n+1)',['parallel equal-thickness dividers'],a=>({value_mm:evenOpenings(a.span_mm,a.thickness_mm,a.divider_count)}));
add('geometry.centered_row','geometry',['span_mm','pitch_mm','count'],'Centered hole row','x_i=(span-(n-1)*pitch)/2+i*pitch',['center distances only','no edge-strength guarantee'],a=>({positions_mm:centeredRow(a.span_mm,a.pitch_mm,a.count)}));
add('geometry.orthographic_box','geometry',['origin_mm','size_mm'],'Three orthographic projections of an axis-aligned box','(x,z),(y,z),(x,y)',['axis-aligned boxes','not hidden-line drawing'],orthographicBox);
add('geometry.face_contacts','assembly',['parts'],'Nominal panel intersections and contact faces','interval intersections; area=overlap_u*overlap_v',['axis-aligned boxes','no physical joint calculation'],contactRectangles);
add('manufacturing.panel_blank','manufacturing',['finished_u_mm','finished_v_mm','bands'],'Panel blank with explicit additive edge bands','Ublank=Ufinished-b_uMin-b_uMax; similarly V',['additive edge bands','no automatic trim allowance'],a=>panelBlank(a.finished_u_mm,a.finished_v_mm,a.bands));
add('manufacturing.panel_metrics','materials',['u_mm','v_mm','thickness_mm','density_kg_m3'],'Rectangular panel area, perimeter, volume and mass','A=uv; P=2(u+v); V=uvt; m=V*rho*10^-9',['uniform rectangular panel','actual density required'],panelMetrics);
add('engineering.shelf_beam','structures',['span_mm','depth_mm','thickness_mm','total_load_N','elastic_modulus_MPa'],'Idealized simply supported shelf deflection and bending stress','I=bt^3/12; delta=5wL^4/(384EI); sigma=(wL^2/8)*(t/2)/I',['linear elastic','simply supported','uniform total load','no creep/joint/racking analysis'],simplySupportedShelf,'https://research.fs.usda.gov/fpl/wood-handbook');
add('manufacturing.guillotine_plan','manufacturing',['stock','pieces'],'Greedy guillotine cutting plan for equal material and thickness','recursive full-length splits with kerf; greedy best-fit free leaf',['explicit trim/kerf/orientation','one material/thickness per job','no optimality or machine-execution claim'],guillotinePlan,'https://github.com/fontanf/packingsolver');
add('manufacturing.guillotine_verify','validation',['stock','pieces','sheets'],'Independent cutting-tree, inventory, dimensions and area validation','Ausable=Aparts+Akerf+Afree',['rectangular stock and full-length cut tree','not machine safety validation'],verifyGuillotine);
add('furniture.open_cabinet','furniture',['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count'],'Open cabinet with equal shelf spacing','inner=W-2t; body=D-b; clear=(H-(n+2)t)/(n+1)',['full-height sides','inset top/bottom/fixed shelves','optional applied back','nominal geometry only'],deriveCabinet);
add('furniture.open_cabinet_preflight','furniture',['parameters'],'Partial cabinet parameter solving and conflict diagnosis','same open-cabinet constraints and registered full geometry; derive only known values',['unknown values absent or null','nominal targets only','geometry solved is not user approval or manufacturing verification'],a=>solveOpenCabinet(a.parameters));
add('vision.rectify_plane','vision',['image_width_px','image_height_px','quad_px','points_px'],'Four-point projective plane rectification (unit plane)','p~H[u,v,1]; solve normalized linear constraints and invert H',['coplanar annotated points','convex ordered quadrilateral','unit coordinates are not metric aspect'],rectifyPlane,'https://docs.opencv.org/4.x/d9/dab/tutorial_homography.html');
add('furniture.open_cabinet_reference_fit','furniture',['image_width_px','image_height_px','observation','known_parameters'],'Open cabinet reference-image fitting and nominal parameter suggestions','rectify front; calibrated K^-1H column norms yield aspect; check visible shelf gaps; anchor scale',['host annotations not segmentation','calibrated zero-skew undistorted image or verified front-parallel square pixels for aspect','explicit known anchor','nominal suggestions only'],fitCabinetReference,'https://www.robots.ox.ac.uk/~vgg/publications/2000/Criminisi00a/');
// These algorithms are executable only through the native dispatcher.
add('linear.solve_dense','linear_algebra',['matrix','rhs'],'Small dense linear equality system','Ax=b; row scaling, partial pivoting and backward residual',['square system of order 1..16','reject singular or numerically unstable pivots','backward error is not a condition-number bound'],()=>({ok:false,error:'NATIVE_KERNEL_REQUIRED'}));
add('geometry.vector3_metrics','geometry',['a','b'],'Three-dimensional vector metrics','dot, cross, Euclidean norms and distance',['finite Cartesian vectors in consistent units','not a measurement or coordinate calibration'],()=>({ok:false,error:'NATIVE_KERNEL_REQUIRED'}));
export function algorithmCatalog(group){return [...registry.values()].filter(x=>!group||x.group===group).map(({fn,...meta})=>meta)}
export function executeAlgorithm(id,inputs){
 const entry=registry.get(id);
 if(!entry)return {ok:false,error:'ALGORITHM_NOT_REGISTERED',algorithm_id:id,next:'Request a missing capability with the engineering inputs and evidence; do not invent a formula or execute generated code. Research is a separate development workflow.'};
 try{
  exact(inputs,entry.input_fields,'algorithm inputs');
  const result=entry.fn(inputs);
  if(result?.ok===false)return {ok:false,error:result.error,algorithm_id:id,algorithm_version:entry.version};
  return {ok:true,algorithm_id:id,algorithm_version:entry.version,inputs,result,authority:'CALCULATED_OR_INFERRED_AS_DECLARED',production_release:'NONE'};
 }catch(e){return {ok:false,error:String(e.message||e),algorithm_id:id,algorithm_version:entry.version}}
}
