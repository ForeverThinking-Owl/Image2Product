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

import { registerTools } from './src/tools.js'

export const name = 'image2project'
export const inject = ['tools']

const here = path.dirname(fileURLToPath(import.meta.url))

const DEFAULTS = {
  runsRoot: '',
  pythonPath: '',
  blenderPath: '',
  threeDir: '',
  tripoApiKeyEnv: 'TRIPO_API_KEY',
  tripoDomain: 'ai',
  tripoModel: 'v3.1-20260211',
  tripoApiKey: '',
  tripoBaseUrl: '',
  features: { previewReal: false, print: false, geopdf: false },
  autoInstall: false,
  maxUploadBytes: 20 * 1024 * 1024,
}

function normalize(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  const features = value.features && typeof value.features === 'object' ? value.features : {}
  const asString = (input, fallback) => (typeof input === 'string' ? input : fallback)
  return {
    runsRoot: asString(value.runsRoot, DEFAULTS.runsRoot),
    pythonPath: asString(value.pythonPath, DEFAULTS.pythonPath),
    blenderPath: asString(value.blenderPath, DEFAULTS.blenderPath),
    threeDir: asString(value.threeDir, DEFAULTS.threeDir),
    tripoApiKeyEnv: asString(value.tripoApiKeyEnv, DEFAULTS.tripoApiKeyEnv) || DEFAULTS.tripoApiKeyEnv,
    tripoDomain: value.tripoDomain === 'com' ? 'com' : 'ai',
    tripoModel: asString(value.tripoModel, DEFAULTS.tripoModel) || DEFAULTS.tripoModel,
    tripoApiKey: asString(value.tripoApiKey, DEFAULTS.tripoApiKey),
    tripoBaseUrl: asString(value.tripoBaseUrl, DEFAULTS.tripoBaseUrl),
    features: {
      previewReal: features.previewReal === true,
      print: features.print === true,
      geopdf: features.geopdf === true,
    },
    autoInstall: value.autoInstall === true,
    maxUploadBytes: Number.isFinite(value.maxUploadBytes) ? Number(value.maxUploadBytes) : DEFAULTS.maxUploadBytes,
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
        description: 'Turn one photo of a real, man-made object into a reviewed reconstruction constraint, a Tripo model and Web/print/engineering deliverables — entirely inside this session.',
        whenToUse: 'The user provides a photo of a physical object and asks to model, replicate, print or draw it; or mentions Image2Project, 图生3D, 建模, 重建约束.',
        source: 'custom',
        invocation: { modelInvocable: true, userInvocable: true },
        content: loadSkillBody(),
      })
    } catch (error) {
      console.error('[image2project] skill registration failed:', error?.message ?? error)
    }
  }
}
