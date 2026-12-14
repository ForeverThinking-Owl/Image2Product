// Host transport for isolated G9 studies. Never import host-provided file paths.
import path from 'node:path'
import {runConnector} from '../../python-domain.js'
import {bytes,sha} from '../../product/store.js'
import {scope,inspect,publish} from './structure-cad.js'
import {componentCad} from './component-cad.js'
import {surfacePage} from './surface-viewer.js'

const files=['request.json','study.json','free.step','free.glb','panels.svg','panels.csv','field.csv','report.json','index.html']
const inventory=loaded=>loaded?[...files,'compressed.step','compressed.glb']:files

async function reference(args,store,runsRoot){
  const {component_id,component_sha256,run_id}=args
  if(!store&&component_id===undefined&&component_sha256===undefined)return {folder:null,pin:null}
  const checked=await componentCad({args:{component_id,component_sha256,run_id},store,runsRoot,check:true})
  return {folder:path.dirname(checked.receipt_file),pin:component_sha256}
}

function contract(runsRoot,loaded){
  return {schema:'i2p-surface-candidate/1.0',artifacts:inventory(loaded),page:surfacePage,
    inventory:r=>inventory(Object.hasOwn(r.files,'compressed.step')),
    summary:({pattern_status,response_status,exceeded})=>({pattern_status,response_status,exceeded}),
    async verify(r,request,store){
      if((request.run_id??null)!==r.run_id||!!request.study.compression!==Object.hasOwn(r.files,'compressed.step'))
        throw Error('Inconsistent surface scope or states')
      await reference(request,store,runsRoot)
    }}
}

async function execute({args,config,store,runsRoot,signal},plan){
  if(args.study===null||(!plan&&!args.study))throw Error('Supply a surface study')
  const source_binding_sha256=store?sha(bytes(await store.source())):null
  const input=await reference(args,store,runsRoot)
  const generate=directory=>runConnector('surface_cad',{...input,directory,options:args.study??null,
    configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  if(plan){
    const result=await generate(null)
    if(input.folder)await reference(args,store,runsRoot)
    return result
  }
  return publish({parent:await scope(store,runsRoot,true,'surface'),execute:generate,args,source_binding_sha256,
    store,signal,contract:contract(runsRoot,!!args.study.compression)})
}

export const surfaceStudy=context=>execute(context,true)

export async function surfaceCad(context){
  const {check,args,store,runsRoot}=context
  let result
  if(check){
    const id=args.surface_id
    if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw Error('Invalid surface_id')
    result=await inspect(path.join(await scope(store,runsRoot,false,'surface'),id),id,args.surface_sha256,store,contract(runsRoot))
  }else result=await execute(context,false)
  const {preview_id,receipt_sha256,...rest}=result
  return {...rest,surface_id:preview_id,surface_sha256:receipt_sha256,manufacturing_status:'HOLD'}
}
