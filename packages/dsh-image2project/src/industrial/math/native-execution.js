// Thin Node host bridge. Python owns algorithm contracts, codecs and backend selection.
import {runMath} from '../python-domain.js';
import {mathDefinition,executeAlgorithm,NATIVE_VERSION} from './registry.js';
export {NATIVE_VERSION};
export function backendPolicy(id){return mathDefinition(id)?.backend_policy??'unregistered'}
export async function resolveNativeKernel(options={}){return (await runMath('native_probe',{},options)).path}
export async function runNative(operation,args,signal,options={}){
 if(operation!=='open-cabinet')throw Error('unsupported independent native check');
 return runMath('native_check',{algorithm_id:'furniture.open_cabinet',native_values:args},{...options,signal});
}
function finiteTree(value){
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('nonfinite mathematical result');
 if(value&&typeof value==='object')for(const item of Object.values(value))finiteTree(item);
}
export async function executePreferredAlgorithm(id,inputs,options={}){
 const entry=mathDefinition(id);
 if(!entry)return executeAlgorithm(id,inputs);
 try{
  const routed=await runMath('execute',{algorithm_id:id,inputs},options);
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
