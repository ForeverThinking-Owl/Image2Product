import {mm} from '../units.js';
function simplySupportedShelf({span_mm,depth_mm,thickness_mm,total_load_N,elastic_modulus_MPa}){
  const L=mm(span_mm,'span_mm',0.000001),b=mm(depth_mm,'depth_mm',0.000001),t=mm(thickness_mm,'thickness_mm',0.000001);
  if(!Number.isFinite(total_load_N)||total_load_N<0||!Number.isFinite(elastic_modulus_MPa)||elastic_modulus_MPa<=0)throw Error('explicit total load N and elastic modulus MPa required');
  const I=b*t**3/12,w=total_load_N/L;
  const result={second_moment_mm4:I,uniform_load_N_per_mm:w,max_deflection_mm:5*w*L**4/(384*elastic_modulus_MPa*I),max_bending_stress_MPa:(w*L**2/8)*(t/2)/I};
  if(!Object.values(result).every(Number.isFinite))throw Error('nonfinite result');
  return {...result,authority:'ENGINEERING_ESTIMATE',assumptions:['simply supported','uniform total load including relevant self-weight','linear elastic beam bending','effective modulus along span','no creep/shear/joint failure'],release:'NONE'};
}
export {simplySupportedShelf};
