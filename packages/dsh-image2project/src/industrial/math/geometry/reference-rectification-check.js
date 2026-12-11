// Run the existing native-preferred projective kernel on the actual annotated
// plane and independently compare with the Python standard-library calculation.
// This does not establish that the host's pixel labels are semantically correct.
import {executePreferredAlgorithm,executeStandardAlgorithm} from '../native-execution.js';

const algorithm='vision.rectify_plane';
function compare(a,b){
 if(typeof b==='number'){
  if(typeof a!=='number'||!Number.isFinite(a)||Math.abs(a-b)>1e-10*Math.max(1,Math.abs(b)))throw Error('reference rectification backend disagreement');
 }else if(Array.isArray(b)){
  if(!Array.isArray(a)||a.length!==b.length)throw Error('reference rectification backend shape mismatch');
  b.forEach((v,i)=>compare(a[i],v));
 }else if(a!==b)throw Error('reference rectification backend metadata mismatch');
}

export async function checkReferenceRectification(input,analysis,{signal,configured,execute=executePreferredAlgorithm}={}){
 const {image_width_px:w,image_height_px:h,observation:o}=input;
 const front=o.front_quad_px,side=o.right_quad_px;
 // Only compare edge points actually accepted by the reference fit.
 const accepted=analysis.geometry.thickness_fractions.length>0||analysis.rectified_shelf_rows.length>0;
 const edges=accepted?[...Object.values(o.inner_edges??{}),...(o.shelves??[]).flatMap(s=>[s.top,s.bottom])].filter(e=>Array.isArray(e)).flat():[];
 const planes=[['front',front,[...front,...edges]],...(side?[['right',side,[...side]]]:[])];
 const checks=[];
 for(const [face,quad,points] of planes){
  const args={image_width_px:w,image_height_px:h,quad_px:quad,points_px:points};
  const expected=await executeStandardAlgorithm(algorithm,args,{signal,configured});
  if(!expected.ok)throw Error('reference rectification standard-library check failed: '+expected.error);
  const actual=await execute(algorithm,args,{signal,configured});
  if(!actual.ok)throw Error('reference rectification execution blocked: '+actual.error);
  for(const key of ['rectified_uv','unit_to_image_matrix','corner_mapping_error_px','authority','note'])compare(actual.result[key],expected.result[key]);
  checks.push({face,algorithm_id:actual.algorithm_id,algorithm_version:actual.algorithm_version,point_count:points.length,execution_backend:actual.execution_backend,authority:'NUMERICAL_PARITY_ONLY_NOT_PIXEL_ACCURACY'});
 }
 return checks;
}
