// Validate the live source or pinned snapshots on both sides of a read-only handoff.
import path from 'node:path'
import {runConnector} from '../../python-domain.js'
import {bytes,sha} from '../../product/store.js'
import {scope,structureCad} from './structure-cad.js'
import {structureProcess} from './structure-process.js'
import {structurePackage} from './structure-package.js'

export async function structureWorkflow(context){
  const {args,store,runsRoot,config,signal}=context
  const {run_id,source_binding_sha256,...request}=args
  let folder=null,source=null,validate
  if(Object.hasOwn(request,'resume')){
    if(source_binding_sha256!==undefined)throw Error('Resume uses the original pinned source')
    const pins=request.resume
    if(!pins||typeof pins!=='object'||Array.isArray(pins))throw Error('Expected receipt pairs')
    const check=Object.hasOwn(pins,'package_id')?structurePackage:
      Object.hasOwn(pins,'study_id')?structureProcess:structureCad
    validate=()=>check({...context,check:true,args:pins})
    await validate()
    folder=path.join(await scope(store,runsRoot,false),pins.preview_id)
  }else if(store){
    source=await store.discoverySource()
    if(source.source_binding_sha256!==source_binding_sha256)throw Error('Refresh the recognition guide binding')
    validate=async()=>{
      if(sha(bytes(await store.source()))!==source_binding_sha256)throw Error('Source changed during handoff')
    }
  }else if(source_binding_sha256!==undefined)throw Error('Source binding requires run_id')
  const result=await runConnector('structure_workflow',{request,folder,source,
    configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  if(validate)await validate()
  return result
}
