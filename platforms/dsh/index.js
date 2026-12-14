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
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { registerTools } from '../../src/tools.js'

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
    projectGuided: value.projectGuided===true || process.env.I2P_PROJECT_GUIDED==='1',
    projectOnly: value.projectOnly===true || process.env.I2P_PROJECT_ONLY==='1',
    cadPythonPath: asString(value.cadPythonPath, ''),
    workspaceRoot: asString(value.workspaceRoot, DEFAULTS.workspaceRoot),
    runsRoot: asString(value.runsRoot, DEFAULTS.runsRoot) || process.env.I2P_RUNS_ROOT ||
      (process.env.I2P_HOME?path.resolve(process.env.I2P_HOME,'runs'):''),
    pythonPath: asString(value.pythonPath, DEFAULTS.pythonPath),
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

  registerTools(ctx, resolved)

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
