import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {nestingMethods} from './nesting.mjs'
import {views,panelView,fields} from './panel.mjs'
import {solidMethods,artifacts} from './cad.mjs'
import {structure} from './structure.mjs'
import {assembly} from './assembly.mjs'
import {mechanics} from './mechanics.mjs'
import {dimensions,exact,requireValue} from './dimensions.mjs'
import {layoutMethods} from './layout.mjs'
import {spatial} from './spatial.mjs'

const resource=name=>readFileSync(new URL(name,import.meta.url))
const json=name=>JSON.parse(resource(name))
const {schema,methods}=json('catalog.json')
const definitions=json('../engineering/methods.json')
const knowledge=json('../engineering/knowledge.json').entries
const search=json('workspace-search.json')
const examples=json('../tool_examples.json')
const functions={...dimensions,...spatial,...layoutMethods,...mechanics,...nestingMethods,...assembly,...structure}
const names=Object.keys(methods).sort()
const links=name=>knowledge.filter(e=>e.algorithms.includes(name)).map(e=>e.id)
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const implementation=createHash('sha256')
for(const file of ['dispatch.mjs','panel.mjs','cad.mjs','solid-worker.mjs','joints.mjs','dimensions.mjs','spatial.mjs','layout.mjs','mechanics.mjs','nesting.mjs','assembly.mjs','structure.mjs','catalog.json','../engineering/methods.json','../engineering/knowledge.json'])
  implementation.update(resource(file))
const implementation_sha256=implementation.digest('hex')

function discover(args){
  const {method,query='',industry=null}=args
  requireValue(Object.keys(args).every(k=>['query','industry','method'].includes(k)),'INVALID_DISCOVERY')
  if(method!=null){
    requireValue(typeof method==='string'&&Object.hasOwn(methods,method),'UNKNOWN_METHOD')
    const {schema:key,...meta}=methods[method]
    const input_schema=structuredClone(schema[key])
    if(method==='tolerance.linear_chain'){
      const terms=input_schema.properties.terms
      terms.minItems=1
      terms.maxItems=128
      Object.assign(terms.items.properties,{
        variable_id:{type:'string',description:'Physical variable identity. Names alone do not imply shared variation.'},
        correlation:{enum:['shared','independent','unknown'],description:'Shared terms require the same variable_id and bounds.'}
      })
    }
    if(views.includes(method)){
      const props=input_schema.properties
      input_schema.properties=Object.fromEntries(fields.map(k=>[k,props[k]??(k==='sheet_rates'?{type:'object'}:k==='currency_code'?{type:'string'}:{type:'number'})]))
      input_schema.required=fields.slice(0,11)
      meta.scope='Two-side rectangular panel layout, trial joints and stock. Unverified inputs remain incomplete.'
    }
    return {method,...meta,input_schema,example:examples[key]}
  }
  requireValue(typeof query==='string'&&[...query].length<=160&&[null,'panel_furniture','general'].includes(industry),'INVALID_DISCOVERY')
  const words=query.toLowerCase().trim().split(/\s+/)
  const items=names.filter(k=>industry!=='general'||!k.startsWith('panel.')).map(method=>
    ({method,keywords:methods[method].keywords,knowledge_ids:links(method)})).filter(({method,keywords,knowledge_ids})=>{
      const text=[method,keywords,search[method],...knowledge_ids].join(' ').toLowerCase()
      return words.every(w=>text.includes(w))
    })
  return {methods:items,count:items.length,instruction:'Describe one method for its schema, example, units and applicability.'}
}
function canonical(v){
  if(typeof v==='number')requireValue(Number.isFinite(v),'nonfinite number')
  if(Array.isArray(v))return v.map(canonical)
  if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))
  return v
}
export function compute(method,inputs){
  requireValue(Object.hasOwn(functions,method),'UNKNOWN_METHOD')
  const m=methods[method],spec=definitions[method]
  if(Object.hasOwn(nestingMethods,method)){
    const fields=spec.inputs.filter(k=>k!=='currency_code'||Object.hasOwn(inputs,k))
    if(Object.hasOwn(inputs,'cost_objective'))fields.push('cost_objective')
    exact(inputs,fields)
  }else exact(inputs,spec?.inputs??schema[m.schema].required)
  const result=canonical(functions[method](inputs))
  return {algorithm:method,version:m.version,input_sha256:digest(canonical(inputs)),result_sha256:digest(result),
    result,units:m.output_units,assumptions:spec?.assumptions??[m.scope],source:spec?spec.source:'local',
    knowledge_ids:links(method),backend:{kind:'node',contract:'i2p-native/1',implementation_sha256}}
}
export async function engineering(method,inputs,signal){
  if(!solidMethods.includes(method)&&!views.includes(method))return compute(method,inputs)
  const m=methods[method]
  const result=canonical(views.includes(method)?panelView(method,inputs,compute):(await artifacts(method,inputs,signal)).result)
  return {algorithm:method,version:m.version,input_sha256:digest(canonical(inputs)),result_sha256:digest(result),
    result,units:m.output_units,assumptions:m.assumptions??[m.scope],source:m.source??'local',knowledge_ids:links(method),
    backend:{kind:'node',contract:'i2p-native/1.1',implementation_sha256}}
}
export function dispatch(tool,args){
  const ok={ok:true,execution:'local',production_release:'NONE'}
  if(!args||typeof args!=='object'||Array.isArray(args))return {ok:false,error:'EXPECTED_OBJECT'}
  if(tool==='i2p_discover'){
    try{return structuredClone({...ok,...discover(args)})}catch(e){return {ok:false,error:e.message}}
  }
  if(tool!=='i2p_compute')return null
  if(Object.keys(args).length!==2||!Object.hasOwn(args,'inputs'))return {ok:false,error:'EXPECTED_METHOD_AND_INPUTS'}
  const {method,inputs}=args
  if(typeof method!=='string'||!Object.hasOwn(methods,method))return {ok:false,error:'UNKNOWN_METHOD'}
  // Route by implementation ownership before execution. Never retry failed native work in another engine.
  if(views.includes(method)||solidMethods.includes(method))return engineering(method,inputs).then(receipt=>({...ok,scope:'CONDITIONAL_CALCULATION',receipt}),e=>({ok:false,error:'INVALID_CALCULATION',detail:e.message.slice(0,160)}))
  try{return structuredClone({...ok,scope:'CONDITIONAL_CALCULATION',receipt:compute(method,inputs)})}
  catch(e){return {ok:false,error:'INVALID_CALCULATION',detail:e.message.slice(0,160)}}
}
export const implemented=Object.freeze([...Object.keys(functions),...views,...solidMethods].sort())
