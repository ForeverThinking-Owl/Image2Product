// Native DSH adapter to the same remote-only tools as MCP and Pi.
import {readFileSync} from 'node:fs'
import {createRuntime} from '../../skills/image2project/scripts/runtime.mjs'
import {tools} from '../../skills/image2project/scripts/remote.mjs'
import {fieldTool} from '../../skills/image2project/scripts/local.mjs'
export const name='image2project'
export const inject=['tools']
export const Config={'~standard':{version:1,vendor:'dsh-image2project',validate(value){
  return {value:value && typeof value==='object'?value:{}}
}}}
function loadSkillBody(){
  return readFileSync(new URL('./skill/image2project.md',import.meta.url),'utf8')
}
export function apply(ctx,config={}){
  const env={...process.env}
  if(config.runsRoot)env.I2P_RUNS_ROOT=config.runsRoot
  if(config.pythonPath)env.I2P_PYTHON=config.pythonPath
  const ready=createRuntime({env})
  ready.then(runtime=>runtime.workspace()).catch(()=>{})
  for(const tool of [...tools,fieldTool]){
    ctx.tools.register({name:tool.name,description:tool.description,parameters:tool.inputSchema,
      isConcurrencySafe:()=>false,timeoutMs:620000,
      async execute(args,exec){return (await ready).call(tool.name,args,exec?.signal)}})
  }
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
