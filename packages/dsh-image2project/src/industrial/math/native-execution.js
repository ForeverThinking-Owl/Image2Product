// Host transport for the single Python math registry; no JavaScript calculations.
import {readFileSync} from 'node:fs';
import {runMath} from '../python-domain.js';
const manifest=JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_math/registry/algorithms.json',import.meta.url),'utf8'));
const definitions=new Map(manifest.algorithms.map(a=>[a.id,a]));
if(definitions.size!==manifest.algorithms.length)throw Error('duplicate mathematical algorithm id');
export function mathDefinition(id){const record=definitions.get(id);return record?structuredClone(record):null}
export async function resolveNativeKernel(options={}){return (await runMath('native_probe',{},options)).path}
export async function runNative(operation,args,signal,options={}){
 if(operation!=='open-cabinet')throw Error('unsupported independent native check');
 return runMath('native_check',{algorithm_id:'furniture.open_cabinet',native_values:args},{...options,signal});
}
function finiteTree(value){
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('nonfinite mathematical result');
 if(value&&typeof value==='object')for(const item of Object.values(value))finiteTree(item);
}
async function execute(operation,id,inputs,options){
 const entry=mathDefinition(id);
 if(!entry)return {ok:false,error:'ALGORITHM_NOT_REGISTERED',algorithm_id:id,next:'Request a missing capability with the engineering inputs and evidence; do not invent a formula or execute generated code. Research is a separate development workflow.'};
 try{
  const routed=await runMath(operation,{algorithm_id:id,inputs},options);
  if(routed.route==='blocked')return {ok:false,error:routed.error,algorithm_id:id,algorithm_version:entry.version};
  if(routed.route!=='result'||!routed.execution_backend)throw Error('invalid Python math execution response');
  finiteTree(routed.result);
  return {ok:true,algorithm_id:id,algorithm_version:entry.version,inputs,result:routed.result,
          execution_backend:routed.execution_backend,authority:'CALCULATED_OR_INFERRED_AS_DECLARED',production_release:'NONE'};
 }catch(error){
  return {ok:false,error:String(error.message||error).slice(0,500),algorithm_id:id,algorithm_version:entry.version,
          execution_backend:{kind:'python_math_execution_blocked'}};
 }
}
export const executePreferredAlgorithm=(id,inputs,options={})=>execute('execute',id,inputs,options);
// Internal verification only: the public calculate tool never selects this route.
export const executeStandardAlgorithm=(id,inputs,options={})=>execute('execute_standard',id,inputs,options);
