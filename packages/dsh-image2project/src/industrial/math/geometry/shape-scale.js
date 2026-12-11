// Uniform scaling of a generated shape, not measurement of an original object.
// The native dispatcher reuses the reviewed multiply/divide kernel.
import {finite,exact} from '../contracts.js';
import {mm} from '../units.js';
export const SHAPE_SCALE_AUTHORITY='GENERATED_SHAPE_NOMINAL_SUGGESTION';
export function shapeRatioInputs(a){
 exact(a,['anchor_mm','target_ratio','anchor_ratio'],'shape ratio inputs');
 return [mm(a.anchor_mm,'anchor_mm',1e-6),finite(a.target_ratio,'target_ratio',1e-6,1),finite(a.anchor_ratio,'anchor_ratio',1e-6,1)];
}
export function shapeRatioResult(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0)throw Error('invalid scaled shape dimension');
 return {value_mm:value,authority:SHAPE_SCALE_AUTHORITY,assumptions:['reviewed generated-shape axes','independent nominal or measured-reference anchor','uniform scaling; not an original-object measurement'],production_release:'NONE'};
}
export function scaleShapeRatio(a){
 const [anchor,target,reference]=shapeRatioInputs(a);
 return shapeRatioResult(anchor*target/reference);
}
