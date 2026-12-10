// Native executable chosen by the operator, never by untrusted tool arguments.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {sha256File} from '../../../paths.js';
const exec=promisify(execFile);
const near=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b));
export async function checkNativeCabinet(model,signal){
 const executable=process.env.I2P_NATIVE_KERNEL;
 if(!executable)return {status:'COMPATIBILITY_JS_ONLY',reason:'Native executable not configured; native parity not checked.'};
 if(!path.isAbsolute(executable)||!(await fs.stat(executable)).isFile())throw Error('I2P_NATIVE_KERNEL must be an operator-selected absolute executable path');
 const hash=await sha256File(executable),opts={signal,timeout:10000,maxBuffer:512*1024,windowsHide:true};
 const version=(await exec(executable,['--version'],opts)).stdout.trim();
 if(version!=='i2p-native/0.1.0')throw Error('native kernel version mismatch; review the new implementation before use');
 const p=model.nominal_inputs;
 const {stdout}=await exec(executable,['open-cabinet',...['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count'].map(k=>String(p[k]))],opts);
 const actual=JSON.parse(stdout);
 if(actual.kernel_version!=='0.1.0'||!Array.isArray(actual.parts)||actual.parts.length!==model.parts.length)throw Error('native cabinet inventory mismatch');
 for(const k of ['internal_width_mm','body_depth_mm','clear_opening_mm','solid_volume_mm3'])if(!near(actual[k],model.derived[k]))throw Error('native derived value differs: '+k);
 for(let i=0;i<model.parts.length;i++){
  const a=actual.parts[i],b=model.parts[i];
  if(a.id!==b.id||!['origin_mm','size_mm'].every(k=>['x','y','z'].every(axis=>near(a[k]?.[axis],b[k][axis]))))throw Error('native panel geometry differs: '+b.id);
 }
 if(await sha256File(executable)!==hash)throw Error('native kernel changed during execution');
 return {status:'PASS',kernel_version:version,binary_sha256:hash,scope:'Nominal cabinet geometry parity; not a production validation.'};
}
