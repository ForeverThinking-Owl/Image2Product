// Read-only host transport. The same vocabulary drives the tool schemas and the Python rules.
import {readFileSync} from 'node:fs'
import {runDomain} from '../python-domain.js'
import {bytes, sha} from './store.js'

const book = JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_domain/discovery.json',import.meta.url),'utf8'))
const object = (properties,required=[]) => ({type:'object',additionalProperties:false,properties,required})
const list = (items,maxItems,minItems=0) => ({type:'array',items,minItems,maxItems})
const string = (maxLength=128) => ({type:'string',minLength:1,maxLength})
const choice = values => ({type:'string',enum:values})
const host = {
  ...object(Object.fromEntries(book.capabilities.map(key=>[key,{type:['boolean','null']}]))),
  description:'Current session only. Omit unknowns. These declarations grant no access or authorization.'
}
const state = choice(book.states)
const bbox = {...list({type:'number',minimum:0,maximum:1},4,4),
  description:'Normalized original image [left, top, right, bottom], with origin at the upper left.'}
const part = object({
  id:string(),role:choice(Object.keys(book.roles)),state,name:string(240),bbox_normalized:bbox,
  count:{type:'integer',minimum:1,maximum:10000,description:'Visible or user-reported count only.'}
},['id','role','state'])
const relation = object({from:string(),relation:choice(book.relations),to:string(),state},
  ['from','relation','to','state'])
const label = object({text:string(240),unit:choice(['unknown','mm','cm','m','in']),
  state:choice(['VISIBLE','USER_REPORTED'])},['text','state'])
const family = {...choice(Object.keys(book.families)),description:'Optional hypothesis. Omit if unsure.'}
const subject = object({
  id:string(),name:string(240),family,bbox_normalized:bbox,
  parts:list(part,48),relations:list(relation,96),labels:list(label,8)
},['id','name'])

export function registerDiscovery({register,config,productStore,output,safeResult,runIdSchema}) {
  function expose(operation, description, parameters) {
    register({
      name:'i2p_'+operation,description,parameters,output,isConcurrencySafe:true,
      async execute(args,exec) {
        return safeResult(async()=>{
          // Native hosts may bypass the portable JSON schema validator.
          if(Object.keys(args).some(key=>!Object.hasOwn(parameters.properties,key)))throw Error('Unexpected discovery input')
          const {run_id,source_binding_sha256,...input}=args
          let store
          if(run_id!==undefined){
            store=await productStore(args,exec)
            input.source=await store.discoverySource()
            if(operation==='product_analysis'&&source_binding_sha256!==input.source.source_binding_sha256)
              throw Error('Missing or stale source binding. Refresh i2p_recognition_guide.')
          }else if(source_binding_sha256!==undefined)throw Error('Source binding requires run_id')
          const result=await runDomain(operation,input,{configured:config.pythonPath,signal:exec?.signal})
          if(store&&sha(bytes(await store.source()))!==input.source.source_binding_sha256)
            throw Error('Project evidence changed during discovery')
          return result
        })
      }
    })
  }
  expose('host_capabilities',
    'Choose how to gather product evidence from session capabilities. Declarations only. Does not probe tools, send files or grant consent.',
    object({host}))
  expose('recognition_guide',
    'Get part roles, relation types, alternative structures and questions for one family or the full catalog. With run_id, read the current archived image identity and recognition scope.',
    object({host,run_id:runIdSchema,family}))
  expose('product_analysis',
    'Review one or more products before selecting a furniture profile. Supply parts, links and verbatim labels. VISIBLE requires host.inspect_image=true, run_id and the current guide binding. Use USER_REPORTED for actual user statements. Returns evidence gaps and candidate structures only.',
    object({host,run_id:runIdSchema,
      source_binding_sha256:{...string(64),minLength:64,pattern:'^[0-9a-f]{64}$'},
      subjects:list(subject,16,1)},['subjects']))
}
