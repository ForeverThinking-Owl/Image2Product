// Read-only host transport. The same vocabulary drives the tool schemas and the Python rules.
import {readFileSync} from 'node:fs'
import {structureCad} from '../connections/software/structure-cad.js'
import {runDomain} from '../python-domain.js'
import {bytes, sha} from './store.js'

const book = JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_domain/discovery.json',import.meta.url),'utf8'))
const layouts = JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_domain/structure_layouts.json',import.meta.url),'utf8'))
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

const triplet = items => list(items,3,3)
const member = object({
  id:string(40),kind:choice(['panel','post','rail','block']),role:choice(Object.keys(book.roles)),
  size:triplet(string()),relative_to:string(40),align:triplet(choice(['min','center','max','before','after'])),
  offset:triplet(string())
},['id','kind','role','size','relative_to','align','offset'])
const endpoints = {from:string(40),to:string(40)}
const definition = object({
  members:list(member,64,2),
  connections:list(object({...endpoints,relation:choice(['supported_by','attached_to'])},['from','to','relation']),256,1),
  clearances:list(object({...endpoints,axis:choice(['x','y','z']),minimum:string()},['from','to','axis','minimum']),128)
},['members','connections','clearances'])
const dimensions = {type:'object',maxProperties:64,additionalProperties:object({
  value_mm:{type:'number',minimum:0,maximum:100000},basis:choice(['USER_TARGET','DESIGN_PROPOSAL']),reason:string(240)
},['value_mm','basis','reason']),description:'Named nominal dimensions. Omit unresolved keys. Never promote unverified labels to targets.'}

export function registerDiscovery({register,config,resolveEnv,productStore,output,safeResult,runIdSchema}) {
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
            if(operation!=='recognition_guide'&&source_binding_sha256!==input.source.source_binding_sha256)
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
  const binding = {...string(64),minLength:64,pattern:'^[0-9a-f]{64}$'}
  expose('host_capabilities',
    'Choose how to gather product evidence from session capabilities. Declarations only. Does not probe tools, send files or grant consent.',
    object({host}))
  expose('recognition_guide',
    'Get part roles, relation types, alternative structures and questions for one family or the full catalog. With run_id, read the current archived image identity and recognition scope.',
    object({host,run_id:runIdSchema,family}))
  const proposal = {layout:choice([...Object.keys(layouts),'custom']),definition,parameters:dimensions,
    subject,host,run_id:runIdSchema,source_binding_sha256:binding}
  const profile = object({type:choice(['box','cylinder','rounded_rectangle','polygon']),
    radius_mm:{type:'number',minimum:0.01},points_mm:list(list({type:'number'},2,2),32,3)},['type'])
  const profiles = {type:'object',additionalProperties:profile,
    description:'Optional member ID to vertical extrusion profile. Default box. Use equal XY spans for a cylinder.'}
  function cadTool(check,description,parameters) {
    register({name:check?'i2p_structure_cad_check':'i2p_structure_cad',description,parameters,output,
      isConcurrencySafe:()=>check,timeoutMs:260000,
      async execute(args,exec){
        return safeResult(async()=>{
          if(Object.keys(args).some(k=>!Object.hasOwn(parameters.properties,k)))throw Error('Unexpected structure CAD input')
          const store=args.run_id===undefined?null:await productStore(args,exec)
          const {runsRoot}=await resolveEnv(exec)
          const run=()=>structureCad({args,check,config,store,runsRoot,signal:exec?.signal})
          return store&&!check?store.locked(run):run()
        })
      }
    })
  }
  cadTool(false,'Rebuild a complete G1 proposal and export local concept STEP, GLB, exploded SVG and interactive HTML. No production approval or Product IR revision.',
    object({...proposal,profiles},['layout','parameters']))
  cadTool(true,'Verify the pinned receipt and all local candidate files against the current source. No CAD execution.',
    object({run_id:runIdSchema,preview_id:string(32),receipt_sha256:binding},['preview_id','receipt_sha256']))
  expose('structure_draft',
    'Draft a rectangular concept. Start with layout alone for required parameters and an editable definition. Use custom with a definition to recompose. A run requires one subject, host and current guide binding. No CAD or revision.',
    object(proposal,['layout']))
  expose('product_analysis',
    'Review one or more products before selecting a furniture profile. Supply parts, links and verbatim labels. VISIBLE requires host.inspect_image=true, run_id and the current guide binding. Use USER_REPORTED for actual user statements. Returns evidence gaps and candidate structures only.',
    object({host,run_id:runIdSchema,
      source_binding_sha256:binding,
      subjects:list(subject,16,1)},['subjects']))
}
