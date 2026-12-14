// The G2 parent is optional. A run-bound candidate must keep its original G2 pins.
import path from 'node:path'
import {runConnector} from '../../python-domain.js'
import {bytes,sha,digest,atomic,readRegular} from '../../product/store.js'
import {scope,inspect,publish} from './structure-cad.js'

const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id)

async function parent(args,store,runsRoot){
  const {preview_id:id,receipt_sha256:pin}=args
  // A reviewed component assembly can bind directly to a discovery source.
  // The public G8 input schema never accepts this context.
  if(args.design_context!==undefined){
    const context=args.design_context
    if(context?.schema_version!=='i2p-design/1.0'||!digest(context.plan_sha256)||
       context.source_binding_sha256!==(store?sha(bytes(await store.source())):null))
      throw Error('Invalid or stale design context')
    if(id===undefined&&pin===undefined)return {folder:null,pin:null}
  }
  if(!store&&id===undefined&&pin===undefined)return {folder:null,pin:null}
  if(!valid(id)||!digest(pin))throw Error('Supply both G2 preview_id and receipt_sha256')
  const folder=path.join(await scope(store,runsRoot,false),id)
  await inspect(folder,id,pin,store)
  return {folder,pin}
}

function contract(runsRoot){
  return {schema:'i2p-component-candidate/1.0',
    artifacts:['request.json','geometry.json','assembly.step','model.glb','exploded.svg','report.json',
      'layers.csv','materials.csv','index.html'],
    async verify(r,args,store){
      if((args.run_id??null)!==r.run_id)throw Error('Component scope mismatch')
      await parent(args,store,runsRoot)
    }}
}

async function components({args,config,store,runsRoot,signal,engineering},plan){
  const source_binding_sha256=store?sha(bytes(await store.source())):null
  const input=await parent(args,store,runsRoot)
  if(args.recipe===null||(!plan&&!args.recipe))throw Error('Supply a component recipe')
  const execute=directory=>runConnector('component_cad',{...input,directory,fabrication:args.design_context?args.fabrication:undefined,recipe:args.recipe??null,
    configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  if(plan){
    const result=await execute(null)
    if(input.folder)await parent(args,store,runsRoot)
    return result
  }
  const folder=await scope(store,runsRoot,true,'component')
  const generate=async directory=>{
    const result=await execute(directory)
    if(engineering){
      const file=path.join(directory,'report.json')
      const data=await readRegular(directory,file)
      if(sha(data)!==result.files['report.json'])throw Error('Component report changed')
      const report=JSON.parse(data)
      if(report.unconfirmed_box_contacts.length)throw Error('Unverified interface in panel assembly')
      const updated=bytes({...report,engineering})
      await atomic(file,updated)
      result.files['report.json']=sha(updated)
    }
    return result
  }
  return publish({parent:folder,execute:generate,args,source_binding_sha256,store,signal,
    layout:'component_assembly',contract:contract(runsRoot)})
}

export const componentAssembly=context=>components(context,true)

export async function componentCad(context){
  const {args,check,store,runsRoot}=context
  let result
  if(check){
    const id=args.component_id
    if(!valid(id))throw Error('Invalid component_id')
    const folder=path.join(await scope(store,runsRoot,false,'component'),id)
    result=await inspect(folder,id,args.component_sha256,store,contract(runsRoot))
  }else result=await components(context,false)
  const {preview_id,receipt_sha256,...rest}=result
  return {...rest,component_id:preview_id,component_sha256:receipt_sha256,manufacturing_status:'HOLD'}
}
