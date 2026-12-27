// Native DSH adapter to the same local-first tools as MCP and Pi.
import {readFileSync} from 'node:fs'
import {createSession,buildMcpToolDefinitions} from '../session.mjs'
export const name='image2product'
export const inject=['tools']
export const Config={'~standard':{version:1,vendor:'dsh-image2product',validate(value){
  return {value:value && typeof value==='object'?value:{}}
}}}
function loadSkillBody(){
  return readFileSync(new URL('../../../skills/image2product/SKILL.md',import.meta.url),'utf8')
}
// Harness validates the canonical result before rendering it for the model.
// Keep per-tool fields and business failures intact, including revision guards.
export function strictJSON(value,path='$',seen=new Set()){
  if(value===null||typeof value==='string'||typeof value==='boolean')return value
  if(Number.isFinite(value))return value===0?0:value
  if(typeof value!=='object'||seen.has(value)||Object.getOwnPropertySymbols(value).length)throw Error('NON_JSON '+path)
  seen.add(value)
  try{
    if(Array.isArray(value)){
      if(Object.keys(value).length!==value.length)throw Error('NON_JSON_ARRAY '+path)
      return Array.from(value,(v,i)=>strictJSON(v,path+'['+i+']',seen))
    }
    if(![null,Object.prototype].includes(Object.getPrototypeOf(value)))throw Error('NON_JSON_OBJECT '+path)
    return Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined)
      .map(([k,v])=>[k,strictJSON(v,path+'.'+k,seen)]))
  }finally{seen.delete(value)}
}
const output={
  schema:{type:'object',additionalProperties:true},
  render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]
}
export function apply(ctx,config={}){
  const env={...process.env}
  if(config.runsRoot)env.I2P_RUNS_ROOT=config.runsRoot
  const ready=createSession({env})
  ready.catch(error=>console.error('Image2Product workspace:',error.message))
  for(const tool of buildMcpToolDefinitions()){
    ctx.tools.register({name:tool.name,description:tool.description,parameters:tool.inputSchema,
      output,isConcurrencySafe:()=>false,timeoutMs:620000,
      async execute(args,exec){
        const {image_data,...record}=await (await ready).call(tool.name,args,exec?.signal)
        if(image_data)record.image_transport='local files only; inspect returned paths with a vision-capable host'
        return strictJSON(record)
      }})
  }
  const skills = ctx.get('skills')
  if (skills && typeof skills.register === 'function') {
    try {
      skills.register({
        name: 'image2product',
        description: 'Industrial design plugin for reviewed image interpretation, deterministic engineering, iterative revisions and Web/print/engineering deliverables.',
        whenToUse: 'The user provides a photo of a physical object and asks to model, replicate, print or draw it; or mentions Image2Product, image-to-3D, modeling, engineering or manufacturing.',
        source: 'custom',
        invocation: { modelInvocable: true, userInvocable: true },
        content: loadSkillBody(),
      })
    } catch (error) {
      console.error('[image2product] skill registration failed:', error?.message ?? error)
    }
  }
}
