// Independent nominal-geometry check before professional CAD execution.
import {runNative} from '../../math/native-execution.js';
const near=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b));
export async function checkNativeCabinet(model,signal,options={}){
 const p=model.nominal_inputs;
 const native=await runNative('open-cabinet',['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count'].map(k=>p[k]),signal,options);
 if(!native){
  if(process.env.I2P_REQUIRE_NATIVE==='1')throw Error('NATIVE_KERNEL_REQUIRED');
  return {status:'COMPATIBILITY_JS_ONLY',reason:'Native kernel not installed; native parity not checked.'};
 }
 const actual=native.result;
 if(actual.kernel_version!=='0.5.0'||!Array.isArray(actual.parts)||actual.parts.length!==model.parts.length)throw Error('native cabinet inventory mismatch');
 for(const k of ['internal_width_mm','body_depth_mm','clear_opening_mm','solid_volume_mm3'])if(!near(actual[k],model.derived[k]))throw Error('native derived value differs: '+k);
 for(let i=0;i<model.parts.length;i++){
  const a=actual.parts[i],b=model.parts[i];
  if(a.id!==b.id||!['origin_mm','size_mm'].every(k=>['x','y','z'].every(axis=>near(a[k]?.[axis],b[k][axis]))))throw Error('native panel geometry differs: '+b.id);
 }
 return {status:'PASS',kernel_version:native.execution_backend.version,binary_sha256:native.execution_backend.binary_sha256,scope:'Nominal cabinet geometry parity; not a production validation.'};
}
