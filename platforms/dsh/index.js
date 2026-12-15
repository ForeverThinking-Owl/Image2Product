/**
 * dsh-image2project — Image2Project as a DeepSeek Harness plugin.
 *
 * The session model is the one that looks at the photo; this plugin owns the
 * run state, the admission rules, the constraint prompt and (next) the paid
 * generation call. No DeepSeek API key of its own: it runs inside the session
 * the user is already talking to.
 *
 * Deliberately imports nothing from @deepseek-ai/*: the profile's copy of those
 * packages can resolve to a different build than the running host, while the
 * tool registry only needs the plain definition object.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { localPaths, prepareWorkspace, refresh, fieldTool, capture } from '../../skills/image2project/scripts/local.mjs'
import { fileURLToPath } from 'node:url'

import { registerTools } from '#i2p-tools'

export const name = 'image2project'
export const inject = ['tools']

const here = path.dirname(fileURLToPath(import.meta.url))

const DEFAULTS = {
  workspaceRoot: '',
  runsRoot: '',
  pythonPath: '',
  blenderPath: '',
  tripoApiKeyEnv: 'TRIPO_API_KEY',
  tripoDomain: 'ai',
  tripoModel: 'v3.1-20260211',
  tripoApiKey: '',
  tripoBaseUrl: '',
}

function normalize(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  const asString = (input, fallback) => (typeof input === 'string' ? input : fallback)
  return {
    projectGuided: value.projectGuided ?? (process.env.I2P_PROJECT_GUIDED!=='0'),
    projectOnly: value.projectOnly ?? (process.env.I2P_PROJECT_ONLY!=='0'),
    cadPythonPath: asString(value.cadPythonPath, '') || process.env.I2P_CAD_PYTHON || '',
    workspaceRoot: asString(value.workspaceRoot, DEFAULTS.workspaceRoot),
    runsRoot: asString(value.runsRoot, DEFAULTS.runsRoot) || process.env.I2P_RUNS_ROOT ||
      localPaths().runs,
    pythonPath: asString(value.pythonPath, '') || process.env.I2P_PYTHON || '',
    blenderPath: asString(value.blenderPath, DEFAULTS.blenderPath),
    tripoApiKeyEnv: asString(value.tripoApiKeyEnv, DEFAULTS.tripoApiKeyEnv) || DEFAULTS.tripoApiKeyEnv,
    tripoDomain: value.tripoDomain === 'com' ? 'com' : 'ai',
    tripoModel: asString(value.tripoModel, DEFAULTS.tripoModel) || DEFAULTS.tripoModel,
    tripoApiKey: asString(value.tripoApiKey, DEFAULTS.tripoApiKey),
    tripoBaseUrl: asString(value.tripoBaseUrl, DEFAULTS.tripoBaseUrl),
  }
}

/** Standard Schema so Cordis validates and defaults the config before apply(). */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-image2project',
    validate(value) {
      try {
        return { value: normalize(value) }
      } catch (error) {
        return { issues: [{ message: 'invalid image2project config: ' + (error?.message ?? String(error)) }] }
      }
    },
  },
}

function loadSkillBody() {
  const file = path.join(here, 'skill', 'image2project.md')
  return readFileSync(file, 'utf8')
}

export function apply(ctx, config) {
  const resolved = normalize(config)

  if (resolved.projectOnly) resolved.tripoApiKey = ''
  const root=path.resolve(here,'../..')
  const bundled=path.join(root,'core.lock.json')
  const coreRoot=existsSync(bundled)?root:path.join(root,'node_modules/image2project-core')
  const {dir}=localPaths({...process.env,I2P_RUNS_ROOT:resolved.runsRoot})
  const workspace=()=>refresh(dir,path.resolve(resolved.runsRoot),coreRoot,resolved.pythonPath,process.env.I2P_LOCAL_WEB)
  resolved.workspaceRoot ||= process.env.I2P_WORKSPACE || dir
  const ready=prepareWorkspace(dir,path.resolve(resolved.runsRoot)).then(()=>null,error=>error)
  if(resolved.projectOnly)ready.then(error=>error || workspace()).catch(()=>{})
  const proxy=Object.create(ctx)
  Object.defineProperty(proxy,'get',{value:ctx.get.bind(ctx)})
  Object.defineProperty(proxy,'tools',{value:{register(def){
    if (!['i2p_project_start','i2p_project_continue'].includes(def.name))return ctx.tools.register(def)
    return ctx.tools.register({...def,async execute(...args){
      const error=await ready
      if(error)throw error
      const result=await def.execute(...args)
      if(result?.ok)result.workspace=await workspace().catch(()=>({available:false}))
      return result
    }})
  }}})
  registerTools(proxy, resolved)
  ctx.tools.register({name:fieldTool.name,description:fieldTool.description,parameters:fieldTool.inputSchema,
    isConcurrencySafe:()=>false,async execute(args,exec){
      const error=await ready
      if(error)throw error
      const result=await capture(dir,coreRoot,resolved.pythonPath,args,exec?.signal)
      if(result.ok)result.workspace=await workspace().catch(()=>({available:false}))
      return result
    }})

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
