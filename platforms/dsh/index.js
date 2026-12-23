// Native DSH adapter to the same local-first tools as MCP and Pi.
import {readFileSync} from 'node:fs'
import {nativeEnv} from '../../skills/image2project/scripts/local.mjs'
import {createRuntime,desktopTools} from '../../skills/image2project/scripts/runtime.mjs'
export const name='image2project'
export const inject=['tools']
export const Config={'~standard':{version:1,vendor:'dsh-image2project',validate(value){
  return {value:value && typeof value==='object'?value:{}}
}}}
function loadSkillBody(){
  return readFileSync(new URL('./skill/image2project.md',import.meta.url),'utf8')
}
// Harness validates the canonical result before rendering it for the model.
// Keep per-tool fields and business failures intact, including revision guards.
const output={
  schema:{type:'object',additionalProperties:true},
  render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]
}
export function apply(ctx,config={}){
  const env=nativeEnv()
  if(config.runsRoot)env.I2P_RUNS_ROOT=config.runsRoot
  if(config.pythonPath)env.I2P_PYTHON=config.pythonPath
  const ready=createRuntime({env,native:'dsh'})
  ready.catch(error=>console.error('Image2Project workspace:',error.message))
  for(const tool of desktopTools()){
    ctx.tools.register({name:tool.name,description:tool.description,parameters:tool.inputSchema,
      output,isConcurrencySafe:()=>false,timeoutMs:620000,
      async execute(args,exec){return (await ready).call(tool.name,args,exec?.signal)}})
  }
  ready.then(runtime=>runtime.note('registered'),()=>{})
  const skills = ctx.get('skills')
  if (skills && typeof skills.register === 'function') {
    try {
      skills.register({
        name: 'image2project',
        description: 'Industrial design plugin for reviewed image interpretation, deterministic engineering, iterative revisions and Web/print/engineering deliverables.',
        whenToUse: 'The user provides a photo of a physical object and asks to model, replicate, print or draw it; or mentions Image2Project, image-to-3D, modeling, engineering or manufacturing.',
        source: 'custom',
        invocation: { modelInvocable: true, userInvocable: true },
        content: loadSkillBody(),
      })
    } catch (error) {
      console.error('[image2project] skill registration failed:', error?.message ?? error)
    }
  }
}
