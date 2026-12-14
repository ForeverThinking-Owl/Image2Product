// Pin the product and optional field separately. Files never come from host-supplied paths.
import path from 'node:path'
import {runConnector} from '../../python-domain.js'
import {bytes,sha,readRegular} from '../../product/store.js'
import {scope,inspect,publish} from './structure-cad.js'
import {structurePage} from './structure-viewer.js'
import {componentCad} from './component-cad.js'
import {surfaceCad} from './surface-cad.js'

async function parents(args,store,runsRoot){
  const {component_id,component_sha256,surface_id,surface_sha256,run_id}=args
  const context={store,runsRoot,check:true}
  const base=await componentCad({...context,args:{run_id,component_id,component_sha256}})
  let surface_folder=null
  if(surface_id!==undefined||surface_sha256!==undefined){
    const field=await surfaceCad({...context,args:{run_id,surface_id,surface_sha256}})
    surface_folder=path.dirname(field.receipt_file)
    const original=JSON.parse(await readRegular(surface_folder,field.files['request.json']))
    if(original.component_id!==component_id||original.component_sha256!==component_sha256)
      throw Error('The surface must refer to the same component candidate')
  }
  return {folder:path.dirname(base.receipt_file),pin:component_sha256,surface_folder,surface_pin:surface_sha256??null}
}

function contract(runsRoot,input){
  return {schema:'i2p-topology-candidate/1.0',
    artifacts:['request.json','plan.json','geometry.json','assembly.step','model.glb','exploded.svg',
      'report.json','topology.json','zones.csv','interfaces.csv','index.html'],
    summary:({target_id,basis,step_solids,interface_count,parent_mates,original_pattern_status})=>
      ({target_id,basis,step_solids,interface_count,parent_mates,original_pattern_status}),
    async page(read,assets){
      const {folder,pin}=input
      const raw=await readRegular(folder,path.join(folder,'receipt.json'),32768)
      const original=await readRegular(folder,path.join(folder,'model.glb'))
      if(sha(raw)!==pin||JSON.parse(raw).files['model.glb']!==sha(original))throw Error('Stale parent model')
      const geometry=JSON.parse(await read('geometry.json'))
      const target=JSON.parse(await read('report.json')).target_id
      return structurePage({assets,geometry,model:(await read('model.glb')).toString('base64'),
        fallback:(await read('exploded.svg')).toString('base64'),original:original.toString('base64'),target})
    },
    async verify(r,request,store){
      if((request.run_id??null)!==r.run_id)throw Error('Topology scope mismatch')
      await parents(request,store,runsRoot)
    }}
}

async function execute({args,config,store,runsRoot,signal},plan){
  if(args.design===null||(!plan&&!args.design))throw Error('Supply a topology design')
  const source_binding_sha256=store?sha(bytes(await store.source())):null
  const input=await parents(args,store,runsRoot)
  const generate=directory=>runConnector('topology_cad',{...input,directory,design:args.design??null,
    configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  if(plan){
    const result=await generate(null)
    await parents(args,store,runsRoot)
    return result
  }
  return publish({parent:await scope(store,runsRoot,true,'topology'),execute:generate,args,source_binding_sha256,
    store,signal,contract:contract(runsRoot,input)})
}

export const topologyPlan=context=>execute(context,true)

export async function topologyCad(context){
  const {check,args,store,runsRoot}=context
  let result
  if(check){
    const id=args.topology_id
    if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw Error('Invalid topology_id')
    result=await inspect(path.join(await scope(store,runsRoot,false,'topology'),id),id,args.topology_sha256,
      store,contract(runsRoot))
  }else result=await execute(context,false)
  const {preview_id,receipt_sha256,...rest}=result
  return {...rest,topology_id:preview_id,topology_sha256:receipt_sha256,manufacturing_status:'HOLD'}
}
