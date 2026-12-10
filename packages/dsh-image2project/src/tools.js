/**
 * The model-facing tool surface.
 *
 * Every tool is registered as a plain ToolDefinition (no @deepseek-ai import):
 * the registry only needs name/description/parameters/output/execute, and the
 * schema is hand-written JSON Schema so no host package has to resolve.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { classify } from './scope.js'
import { buildPrompt, artifactVersion, PROMPT_VERSION } from './prompt.js'
import { assembleRecognition, semanticKey, validateRecognition } from './recognition.js'
import { currentContext, lockedSource, selectionDigest } from './guard.js'
import {
  ensureRunDirs, nowIso, readJson, repoRootFrom, resolveRunsRoot, resolveRunArtifact, runDirOf, sha256File,
  sha256Text, stampLocal, toStoredPath, writeJson, writeTextFile,
} from './paths.js'
import {
  defaultManifest, invalidateDeliverablesForSize, invalidateForChoice, invalidateForPrompt,
  invalidateForRecognition, loadCurrentRecognition, loadManifest, nextRecognitionVersion, saveManifest,
} from './manifest.js'
import { MAX_IMAGE_BYTES, sniffImage } from './image.js'
import { blocksFromPrompt, buildCardSpec, cardPaths, CARD_RENDERER_VERSION } from './card.js'
import { resolvePython, runEngine } from './engine.js'
import {
  baseUrlFor, downloadModel, getTask, imageToModel, modelUrlFromOutput, resolveDomain, TERMINAL_STATES,
  tryBalance, uploadFile,
} from './tripo.js'
import { findBlender, renderViews, runBlenderScript } from './blender.js'
import { buildWebPage, INLINE_MODEL_LIMIT, loadViewerAssets, VIEWER_ASSETS } from './web.js'
import { normalizeParts, PARTS_SCHEMA_VERSION, validateParts } from './parts.js'
import { listIndustrialCapabilities } from './industrial/connections/software/capabilities.js'
import { algorithmCatalog, executeAlgorithm } from './industrial/math/registry.js'
import { inspectHardwareProfile, checkHardwareFit } from './industrial/connections/hardware/profiles.js'
import { openProductStore } from './industrial/product/store.js'
import { parameterForm } from './industrial/product/parameter-form.js'
import { probeProvider, executeProvider, providerResult } from './industrial/gateway/index.js'
import { recordIterationFeedback } from './industrial/workflow/feedback.js'
import { iterationKinds, iterationStages } from './industrial/workflow/iteration-policy.js'
import { traceToolCall, tracedStage, projectHistory } from './industrial/workflow/journal.js'
import { refreshConnection, saveConnectionSnapshot } from './industrial/connections/refresh.js'

const execFileAsync = promisify(execFile)

const TEXT = (value) => [{ type: 'text', text: value }]

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CARD_SCRIPT = path.join(HERE, '..', 'engine', 'card.py')
const SHEET_SCRIPT = path.join(HERE, '..', 'engine', 'sheet.py')
const VIEWS_SCRIPT = path.join(HERE, '..', 'engine', 'render_views.py')
const STL_SCRIPT = path.join(HERE, '..', 'engine', 'export_stl.py')
const DRAWING_SCRIPT = path.join(HERE, '..', 'engine', 'drawing.py')
const MASK_SCRIPT = path.join(HERE, '..', 'engine', 'mask.py')
const CROP_SCRIPT = path.join(HERE, '..', 'engine', 'crop.py')
const PATTERN_SCRIPT = path.join(HERE, '..', 'engine', 'pattern.py')
const SHEET_PDF_SCRIPT = path.join(HERE, '..', 'engine', 'sheetpdf.py')
const ASSEMBLY_SCRIPT = path.join(HERE, '..', 'engine', 'assembly.py')
const BUILD_PARTS_SCRIPT = path.join(HERE, '..', 'engine', 'build_parts.py')
const PATTERNS_SCRIPT = path.join(HERE, '..', 'engine', 'patterns.py')
const RELIEF_SCRIPT = path.join(HERE, '..', 'engine', 'relief.py')
const VIEWER_ASSET_DIR = path.join(HERE, '..', 'assets', 'three')
const VIEW_ORDER = ['front', 'right', 'top', 'back', 'left', 'axon']
const VIEW_HINT = {
  front: 'camera at -Y', right: 'camera at +X', top: 'camera at +Z',
  back: 'camera at +Y', left: 'camera at -X', axon: 'three quarter',
}

function summarize(lines) {
  return lines.filter((line) => line !== undefined && line !== null && line !== '').join('\n')
}

/**
 * One number, one place. The caller may pass it, otherwise the run's recorded
 * size is used; if neither exists the tool must ask rather than invent.
 */
function resolveDeclaredSize(manifest, args) {
  const hasExplicit = args !== undefined && args !== null && args.target_mm !== undefined && args.target_mm !== null
  if (hasExplicit) {
    const explicit = Number(args.target_mm)
    if (!Number.isFinite(explicit) || explicit <= 0) {
      return { error: 'target_mm must be a positive number of millimetres' }
    }
    return { targetMm: explicit, axis: String(args.axis || manifest?.size?.axis || 'z'), source: 'call' }
  }
  const stored = manifest?.size
  if (stored && Number(stored.target_mm) > 0) {
    return { targetMm: Number(stored.target_mm), axis: String(stored.axis || 'z'), source: 'run' }
  }
  return null
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
      return
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

function safeBaseName(filename, ext) {
  const raw = path.basename(String(filename || 'source'))
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '')
  const base = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'source'
  return base.toLowerCase().endsWith('.' + ext) ? base : base.replace(/\.[^.]*$/, '') + '.' + ext
}

function pythonProbeSource() {
  return [
    'import json,sys',
    'd={"python":sys.version.split()[0],"pillow":None}',
    'try:',
    '    import PIL',
    '    d["pillow"]=PIL.__version__',
    'except Exception:',
    '    pass',
    'print(json.dumps(d))',
  ].join('\n')
}

async function tryExec(file, args, timeoutMs) {
  try {
    const { stdout } = await execFileAsync(file, args, { timeout: timeoutMs, windowsHide: true })
    return { ok: true, stdout: String(stdout).trim() }
  } catch (error) {
    return { ok: false, error: error?.message ?? String(error) }
  }
}

/** Environment fact-finding. Nothing here changes the machine. */
export function registerTools(ctx, config) {
  // Retired on purpose. The ellipsoid "parts model" was never a believable object,
  // and unfolding an arbitrary mesh is not a sewing pattern: the cut lines are a
  // design decision, not a geometric result. Both come back only through the
  // template-driven pattern pipeline, never as mesh unfolding.
  const RETIRED = new Set(['i2p_save_parts', 'i2p_build_parts', 'i2p_patterns'])
  const register = (definition) => {
    if (RETIRED.has(definition.name)) return
    if (definition.name === 'i2p_tripo_submit') {
      // Cross-process exclusion. A crash leaves a lock for manual reconciliation.
      const execute = definition.execute
      definition.execute = async (args, exec) => {
        const { runsRoot } = await resolveEnv(exec)
        const dir = runDirOf(runsRoot, String(args.run_id))
        await loadManifest(runsRoot, String(args.run_id))
        const file = path.join(dir, 'submissions', '.submit.lock')
        await fs.mkdir(path.dirname(file), { recursive: true })
        let lock
        try { lock = await fs.open(file, 'wx') } catch (error) {
          if (error.code === 'EEXIST') return { ok: false, error: 'Submission lock exists; check the running process and Tripo dashboard before clearing it.' }
          throw error
        }
        try { return await execute(args, exec) }
        finally { await lock.close(); await fs.rm(file, { force: true }) }
      }
    }
    if (tracedStage(definition.name)) {
      const execute=definition.execute;
      definition.execute=(args,exec)=>traceToolCall({name:definition.name,args,exec,resolveEnv,execute});
    }
    ctx.tools.register(definition)
  }

  const workingDirectory = ctx.get('workingDirectory')

  async function resolveEnv(exec) {
    let cwd = process.cwd()
    if (workingDirectory && exec?.agent) {
      try { cwd = await workingDirectory.ensure(exec.agent, exec.signal) } catch { /* fall back to process cwd */ }
    }
    const repoRoot = config.workspaceRoot ? path.resolve(config.workspaceRoot) : repoRootFrom(cwd)
    const runsRoot = resolveRunsRoot(repoRoot, config.runsRoot)
    return { cwd, repoRoot, runsRoot }
  }

  async function findPython() {
    const candidates = []
    if (config.pythonPath) candidates.push(config.pythonPath)
    if (process.env.I2P_PYTHON) candidates.push(process.env.I2P_PYTHON)
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const bundled = process.platform === 'win32'
      ? path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe')
      : path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'bin', 'python3')
    candidates.push(bundled, process.platform === 'win32' ? 'python' : 'python3')
    for (const candidate of [...new Set(candidates.filter(Boolean))]) {
      const probe = await tryExec(candidate, ['-c', pythonProbeSource()], 20000)
      if (probe.ok) {
        try {
          const info = JSON.parse(probe.stdout.split('\n').pop())
          return { path: candidate, ...info }
        } catch {
          return { path: candidate, python: 'unknown', pillow: null }
        }
      }
    }
    return null
  }

  /**
   * Where the Tripo key comes from, in priority order. Nothing here depends on
   * a particular workspace layout.
   */
  async function tripoKey() {
    if (typeof config.tripoApiKey === 'string' && config.tripoApiKey.trim()) {
      return { key: config.tripoApiKey.trim(), source: 'plugin-config' }
    }
    const envName = config.tripoApiKeyEnv || 'TRIPO_API_KEY'
    const fromEnv = process.env[envName]
    if (fromEnv && fromEnv.trim()) return { key: fromEnv.trim(), source: 'env:' + envName }
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const owned = path.join(dshHome, 'i2p', 'tripo_api_key.txt')
    const ownedText = await fs.readFile(owned, 'utf8').catch(() => null)
    if (ownedText && ownedText.trim()) return { key: ownedText.trim(), source: 'file:' + owned }
    return null
  }

  /** Resolve key + base URL + balance in one step; never throws for a missing balance. */
  async function tripoConnect(exec) {
    const found = await tripoKey()
    if (!found) {
      throw new Error('no Tripo API key. Set the ' + (config.tripoApiKeyEnv || 'TRIPO_API_KEY')
        + ' environment variable, or add tripoApiKey to the plugin config, or write the key to ~/.dsh/i2p/tripo_api_key.txt')
    }
    if (config.tripoBaseUrl) {
      const balance = await tryBalance({ baseUrl: config.tripoBaseUrl, key: found.key, signal: exec.signal })
      return { key: found.key, keySource: found.source, baseUrl: config.tripoBaseUrl, domain: config.tripoDomain, balance }
    }
    const resolved = await resolveDomain({ key: found.key, preferred: config.tripoDomain, signal: exec.signal })
    if (!resolved.ok) {
      return {
        key: found.key,
        keySource: found.source,
        baseUrl: baseUrlFor(config.tripoDomain),
        domain: config.tripoDomain,
        balance: { ok: false, error: resolved.error },
        tried: resolved.tried,
      }
    }
    return {
      key: found.key,
      keySource: found.source,
      baseUrl: resolved.baseUrl,
      domain: resolved.domain,
      balance: resolved.balance,
      tried: resolved.tried,
    }
  }

  function checkedVariant(value) {
    const variant = String(value || 'A')
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(variant)) throw new Error('invalid model variant')
    return variant
  }

  // ---------------------------------------------------------------- industrial capability catalog
  register({
    name: 'i2p_capabilities',
    description: 'Discover Image2Project industrial design capability families, AI model / engineering software / data service provider types, output boundaries, actual execution routes and binding status. Read-only offline inventory, not a live availability check. Planned providers cannot be executed through this tool. Use doctor for the existing local runtime.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        capability: { type: 'string', description: 'Exact capability id, for example geometry.solid' },
        group: { type: 'string', description: 'Filter by group, e.g. models, geometry, manufacturing, validation' },
        binding: { type: 'string', enum: ['existing_adapter','host_managed','planned'] },
        provider_kind: { type: 'string', enum: ['ai_model','engineering_software','data_service'], description: 'Filter provider type independently of capability group and transport' },
        details: { type: 'boolean', description: 'Include outputs, prerequisites, notes and references' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(JSON.stringify(value, null, 2)),
    },
    isConcurrencySafe: () => true,
    async execute(args) { return await listIndustrialCapabilities(args) },
  })

  // ---------------------------------------------------------- deterministic math and hardware
  const industrialOutput = { schema: { type:'object', additionalProperties:true, properties:{ok:{type:'boolean'}} }, render:(_args,value)=>TEXT(JSON.stringify(value,null,2)) }
  register({
    name:'i2p_algorithms',
    description:'List implemented deterministic math/geometry/manufacturing algorithms, required input names, assumptions, formulas and versions. Use before computing. No web research or code generation.',
    parameters:{type:'object',additionalProperties:false,properties:{group:{type:'string'}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args){return {ok:true,algorithms:algorithmCatalog(args.group)}},
  })
  register({
    name:'i2p_calculate',
    description:'Execute exactly one registered math algorithm with explicit inputs. Never invent a formula or execute arbitrary code. Results are calculations/drafts, not production release.',
    parameters:{type:'object',additionalProperties:false,required:['algorithm_id','inputs'],properties:{run_id:{type:'string',description:'Project id for calculation trace; omit only for standalone calculations'},algorithm_id:{type:'string'},inputs:{type:'object',additionalProperties:true}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args){return executeAlgorithm(args.algorithm_id,args.inputs)},
  })
  register({
    name:'i2p_hardware_catalog',
    description:'List hardware profile classes and connector status. No live device probe, remote control or automatic machine commands.',
    parameters:{type:'object',additionalProperties:false,properties:{}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(){return {ok:true,...await readJson(path.join(HERE,'industrial','connections','hardware','catalog.json'))}},
  })
  register({
    name:'i2p_hardware_check',
    description:'Validate an explicit sourced hardware profile, optionally check printer or panel-saw fit against declared limits. No machine control or claims of connectivity.',
    parameters:{type:'object',additionalProperties:false,required:['profile'],properties:{run_id:{type:'string'},profile:{type:'object',additionalProperties:true},job:{type:'object',additionalProperties:true}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args){try{return args.job===undefined?inspectHardwareProfile(args.profile):checkHardwareFit({profile:args.profile,job:args.job})}catch(e){return {ok:false,error:String(e.message||e)}}},
  })

  // ---------------------------------------------------------- first industrial workflow
  async function productStore(args,exec){return openProductStore({...await resolveEnv(exec),runId:args.run_id})}
  const runIdSchema={type:'string',description:'Existing run id'};
  const proposalEntry={type:'object',additionalProperties:false,required:['value','reason'],properties:{value:{type:'number'},reason:{type:'string',description:'Design rationale, not measured evidence'}}};
  const sourceEntry={type:'object',additionalProperties:false,required:['value','unit','kind','url','title','publisher','locator','accessed_on','applicability'],properties:{value:{type:'number'},unit:{type:'string',enum:['mm','count']},kind:{type:'string',enum:['EXACT_MODEL_SPEC','REFERENCE_PRODUCT_SPEC','MATERIAL_OR_COMPONENT_SPEC','ENGINEERING_REFERENCE']},url:{type:'string'},title:{type:'string'},publisher:{type:'string'},locator:{type:'string'},accessed_on:{type:'string'},applicability:{type:'string',description:'Exact model/variant match evidence or limitations for a design reference; not measured data'}}};
  const cabinetParameterSources={type:'object',additionalProperties:false,properties:Object.fromEntries(['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count'].map(id=>[id,sourceEntry]))};
  const cabinetDesignProposals={type:'object',additionalProperties:false,properties:Object.fromEntries(['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count'].map(id=>[id,proposalEntry]))};
  const safeResult=async fn=>{try{return await fn()}catch(e){return {ok:false,error:String(e.message||e)}}};
  const cabinetNumeric={width_mm:{type:['number','null']},height_mm:{type:['number','null']},depth_mm:{type:['number','null']},panel_mm:{type:['number','null']},back_mm:{type:['number','null']},shelf_count:{type:['integer','null']}};
  const pixelPoint={type:'array',minItems:2,maxItems:2,items:{type:'number'}};
  const quadPixels={type:'array',minItems:4,maxItems:4,items:pixelPoint};
  const edgePixels={type:'array',minItems:2,maxItems:2,items:pixelPoint};
  register({
    name:'i2p_furniture_reference',
    description:'After recognizing the actual archived image and target subject, annotate front corners TL/TR/BR/BL in original raster pixels, visible structural features and optional coplanar inner/shelf edges. Fit only the registered open rectangular cabinet profile. Optional verified camera calibration/front-parallel evidence and a supplied nominal width or height enable metric proposals; ordinary perspective gives only within-plane fractions. No image detection, no guessing hidden parameters or absolute scale. Save content-addressed reference evidence and return missing parameters; pass reference_sha256 to i2p_furniture_parameters.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','subject_id','observation'],properties:{run_id:runIdSchema,subject_id:{type:'string'},known_parameters:{type:'object',additionalProperties:false,properties:cabinetNumeric},observation:{type:'object',additionalProperties:false,required:['front_quad_px','features'],properties:{
      front_quad_px:quadPixels,right_quad_px:quadPixels,
      camera:{type:'object',additionalProperties:false,required:['mode'],properties:{mode:{type:'string',enum:['unknown','front_parallel','calibrated']},reference:{type:'string'},undistorted:{type:'boolean'},square_pixels:{type:'boolean'},fx:{type:'number'},fy:{type:'number'},cx:{type:'number'},cy:{type:'number'}}},
      features:{type:'object',additionalProperties:false,properties:{...Object.fromEntries(['open_front','rectangular','full_height_sides','inset_horizontal_panels','doors','drawers','vertical_dividers','all_shelves_visible','coplanar_front_edges'].map(k=>[k,{type:['boolean','null']}])) ,back:{type:'string',enum:['present','absent','unknown']}}},
      inner_edges:{type:'object',additionalProperties:false,properties:{left:edgePixels,right:edgePixels,top:edgePixels,bottom:edgePixels}},
      shelves:{type:'array',maxItems:50,items:{type:'object',additionalProperties:false,required:['top'],properties:{top:edgePixels,bottom:edgePixels}}}
    }}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)).analyzeReference(args))},
  })
  register({
    name:'i2p_furniture_parameters',
    description:'Generate an offline HTML form and mathematical preflight for the six independent open-cabinet variables. Optional reference_sha256 embeds archived image annotation overlay and a fixed math function to fill missing scale-based suggestions without overwriting supplied inputs. Compute partial derived values, show missing/conflicting fields, preserve supplied values. Optional parameter_sources imports actual host-retrieved public specification references with URL, unit, locator and applicability; fills gaps without overriding existing or image-derived inputs. Optional design_proposals supplies plausible nominal values and rationales for missing fields only, after existing and reference-derived values. User exports JSON for i2p_furniture_save; repeat only when unresolved.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema,reference_sha256:{type:'string'},suggestions:{type:'object',additionalProperties:true},design_proposals:cabinetDesignProposals,parameter_sources:cabinetParameterSources,intent:{type:'string',enum:['replicate','redesign','new_design','concept']}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>parameterForm(await productStore(args,exec),args))},
  })
  register({
    name:'i2p_furniture_save',
    description:'Recheck the nominal cabinet math and save a confirmed Product IR only if solved. Replicate/redesign requires image-bound recognition. On conflict return preflight without advancing HEAD; preserve entered parameters and repeat. Preserve parameter_sources and design_proposals from the returned form; record referenced/proposed versus confirmed values. Sources are not independently verified measurements. Use actual user confirmation; no production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','expected_revision','source_binding_sha256','parameters','intent','approval'],properties:{run_id:runIdSchema,expected_revision:{type:['string','null']},source_binding_sha256:{type:'string'},parameters:{type:'object',additionalProperties:false,properties:cabinetNumeric},reference_sha256:{type:'string'},design_proposals:cabinetDesignProposals,parameter_sources:cabinetParameterSources,intent:{type:'string',enum:['replicate','redesign','new_design','concept']},approval:{type:'object',additionalProperties:false,required:['confirmed','user_answer'],properties:{confirmed:{type:'boolean'},user_answer:{type:'string'}}}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)).save(args))},
  })
  register({
    name:'i2p_product_get',
    description:'Read current nominal Product IR, source binding and HEAD revision; stale source requires renewed review. Only open-cabinet profile is implemented.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema}},
    output:industrialOutput,isConcurrencySafe:()=>true,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)).get())},
  })
  register({
    name:'i2p_provider_probe',
    description:'Probe a registered local software adapter. Current industrial adapter: cadquery.assembly; requires CadQuery and trimesh. No software installation or external service.',
    parameters:{type:'object',additionalProperties:false,required:['provider_id'],properties:{run_id:{type:'string'},provider_id:{type:'string'}}},
    output:industrialOutput,isConcurrencySafe:()=>true,timeoutMs:120000,async execute(args,exec){return safeResult(()=>probeProvider(args.provider_id,config,exec?.signal))},
  })
  register({
    name:'i2p_provider_execute',
    description:'Generate three local draft deliveries from a current reviewed Product IR. Supported provider cadquery.assembly, capability geometry.assembly, open cabinet only. Default print scale 0.1; this is a digital prototype, no machine commands or production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','revision_sha256','provider_id','capability_id'],properties:{run_id:runIdSchema,revision_sha256:{type:'string'},provider_id:{type:'string'},capability_id:{type:'string'},print_scale:{type:'number',minimum:0.01,maximum:1}}},
    output:industrialOutput,timeoutMs:420000,async execute(args,exec){return safeResult(async()=>executeProvider(await productStore(args,exec),args,config,exec?.signal))},
  })
  register({
    name:'i2p_provider_result',
    description:'Read an industrial provider receipt and recheck all artifact hashes, current product revision and source. usable_as_draft is not production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','job_id'],properties:{run_id:runIdSchema,job_id:{type:'string'}}},
    output:industrialOutput,isConcurrencySafe:()=>true,async execute(args,exec){return safeResult(async()=>providerResult(await productStore(args,exec),args.job_id))},
  })

  register({
    name:'i2p_iteration_feedback',
    description:'Record actual user or engineering feedback on a specific Product IR revision (optionally a provider job). Route to recognition, mathematical solve, professional execution, delivery or hardware as appropriate. Does not change HEAD, authorize any action, approve a candidate or release production. For delivery feedback identify web/print/engineering; use needs_triage when impact is unclear.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','revision_sha256','source_stage','feedback_kind','detail'],properties:{run_id:runIdSchema,revision_sha256:{type:'string'},job_id:{type:'string'},source_stage:{type:'string',enum:iterationStages()},feedback_kind:{type:'string',enum:iterationKinds()},channel:{type:'string',enum:['web','print','engineering']},detail:{type:'string'}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>recordIterationFeedback(await productStore(args,exec),args))},
  })

  register({
    name:'i2p_project_history',
    description:'Read project pipeline events, linked Product IR revisions and categorized directories. UNKNOWN means interrupted; old revisions and draft outputs are not production approvals.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema,limit:{type:'integer',minimum:1,maximum:250}}},
    output:industrialOutput,isConcurrencySafe:()=>true,async execute(args,exec){return safeResult(async()=>projectHistory((await resolveEnv(exec)).runsRoot,args.run_id,{limit:args.limit??50}))},
  })

  register({
    name:'i2p_connections_refresh',
    description:'Pre-use capability discovery from fixed public documentation/upstream commits and actual CadQuery dependency probe. No credentials, uploads, costs, installs or auto-upgrades. Pass run_id to save a snapshot. Planned candidates cannot execute.',
    parameters:{type:'object',additionalProperties:false,required:['provider_id'],properties:{run_id:{type:'string'},provider_id:{type:'string'},online:{type:'boolean'}}},
    output:industrialOutput,timeoutMs:120000,async execute(args,exec){return safeResult(async()=>{
      const result=await refreshConnection(args.provider_id,{online:args.online!==false,signal:exec?.signal,probe:args.provider_id==='cadquery.assembly'?()=>probeProvider(args.provider_id,config,exec?.signal):null});
      return args.run_id?saveConnectionSnapshot(await productStore(args,exec),result):result;
    })},
  })

  // ---------------------------------------------------------------- doctor
  register({
    name: 'i2p_doctor',
    description: 'Report what this machine can actually do for Image2Project: runs root, Python+Pillow for the prompt card, Blender for renders/STL, three.js for the Web bundle, and whether a Tripo key is reachable. Read-only, no network, never prints a key.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          ok: { type: 'boolean' },
          runsRoot: { type: 'string' },
          capabilities: { type: 'object', additionalProperties: true },
          checks: { type: 'array', items: { type: 'object', additionalProperties: true } },
        },
      },
      render: (_args, value) => TEXT(value.checks.map((c) => '[' + c.status + '] ' + c.id + ': ' + c.detail).join('\n')),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const checks = []
      const capabilities = {
        recognize: true, prompt: true, card: false, generate: false, views: false, print: false, web: false,
      }

      const probeFile = path.join(runsRoot, '.i2p-write-probe')
      let writable = true
      try {
        await fs.mkdir(runsRoot, { recursive: true })
        await fs.writeFile(probeFile, 'ok', 'utf8')
        await fs.rm(probeFile, { force: true })
      } catch (error) {
        writable = false
        checks.push({ id: 'runsRoot', status: 'fail', detail: runsRoot + ' (' + error.message + ')' })
      }
      if (writable) checks.push({ id: 'runsRoot', status: 'ok', detail: runsRoot })

      const python = await findPython()
      if (python?.pillow) {
        checks.push({ id: 'python', status: 'ok', detail: python.path + ' | python ' + python.python + ' | Pillow ' + python.pillow })
        capabilities.card = true
      } else if (python) {
        checks.push({
          id: 'python',
          status: 'warn',
          detail: python.path + ' | python ' + python.python + ' | Pillow missing. Install it (python -m pip install pillow) '
            + 'or point pythonPath at a Python that has it; without it only the prompt card is unavailable.',
        })
      } else {
        checks.push({
          id: 'python',
          status: 'warn',
          detail: 'no Python found. The prompt card needs Python 3 with Pillow; set pythonPath or install Python. '
            + 'Everything else works without it.',
        })
      }

      const blender = await findBlender({ configured: config.blenderPath, signal: exec.signal })
      if (blender) {
        checks.push({ id: 'blender', status: 'ok', detail: blender.path + ' | ' + blender.version })
        capabilities.views = true
        capabilities.print = true
      } else {
        checks.push({
          id: 'blender',
          status: 'warn',
          detail: 'Blender not found. Six views, the STL export and the drawing sheet need it; '
            + 'set blenderPath or put blender on PATH. Everything before the model still works.',
        })
      }

      const missingAssets = []
      for (const name of VIEWER_ASSETS) {
        const stat = await fs.stat(path.join(VIEWER_ASSET_DIR, name)).catch(() => null)
        if (!stat?.isFile()) missingAssets.push(name)
      }
      const viewerVersion = await fs.readFile(path.join(VIEWER_ASSET_DIR, 'VERSION'), 'utf8').catch(() => '')
      if (missingAssets.length === 0) {
        checks.push({ id: 'viewer', status: 'ok', detail: (viewerVersion.split('\n')[0].trim() || 'three.js') + ' | shipped with the plugin' })
        capabilities.web = true
      } else {
        checks.push({
          id: 'viewer',
          status: 'fail',
          detail: 'the bundled viewer is incomplete (missing ' + missingAssets.join(', ') + '); reinstall the plugin',
        })
      }

      const key = await tripoKey()
      if (key) {
        checks.push({ id: 'tripo', status: 'ok', detail: 'key present via ' + key.source + ' (' + key.key.length + ' chars, not shown)' })
        capabilities.generate = true
      } else {
        checks.push({
          id: 'tripo',
          status: 'missing',
          detail: 'no Tripo key. Set ' + (config.tripoApiKeyEnv || 'TRIPO_API_KEY') + ' as an environment variable, '
            + 'add tripoApiKey to the plugin config, or write the key to ~/.dsh/i2p/tripo_api_key.txt',
        })
      }

      return {
        ok: Object.values(capabilities).every(Boolean),
        runsRoot,
        repoRoot,
        capabilities,
        checks,
        note: 'capabilities reflect local tooling only; Tripo credits are checked at submit time.',
      }
    },
  })

  // -------------------------------------------------------- create project
  register({
    name: 'i2p_create_project',
    description: 'Start an Image2Project run: archive one photo read-only, record its real format/pixels/sha256, and create the run directory. Call this before looking at the image with read_image.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'image_path'],
      properties: {
        title: { type: 'string', description: 'Short project title shown in the run manifest.' },
        image_path: { type: 'string', description: 'Absolute path to the source photo (PNG/JPEG/WebP, max 20 MB).' },
        run_id: { type: 'string', description: 'Optional explicit run id; defaults to run-<timestamp>.' },
        source_note: { type: 'string', description: 'Where the photo came from, e.g. "user upload".' },
        user_dimensions: { type: 'string', description: 'A real dimension the user provided, if any. Never guess one.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' }, run_id: { type: 'string' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'run ' + value.run_id + ' ready',
          'image ' + value.image.filename + ' | ' + value.image.width + 'x' + value.image.height + ' ' + value.image.format + ' | ' + value.image.bytes + ' bytes',
          'sha256 ' + value.image.sha256,
          'next: read the photo with read_image, then call i2p_save_recognition',
        ])
        : 'error: ' + value.error),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const imagePath = String(args.image_path || '').trim()
      if (!path.isAbsolute(imagePath)) throw new Error('image_path must be an absolute path')
      const stat = await fs.stat(imagePath).catch(() => null)
      if (!stat?.isFile()) throw new Error('image not found: ' + imagePath)
      if (stat.size > MAX_IMAGE_BYTES) throw new Error('image is larger than 20 MB')

      const buf = await fs.readFile(imagePath)
      const sniffed = sniffImage(buf)
      if (!sniffed) throw new Error('unsupported image: content is not PNG, JPEG or WebP')
      if (sniffed.width <= 0 || sniffed.height <= 0) throw new Error('could not read pixel dimensions from the image header')

      const runId = args.run_id ? String(args.run_id) : 'run-' + stampLocal()
      const runDir = runDirOf(runsRoot, runId)
      const existing = await fs.stat(path.join(runDir, 'manifest.json')).catch(() => null)
      if (existing) throw new Error('run already exists: ' + runId)

      await ensureRunDirs(runsRoot, runId)
      const ext = sniffed.format === 'jpeg' ? 'jpg' : sniffed.format
      const filename = safeBaseName(imagePath, ext)
      const archived = path.join(runDir, 'original', filename)
      await fs.copyFile(imagePath, archived)
      const sha256 = await sha256File(archived)

      const meta = {
        filename,
        source_path: imagePath,
        archived_path: toStoredPath(repoRoot, archived),
        archived_at: nowIso(),
        bytes: stat.size,
        sha256,
        format: sniffed.format,
        width: sniffed.width,
        height: sniffed.height,
        user_dimensions: args.user_dimensions ?? '',
        readonly: true,
      }
      await writeJson(path.join(runDir, 'original', 'META.json'), meta)

      const manifest = defaultManifest(runId, String(args.title))
      manifest.input = meta
      manifest.logs = [{ at: nowIso(), event: 'intake', image: imagePath, sha256 }]
      await saveManifest(runsRoot, runId, manifest)

      return { ok: true, run_id: runId, run_dir: runDir, image: meta, manifest: path.join(runDir, 'manifest.json') }
    },
  })

  // ------------------------------------------------------ save recognition
  register({
    name: 'i2p_save_recognition',
    description: 'Store what you actually saw in the photo as a structured recognition record. The tool owns identity fields (run id, image sha256, pixels, provenance) so you only supply the observed content. Returns validation errors instead of saving when the record is incomplete.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'recognition', 'observation'],
      properties: {
        run_id: { type: 'string' },
        recognition: {
          type: 'object',
          additionalProperties: true,
          description: 'Observed content: object_category (string[]), subject_scope {description,bbox_normalized[4],confidence}, subjects[] {id,name,category,must_keep,is_manmade,bbox_normalized,components[{id,name,type,must_keep,note}]}, spatial_relations[{from,relation,to}], key_structures[], visible_colors_textures[], simplifiable[], background_to_ignore[], unknown_or_invisible[], optional feature_evidence[{feature,evidence_status,importance}]',
        },
        observation: { type: 'string', description: 'Your own short account of what the photo shows and what stayed uncertain. Stored as the recognition evidence file; not parsed.' },
        vision_model: { type: 'string', description: 'Optional actual host model label, if known; never guess it.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'recognition ' + value.version + ' saved (' + value.sha256.slice(0, 12) + ')',
          'scope ' + value.scope.status + ': ' + value.scope.reason,
          value.subjects.map((s) => '  [' + s.id + '] ' + s.name + ' | ' + s.category + ' | must_keep ' + s.must_keep + (s.components.length ? ' | parts: ' + s.components.join('、') : '')).join('\n'),
          '',
          value.next_step,
        ])
        : 'recognition not saved:\n  - ' + value.errors.join('\n  - ')),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      if (!manifest.input) throw new Error('this run has no archived photo yet; call i2p_create_project first')
      const runDir = runDirOf(runsRoot, runId)

      let current = null
      try { current = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest) } catch { current = null }

      const visionModel=typeof args.vision_model==='string'&&args.vision_model.trim()?args.vision_model.trim().slice(0,200):undefined
      const { record } = assembleRecognition(args.recognition, { runId, input: manifest.input, observation: null, visionModel })
      const errors = validateRecognition(record, runId)
      if (errors.length > 0) {
        return { ok: false, errors, hint: 'fix these fields and call i2p_save_recognition again; nothing was written.' }
      }

      const unchanged = current ? semanticKey(current.data) === semanticKey(record) : false
      let version
      let outAbs
      if (unchanged) {
        version = manifest.recognition.version
        outAbs = current.abs
        const previous = current.data.provenance ?? {}
        record.provenance.review = previous.review ?? record.provenance.review
        record.provenance.vision_raw_file = previous.vision_raw_file ?? null
        record.provenance.vision_raw_sha256 = previous.vision_raw_sha256 ?? null
        record.provenance.authored_at = previous.authored_at ?? record.provenance.authored_at
      } else {
        version = await nextRecognitionVersion(runsRoot, runId)
        const observationAbs = path.join(runDir, 'recognition', 'observation-' + stampLocal() + '.md')
        const observationText = '# Agent observation\n\n' + String(args.observation).trim() + '\n'
        await writeTextFile(observationAbs, observationText)
        record.provenance.vision_raw_file = toStoredPath(repoRoot, observationAbs)
        record.provenance.vision_raw_sha256 = sha256Text(observationText)
        record.provenance.authored_at = nowIso()
        outAbs = path.join(runDir, 'recognition', 'recognition-v' + version + '.json')
      }

      await writeJson(outAbs, record)
      const digest = await sha256File(outAbs)

      const reviewRecord = {
        run_id: runId,
        version,
        status: record.provenance.review?.status ?? 'pending_user_review',
        reviewer: record.provenance.review?.reviewer ?? null,
        reviewed_at: record.provenance.review?.reviewed_at ?? null,
        file: toStoredPath(repoRoot, outAbs),
        file_sha256: digest,
        vision_raw_sha256: record.provenance.vision_raw_sha256,
      }
      await writeJson(path.join(runDir, 'recognition', 'review-record.json'), reviewRecord)

      const scope = classify(record, null)
      const scopeAbs = path.join(runDir, 'recognition', 'object-scope.json')
      await writeJson(scopeAbs, { run_id: runId, evaluated_at: nowIso(), ...scope })

      invalidateForRecognition(manifest, record)
      manifest.recognition = {
        version,
        file: toStoredPath(repoRoot, outAbs),
        sha256: digest,
        review_status: reviewRecord.status,
        vision_raw: record.provenance.vision_raw_file,
        subject_count: record.subject_count,
        object_category: record.object_category,
        authored_by: record.provenance.vision_model,
      }
      manifest.object_scope = {
        status: scope.status,
        reason: scope.reason,
        file: toStoredPath(repoRoot, scopeAbs),
        sha256: await sha256File(scopeAbs),
        target_subject_ids: scope.target_subject_ids,
        evaluated_at: nowIso(),
        user_confirmation_required: scope.user_confirmation_required,
      }
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        version,
        file: manifest.recognition.file,
        sha256: digest,
        subjects: record.subjects.map((s) => ({
          id: String(s.id),
          name: String(s.name ?? ''),
          category: String(s.category ?? ''),
          must_keep: s.must_keep !== false,
          components: (s.components ?? []).map((c) => String(c?.name ?? c?.id ?? '')),
        })),
        scope: { status: scope.status, reason: scope.reason, target_subject_ids: scope.target_subject_ids },
        next_step: 'Show the subjects to the user and ask, in one message: which subject is the target, and STRUCTURE (structure-first) or TEXTURE (texture-first). Then call i2p_confirm with the user\'s exact words.',
      }
    },
  })

  // --------------------------------------------------------------- confirm
  register({
    name: 'i2p_confirm',
    description: 'Record the human decision that unlocks reconstruction: which subjects are the target and whether this run is STRUCTURE- or TEXTURE-first. Requires the user\'s own words; the agent may not invent them. Re-run it whenever the choice changes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'subject_ids', 'mode', 'user_answer'],
      properties: {
        run_id: { type: 'string' },
        subject_ids: { type: 'array', items: { type: 'string' }, description: 'Subject ids the user chose as the target.' },
        mode: { type: 'string', enum: ['STRUCTURE', 'TEXTURE'], description: 'STRUCTURE = geometry first; TEXTURE = keep visible colour/material. There is no default.' },
        user_answer: { type: 'string', description: 'The user\'s answer, quoted as they said it.' },
        reviewer: { type: 'string', description: 'Who confirmed; defaults to "user".' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(summarize([
        'confirmed: subjects ' + value.subject_ids.join(', ') + ' | mode ' + value.mode,
        'scope ' + value.scope.status + ': ' + value.scope.reason,
        value.next_step,
      ])),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const ids = (args.subject_ids ?? []).map((x) => String(x))
      if (ids.length === 0) throw new Error('subject_ids must list at least one subject id')
      const mode = String(args.mode)
      if (mode !== 'STRUCTURE' && mode !== 'TEXTURE') throw new Error('mode must be STRUCTURE or TEXTURE')
      const userAnswer = String(args.user_answer ?? '').trim()
      if (!userAnswer) throw new Error('user_answer is required: quote what the user actually said. Do not invent consent.')
      const reviewer = String(args.reviewer ?? 'user')

      const manifest = await loadManifest(runsRoot, runId)
      const runDir = runDirOf(runsRoot, runId)
      const current = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest)
      const recognition = current.data
      const known = new Set((recognition.subjects ?? []).map((s) => String(s?.id)))
      const unknown = ids.filter((id) => !known.has(id))
      if (unknown.length > 0) {
        throw new Error('unknown subject ids: ' + unknown.join(', ') + ' (known: ' + [...known].join(', ') + ')')
      }
      const scope = classify(recognition, ids)
      if (scope.status !== 'ACCEPT') throw new Error('对象准入未通过：' + scope.reason + '（' + scope.status + '）')

      const at = nowIso()
      recognition.provenance = recognition.provenance ?? {}
      const previousReview = recognition.provenance.review ?? {}
      recognition.provenance.review = {
        status: 'approved',
        reviewer,
        reviewed_at: at,
        channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
        changes: [...(previousReview.changes ?? []), 'confirmed in DSH: ' + userAnswer],
      }
      await writeJson(current.abs, recognition)
      const digest = await sha256File(current.abs)

      await writeJson(path.join(runDir, 'recognition', 'review-record.json'), {
        run_id: runId,
        version: manifest.recognition.version,
        status: 'approved',
        reviewer,
        reviewed_at: at,
        channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
        file: manifest.recognition.file,
        file_sha256: digest,
      })

      const scopeAbs = path.join(runDir, 'recognition', 'object-scope.json')
      await writeJson(scopeAbs, { run_id: runId, evaluated_at: at, ...scope })

      invalidateForChoice(manifest)
      manifest.recognition = { ...manifest.recognition, sha256: digest, review_status: 'approved' }
      manifest.object_selection = {
        subject_ids: ids,
        selected_at: at,
        selected_by: reviewer,
        channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
      }
      manifest.mode_choice = {
        mode,
        chosen_at: at,
        chosen_by: reviewer,
        approval_channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
      }
      manifest.object_scope = {
        status: scope.status,
        reason: scope.reason,
        file: toStoredPath(repoRoot, scopeAbs),
        sha256: await sha256File(scopeAbs),
        selected_subject_ids: ids,
        evaluated_at: at,
        user_confirmation_required: scope.user_confirmation_required,
      }
      manifest.status = {
        ...(manifest.status ?? {}),
        human_review: 'approved',
        human_reviewer: reviewer,
        human_reviewed_at: at,
        review_channel: 'dsh.ask_user_question',
        recognition_version: manifest.recognition.version,
        recognition_sha256: digest,
      }
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        subject_ids: ids,
        mode,
        scope: { status: scope.status, reason: scope.reason, target_subject_ids: scope.target_subject_ids },
        next_step: 'call i2p_build_prompt to generate the constraint prompt, then show it to the user before any paid call.',
      }
    },
  })

  // ---------------------------------------------------------- build prompt
  register({
    name: 'i2p_build_prompt',
    description: 'Generate the reviewable reconstruction-constraint prompt from the approved recognition record and the confirmed subject/mode choice. Deterministic: identical inputs reproduce the same text and sha256, and an unchanged prompt keeps its version.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        mode: { type: 'string', enum: ['STRUCTURE', 'TEXTURE'], description: 'Optional; must match the confirmed mode.' },
        version: { type: 'string', description: 'Requested artifact version like v3. Defaults to v3.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'prompt ' + value.version + ' -> ' + value.file,
          'sha256 ' + value.sha256 + ' | ' + value.chars + ' chars | category ' + value.category + ' | mode ' + value.mode,
          '',
          value.text,
        ])
        : 'prompt not generated:\n  - ' + value.errors.join('\n  - ')),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const context = await currentContext(runsRoot, repoRoot, runId, { requirePrompt: false })
      const mode = args.mode ? String(args.mode) : context.mode
      if (mode !== context.mode) {
        throw new Error('mode ' + mode + ' differs from the confirmed mode ' + context.mode + '; call i2p_confirm first')
      }

      const recognition = {
        ...context.recognition,
        _source_file: toStoredPath(repoRoot, context.recognitionPath),
        _source_sha256: context.recognitionSha,
      }
      const built = buildPrompt(recognition, mode, context.selection)
      if (built.meta.requires_recognition_update) {
        return { ok: false, errors: built.meta.warnings, hint: 'some observations are not bound to the selected subject; amend the recognition record and confirm again.' }
      }
      built.meta.source_input_sha256 = context.inputSha
      built.meta.selection_sha256 = selectionDigest(context.selection)

      const promptDir = path.join(runDirOf(runsRoot, runId), 'prompt')
      const chosen = await artifactVersion(promptDir, mode, args.version ?? 'v3', built.meta)
      if (!chosen.reused) {
        await writeTextFile(chosen.textPath, built.text)
        built.meta.text_file = toStoredPath(repoRoot, chosen.textPath)
        built.meta.artifact_version = chosen.version
        await writeJson(chosen.jsonPath, built.meta)
      }

      const manifest = await loadManifest(runsRoot, runId)
      const previous = manifest.prompt
      manifest.prompt = {
        mode,
        version: chosen.version,
        text_file: toStoredPath(repoRoot, chosen.textPath),
        text_sha256: built.meta.text_sha256,
        json_file: toStoredPath(repoRoot, chosen.jsonPath),
        source_recognition_file: toStoredPath(repoRoot, context.recognitionPath),
        source_recognition_sha256: context.recognitionSha,
        chars: built.meta.text_chars,
        category: built.meta.category,
        selected_subject_ids: built.meta.selected_subject_ids,
        source_input_sha256: built.meta.source_input_sha256,
        selection_sha256: built.meta.selection_sha256,
        requires_recognition_update: false,
        constraint_delivery: built.meta.constraint_delivery,
      }
      if (JSON.stringify(previous) !== JSON.stringify(manifest.prompt)) invalidateForPrompt(manifest)
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        mode,
        version: chosen.version,
        file: manifest.prompt.text_file,
        json_file: manifest.prompt.json_file,
        sha256: built.meta.text_sha256,
        chars: built.meta.text_chars,
        category: built.meta.category,
        title: built.meta.title,
        reused: chosen.reused,
        text: built.text,
      }
    },
  })

  // ---------------------------------------------------------------- status
  register({
    name: 'i2p_status',
    description: 'Truthful run status derived from files and hashes (never from a stored "done" flag), or a list of recent runs. Use it before claiming any stage is finished.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        run_id: { type: 'string', description: 'Omit to list recent runs.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.listed
        ? value.runs.map((r) => r.run_id + ' | ' + (r.title ?? '-') + ' | ' + r.stage + ' | ' + (r.updated_at ?? '-')).join('\n')
        : value.stages.map((s) => '[' + s.status + '] ' + s.stage + ': ' + s.detail).join('\n') + '\n\nnext: ' + value.next_action),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)

      if (!args.run_id) {
        const entries = await fs.readdir(runsRoot, { withFileTypes: true }).catch(() => [])
        const runs = []
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue
          const manifest = await readJson(path.join(runsRoot, entry.name, 'manifest.json')).catch(() => null)
          if (!manifest) continue
          const stage = manifest.model?.sha256 ? 'model-locked'
            : manifest.prompt?.text_file ? 'prompt'
              : manifest.recognition?.file ? 'recognition'
                : 'intake'
          runs.push({ run_id: entry.name, title: manifest.title ?? null, updated_at: manifest.updated_at ?? null, stage })
        }
        runs.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        return { listed: true, ok: true, runs_root: runsRoot, runs: runs.slice(0, 30) }
      }

      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      const stages = []
      const push = (stage, status, detail) => stages.push({ stage, status, detail })

      // input
      if (!manifest.input?.archived_path) push('input', 'missing', 'no archived photo')
      else {
        const abs = path.isAbsolute(manifest.input.archived_path) ? manifest.input.archived_path : path.resolve(repoRoot, manifest.input.archived_path)
        const digest = await sha256File(abs).catch(() => null)
        push('input', digest === manifest.input.sha256 ? 'ok' : 'stale', (digest === manifest.input.sha256 ? 'photo verified ' : 'photo hash mismatch ') + manifest.input.sha256.slice(0, 12))
      }

      // recognition
      if (!manifest.recognition?.file) push('recognition', 'missing', 'no recognition record')
      else {
        const abs = path.isAbsolute(manifest.recognition.file) ? manifest.recognition.file : path.resolve(repoRoot, manifest.recognition.file)
        const digest = await sha256File(abs).catch(() => null)
        const review = manifest.recognition.review_status
        push('recognition', digest !== manifest.recognition.sha256 ? 'stale' : review === 'approved' ? 'ok' : 'pending',
          'v' + manifest.recognition.version + ' | ' + review + ' | ' + (digest === manifest.recognition.sha256 ? 'hash ok' : 'hash mismatch'))
      }

      // confirm
      if (manifest.object_selection?.subject_ids && manifest.mode_choice?.mode) {
        push('confirm', 'ok', 'subjects ' + manifest.object_selection.subject_ids.join(', ') + ' | ' + manifest.mode_choice.mode)
      } else {
        push('confirm', 'pending', 'subject/mode not confirmed by the user')
      }

      // prompt
      if (!manifest.prompt?.text_file) push('prompt', 'missing', 'no constraint prompt yet')
      else {
        const abs = path.isAbsolute(manifest.prompt.text_file) ? manifest.prompt.text_file : path.resolve(repoRoot, manifest.prompt.text_file)
        const digest = await sha256File(abs).catch(() => null)
        push('prompt', digest === manifest.prompt.text_sha256 && !manifest.prompt.stale ? 'ok' : 'stale',
          manifest.prompt.version + ' | ' + manifest.prompt.chars + ' chars | ' + (digest === manifest.prompt.text_sha256 ? 'hash ok' : 'hash mismatch'))
      }

      async function verifies(file, sha) {
        if (!file || !sha) return false
        try { return await sha256File(await resolveRunArtifact(runsRoot, repoRoot, runId, file)) === sha }
        catch { return false }
      }
      const card = manifest.prompt_card
      if (!card?.card_file) push('prompt_card', 'missing', 'not rendered')
      else push('prompt_card', await verifies(card.card_file, card.card_sha256) && card.prompt_sha256 === manifest.prompt?.text_sha256 ? 'ok' : 'stale', card.card_file)

      // model
      const candidate = Object.values(manifest.models ?? {}).find(m => m?.sha256 && !m.stale)
      if (!manifest.model?.file) {
        if (candidate?.sha256) {
          const viewCount = candidate.views?.files?.length ?? 0
          push('model', 'pending', 'candidate downloaded (' + String(candidate.sha256).slice(0, 12) + '), '
            + (viewCount >= 6 ? viewCount + ' views rendered' : viewCount === 0 ? 'no views rendered yet' : viewCount + ' of 6 views')
            + ', not locked')
        } else {
          push('model', 'missing', 'no locked model')
        }
      } else {
        const abs = path.isAbsolute(manifest.model.file) ? manifest.model.file : path.resolve(repoRoot, manifest.model.file)
        const digest = await sha256File(abs).catch(() => null)
        push('model', digest === manifest.model.sha256 && !manifest.model.stale ? 'ok' : 'stale',
          'variant ' + (manifest.model.variant ?? '?') + ' | ' + (digest === manifest.model.sha256 ? 'hash ok' : 'hash mismatch') + ' | quality ' + (manifest.model.quality_status ?? 'unknown'))
      }

      // deliverables: print and engineering join this list when they exist
      const describe = {
        web: (record) => (record.model_inline ? 'single file, opens offline' : 'model.glb beside it, needs a server'),
        print: (record) => (record.watertight ? 'closed shell' : 'open shell') + ' · ' + (record.target_mm ?? '?') + ' mm',
        engineering: (record) => (record.width_mm ?? '?') + ' × ' + (record.depth_mm ?? '?') + ' × ' + (record.height_mm ?? '?') + ' mm',
      }
      const describePattern = (record) => (record.cuttable ? 'cuttable' : 'NOT cuttable')
        + ' · ' + (record.pieces ?? '?') + ' pieces · ' + (record.pages ?? '?') + ' pages'
      const describeAll = { ...describe, pattern: describePattern }
      for (const kind of ['web', 'print', 'engineering', 'pattern']) {
        const record = manifest.deliverables?.[kind]
        if (!record) { push(kind, 'missing', 'not generated'); continue }
        if (record.stale) { push(kind, 'stale', record.stale_reason ?? 'the declared size changed'); continue }
        const files = kind === 'engineering' ? [[record.png, record.png_sha256], [record.pdf, record.pdf_sha256]]
          : kind === 'pattern' ? [[record.pdf, record.pdf_sha256], [record.assembly, record.assembly_sha256], [record.report, record.report_sha256]]
          : [[record.file, record.sha256]]
        const valid = (await Promise.all(files.map(([file, sha]) => verifies(file, sha)))).every(Boolean)
        const externalModelValid = kind !== 'web' || record.model_inline !== false ||
          (await verifies(path.join(path.dirname(record.file), 'model.glb'), record.model_sha256))
        const modelMatches = kind === 'pattern' || (!!manifest.model?.sha256 && !manifest.model.stale && record.model_sha256 === manifest.model.sha256)
        if (!valid || !modelMatches || !externalModelValid) { push(kind, 'stale', 'artifact hash or source model does not match'); continue }
        push(kind, kind === 'pattern' && !record.cuttable ? 'pending' : 'ok', describeAll[kind]?.(record) ?? (record.status ?? 'generated'))
      }

      const firstGap = stages.find((s) => s.status !== 'ok')
      const nextAction = !firstGap ? 'all recorded stages verify; deliver or review remaining quality gates'
        : firstGap.stage === 'input' ? 'call i2p_create_project'
          : firstGap.stage === 'recognition' ? 'call i2p_save_recognition, then confirm with the user'
            : firstGap.stage === 'confirm' ? 'call i2p_confirm with the user\'s choice'
              : firstGap.stage === 'prompt' ? 'call i2p_build_prompt'
                : firstGap.stage === 'prompt_card' ? 'render the prompt card'
                  : firstGap.stage === 'model' ? (candidate?.sha256
                    ? 'review the downloaded candidate, then lock it'
                    : 'generate with Tripo, check the model, then lock it')
                    : firstGap.stage === 'web' ? 'build the web deliverable with i2p_web_deliverable'
                      : 'regenerate the stale deliverable'

      return {
        listed: false,
        ok: firstGap === undefined,
        run_id: runId,
        declared_size: manifest.size ?? null,
        stages,
        next_action: nextAction,
      }
    },
  })

  // ----------------------------------------------------------- prompt card
  register({
    name: 'i2p_prompt_card',
    description: 'Render the current constraint prompt as a reviewable Prompt Card PNG (a text card, not a picture of the object). Renders the full prompt text with pixel-accurate wrapping, records text and card sha256, and is deterministic: the same prompt always produces the same PNG bytes. Call read_image on the returned path to show it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        font: { type: 'string', description: 'Optional absolute path to a CJK .ttf/.ttc; defaults to the system font the engine finds.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'prompt card -> ' + value.card_file,
          value.width + 'x' + value.height + ' px | ' + value.bytes + ' bytes | body font ' + value.body_font_px + 'px | ' + value.font,
          'prompt sha256 ' + value.prompt_sha256,
          'card   sha256 ' + value.card_sha256,
          '',
          'call read_image on card_file to show it to the user',
        ])
        : 'prompt card not rendered: ' + value.error),
    },
    timeoutMs: 120000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const context = await currentContext(runsRoot, repoRoot, runId)
      const manifest = context.manifest
      const mode = context.mode
      const version = String(manifest.prompt.version ?? 'v1')
      if (!/^v[0-9]+$/.test(version)) throw new Error('invalid prompt version: ' + version)
      const runDir = runDirOf(runsRoot, runId)

      let promptMeta = null
      if (manifest.prompt.json_file) {
        const metaAbs = path.isAbsolute(manifest.prompt.json_file)
          ? manifest.prompt.json_file
          : path.resolve(repoRoot, manifest.prompt.json_file)
        promptMeta = await readJson(metaAbs).catch(() => null)
      }
      const promptAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, manifest.prompt.text_file)
      const promptText = await fs.readFile(promptAbs, 'utf8')
      const blocks = blocksFromPrompt(promptMeta, promptText)
      if (blocks.length === 0) throw new Error('the current prompt has no sections to lay out')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) {
        return {
          ok: false,
          error: 'no Python with Pillow + a CJK font was found. Install Pillow or set pythonPath. Tried: ' + python.failures.join(' | '),
        }
      }

      const paths = cardPaths(runDir, mode, version)
      const spec = buildCardSpec({
        runId,
        mode,
        version,
        promptSha: manifest.prompt.text_sha256,
        blocks,
        font: typeof args.font === 'string' && args.font.trim() ? args.font.trim() : undefined,
      })
      const rendered = await runEngine(python.python, CARD_SCRIPT, {
        args: ['--out', paths.png],
        input: spec,
        timeoutMs: 90000,
        signal: exec.signal,
      })
      const cardSha = await sha256File(paths.png)
      const cardFile = toStoredPath(repoRoot, paths.png)
      const record = {
        mode,
        version,
        prompt_file: manifest.prompt.text_file,
        prompt_sha256: manifest.prompt.text_sha256,
        card_file: cardFile,
        card_sha256: cardSha,
        card_width: rendered.width,
        card_height: rendered.height,
        card_bytes: rendered.bytes,
        body_font_px: rendered.body_font_px,
        font: rendered.font,
        renderer_version: CARD_RENDERER_VERSION,
        rendered_at: nowIso(),
        note: '文字卡片；正文按原提示词逐行排版，像素宽度换行，未删减字符；仅作审核副本，不进入重建输入。',
      }
      await writeJson(paths.json, { run_id: runId, ...record })

      const latest = await loadManifest(runsRoot, runId)
      latest.prompt_card = record
      latest.prompt_card_candidates = { ...(latest.prompt_card_candidates ?? {}), [mode]: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        mode,
        version,
        card_file: cardFile,
        card_sha256: cardSha,
        prompt_sha256: record.prompt_sha256,
        width: rendered.width,
        height: rendered.height,
        bytes: rendered.bytes,
        body_font_px: rendered.body_font_px,
        font: path.basename(rendered.font),
        renderer_version: CARD_RENDERER_VERSION,
      }
    },
  })

  // ------------------------------------------------------------ tripo: balance
  register({
    name: 'i2p_tripo_balance',
    description: 'Read the Tripo credit balance and work out which site (.ai or .com) this API key belongs to. Read-only, costs nothing. Use it before proposing a paid generation.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'Tripo ' + value.domain + ' | balance ' + String(value.balance) + (value.currency ? ' ' + value.currency : ''),
          'key from ' + value.key_source,
          value.note ?? '',
        ])
        : 'balance unavailable: ' + value.error),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const { repoRoot } = await resolveEnv(exec)
      const conn = await tripoConnect(exec)
      const balance = conn.balance ?? {}
      return {
        ok: balance.ok === true,
        domain: conn.domain,
        base_url: conn.baseUrl,
        balance: balance.ok ? balance.balance : null,
        currency: balance.ok ? balance.currency : null,
        frozen: balance.ok ? balance.frozen : null,
        key_source: conn.keySource,
        tried: balance.attempts ?? conn.tried ?? null,
        error: balance.ok ? null : (balance.error ?? 'balance unavailable'),
        note: balance.ok ? null : 'the key may still work for generation; balance is only a preflight',
      }
    },
  })

  // ------------------------------------------------------------- tripo: submit
  register({
    name: 'i2p_tripo_submit',
    description: 'Submit one paid Tripo image-to-model task from the archived photo. Refuses to run without an explicit approval object carrying the user\'s own words, refuses when a task is already active, and refuses when the balance is known to be zero. Shows nothing here: ask the user first, then pass their answer.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'approval'],
      properties: {
        run_id: { type: 'string' },
        approval: {
          type: 'object',
          additionalProperties: false,
          required: ['confirmed', 'user_answer'],
          properties: {
            confirmed: { type: 'boolean', description: 'Must be true. Only after the user agreed in this turn.' },
            user_answer: { type: 'string', description: 'The user\'s own words approving the spend.' },
          },
        },
        model: { type: 'string', description: 'Tripo model id; defaults to the plugin config.' },
        crop: {
          type: 'string',
          enum: ['subject', 'full'],
          description: 'subject (default) sends only the confirmed subject so background objects are not modelled; full sends the whole photo.',
        },
        variant: {
          type: 'string',
          description: 'Which model slot this task fills; defaults to A. Use a new slot for a re-roll so the earlier model stays on disk.',
        },
        reroll: {
          type: 'boolean',
          description: 'Set true only when the user explicitly approved another paid generation for this run. The earlier attempt is archived, never overwritten.',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'submitted: task ' + value.task_id,
          'site ' + value.domain + ' | model ' + value.model + ' | balance before ' + String(value.balance_before ?? 'unknown'),
          'input ' + value.input.file + ' (' + value.input.sha256.slice(0, 12) + ', ' + value.input.bytes + ' bytes)',
          '',
          value.next_step,
        ])
        : 'not submitted: ' + value.error),
    },
    timeoutMs: 240000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const approval = args.approval ?? {}
      if (approval.confirmed !== true) {
        return { ok: false, error: 'approval.confirmed must be true. Ask the user in this turn and pass their answer; nothing was submitted.' }
      }
      const userAnswer = String(approval.user_answer ?? '').trim()
      if (!userAnswer) {
        return { ok: false, error: 'approval.user_answer is required: quote what the user actually said. Nothing was submitted.' }
      }

      const context = await currentContext(runsRoot, repoRoot, runId)
      const manifest = context.manifest
      const runDir = runDirOf(runsRoot, runId)
      const variant = checkedVariant(args.variant)
      const submissionPathAbs = path.join(runDir, 'submissions', variant + '.json')
      const previous = await readJson(submissionPathAbs).catch(() => null)
      const reroll = args.reroll === true
      for (const entry of await fs.readdir(path.dirname(submissionPathAbs))) {
        if (!entry.endsWith('.json')) continue
        const active = await readJson(path.join(path.dirname(submissionPathAbs), entry))
        if (['submitting', 'submission_outcome_unknown'].includes(active.status)) {
          return { ok: false, error: 'A submission outcome is unknown. Reconcile it in Tripo before any further paid call.' }
        }
        // Archived attempts from older versions may be present here.
        if (entry !== variant + '.json' && active.variant && entry !== active.variant + '.json') continue
        if (entry !== variant + '.json' && active.task_id &&
            !['downloaded', 'failed', 'expired', 'cancelled', 'canceled', 'banned'].includes(active.status)) {
          return { ok: false, error: 'Another variant already has a task. Poll it before another submission.', task_id: active.task_id }
        }
        if (entry !== variant + '.json' && active.status === 'downloaded' && !reroll) {
          return { ok: false, error: 'A new paid variant requires explicit reroll approval.' }
        }
      }
      if (previous && previous.task_id && !['failed', 'expired', 'cancelled', 'canceled'].includes(String(previous.status))) {
        if (!reroll || previous.status !== 'downloaded') {
          return {
            ok: false,
            error: 'this run already has a Tripo task (' + previous.task_id + ', status ' + previous.status + '). Poll it with i2p_tripo_status instead of paying twice. Pass reroll: true only when the user explicitly approved another paid generation.',
            task_id: previous.task_id,
          }
        }
        // keep the earlier attempt instead of overwriting it
        const archived = path.join(runDir, 'submissions', 'history', variant + '-' + String(previous.task_id).slice(0, 8) + '.json')
        await writeJson(archived, previous)
        const latest = await loadManifest(runsRoot, runId)
        latest.tripo_history = [...(latest.tripo_history ?? []), {
          task_id: previous.task_id,
          status: previous.status,
          model_file: previous.model_file ?? null,
          model_sha256: previous.model_sha256 ?? null,
          input_crop: previous.input_crop ?? null,
          superseded_at: nowIso(),
          superseded_by_variant: variant,
        }]
        await saveManifest(runsRoot, runId, latest)
      }

      const conn = await tripoConnect(exec)
      const balance = conn.balance ?? {}
      if (balance.ok && Number(balance.balance) <= 0) {
        return { ok: false, error: 'Tripo balance is ' + String(balance.balance) + '; top up before submitting. Nothing was submitted.' }
      }

      const inputSha = context.inputSha
      let inputAbs = context.original
      let cropRecord = null
      if (String(args.crop || 'subject') === 'subject') {
        // manifest.recognition is a reference record; the subject boxes live in the file it points at
        const recognitionFile = manifest.recognition?.file
        const recognitionDoc = recognitionFile
          ? await readJson(path.isAbsolute(recognitionFile) ? recognitionFile : path.resolve(repoRoot, recognitionFile)).catch(() => null)
          : null
        const chosen = (context.selection?.length ? context.selection : manifest.object_selection?.subject_ids) ?? []
        const boxes = (recognitionDoc?.subjects ?? [])
          .filter((subject) => chosen.includes(subject.id) && Array.isArray(subject.bbox_normalized))
          .map((subject) => subject.bbox_normalized)
        const fallback = recognitionDoc?.subject_scope?.bbox_normalized
        if (!boxes.length && context.scope.requires_target_crop) {
          return { ok: false, error: 'The selected subject needs its own bounding box; amend recognition and confirm again.' }
        }
        const usable = boxes.length > 0 ? boxes : (Array.isArray(fallback) ? [fallback] : [])
        if (usable.length > 0) {
          const union = usable.reduce((acc, box) => [
            Math.min(acc[0], box[0]), Math.min(acc[1], box[1]),
            Math.max(acc[2], box[2]), Math.max(acc[3], box[3]),
          ], [1, 1, 0, 0])
          const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
          if (!python.python) return { ok: false, error: 'cropping the input needs Python 3 with Pillow; install it or set pythonPath' }
          const cropPath = path.join(runDir, 'input', 'tripo-input-' + inputSha.slice(0, 8) + '-' + selectionDigest(context.selection).slice(0, 8) + '-' + context.recognitionSha.slice(0, 8) + '.png')
          cropRecord = await runEngine(python.python, CROP_SCRIPT, {
            args: ['--photo', context.original, '--out', cropPath],
            input: { bbox: union, margin: 0.08 },
            timeoutMs: 60000,
            signal: exec.signal,
          })
          cropRecord.file = toStoredPath(repoRoot, cropPath)
          inputAbs = cropPath
        }
      }
      const stat = await fs.stat(inputAbs)
      const uploadedSha = await sha256File(inputAbs)
      const model = String(args.model || config.tripoModel || 'v3.1-20260211')
      const uploaded = await uploadFile({ baseUrl: conn.baseUrl, key: conn.key, filePath: inputAbs, signal: exec.signal })
      // Journal intent before the paid POST; do not retry an uncertain outcome.
      await writeJson(submissionPathAbs, {
        run_id: runId, variant, mode: context.mode, status: 'submitting',
        domain: conn.domain, api_base: conn.baseUrl, model,
        source_input_sha256: inputSha, source_recognition_sha256: context.recognitionSha,
        input_file: toStoredPath(repoRoot, inputAbs), input_sha256: uploadedSha,
        input_bytes: stat.size, input_crop: cropRecord, upload_token: uploaded.token,
        approval: { confirmed: true, user_answer: userAnswer, recorded_at: nowIso() },
      })
      let created
      try {
        created = await imageToModel({ baseUrl: conn.baseUrl, key: conn.key, token: uploaded.token, model, signal: exec.signal })
      } catch (error) {
        // An ambiguous failure must never be auto-retried: it may have charged.
        const ambiguous = error?.code == null || error?.status >= 500 || error?.status === 408
        const failedAt = nowIso()
        await writeJson(submissionPathAbs, {
          run_id: runId,
          variant,
          mode: context.mode,
          domain: conn.domain,
          api_base: conn.baseUrl,
          model,
          input_file: toStoredPath(repoRoot, inputAbs),
          source_input_sha256: inputSha,
          input_sha256: uploadedSha,
          input_bytes: stat.size,
          approval: { confirmed: true, user_answer: userAnswer, recorded_at: failedAt },
          balance_before: balance.ok ? balance.balance : null,
          upload_token: uploaded.token,
          status: ambiguous ? 'submission_outcome_unknown' : 'failed',
          error: error?.message ?? String(error),
          failed_at: failedAt,
        })
        throw new Error('Tripo submission failed (' + (ambiguous ? 'outcome unknown, check the Tripo dashboard before retrying' : 'rejected') + '): ' + (error?.message ?? error))
      }

      const submittedAt = nowIso()
      const record = {
        run_id: runId,
        variant,
        mode: context.mode,
        tool: 'Tripo v3 OpenAPI (image-to-model)',
        domain: conn.domain,
        api_base: conn.baseUrl,
        model,
        source_input_sha256: inputSha,
        source_recognition_sha256: context.recognitionSha,
        selected_subject_ids: context.selection,
        prompt_sha256: manifest.prompt.text_sha256,
        input_file: toStoredPath(repoRoot, inputAbs),
        input_sha256: uploadedSha,
        input_bytes: stat.size,
        input_crop: cropRecord,
        approval: { confirmed: true, user_answer: userAnswer, recorded_at: submittedAt },
        balance_before: balance.ok ? balance.balance : null,
        balance_currency: balance.ok ? balance.currency : null,
        upload_token: uploaded.token,
        request_body: created.requestBody,
        task_id: created.taskId,
        status: 'queued',
        submitted_at: submittedAt,
        last_poll: null,
        model_output: null,
        native_text_prompt_sent: false,
      }
      if (previous) {
        const historyDir = path.join(runDir, 'submissions', 'history')
        await fs.mkdir(historyDir, { recursive: true })
        await writeJson(path.join(historyDir, 'a-' + stampLocal() + '.json'), previous)
      }
      await writeJson(submissionPathAbs, record)

      const latest = await loadManifest(runsRoot, runId)
      latest.submissions = [...(latest.submissions ?? []), {
        variant,
        task_id: created.taskId,
        status: 'queued',
        submitted_at: submittedAt,
        input_sha256: uploadedSha,
        source_input_sha256: inputSha,
        domain: conn.domain,
        model,
      }]
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        task_id: created.taskId,
        status: 'queued',
        domain: conn.domain,
        model,
        balance_before: record.balance_before,
        input: { file: record.input_file, sha256: uploadedSha, bytes: stat.size },
        submission_file: toStoredPath(repoRoot, submissionPathAbs),
        next_step: 'call i2p_tripo_status to poll; generation usually takes 1-3 minutes.',
      }
    },
  })

  // ------------------------------------------------------------- tripo: status
  register({
    name: 'i2p_tripo_status',
    description: 'Poll the Tripo task for this run, waiting up to wait_seconds. On success it downloads the GLB, verifies it is a GLB v2, records its sha256 and the credit delta. Safe to call repeatedly: a downloaded task is returned from disk without re-downloading.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        wait_seconds: { type: 'number', description: 'How long to wait inside this call (default 60, max 240).' },
        variant: { type: 'string', description: 'Which model slot to poll; defaults to A. Match the variant the task was submitted into.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'task ' + value.task_id + ' | ' + value.status + (value.progress !== undefined ? ' | ' + value.progress + '%' : ''),
          value.model_file ? 'model -> ' + value.model_file : '',
          value.model_sha256 ? 'sha256 ' + value.model_sha256 + ' | ' + value.bytes + ' bytes' : '',
          value.paid_credits !== null && value.paid_credits !== undefined ? 'credits spent ' + value.paid_credits : '',
          value.next_step ?? '',
        ])
        : 'status unavailable: ' + value.error),
    },
    timeoutMs: 300000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const runDir = runDirOf(runsRoot, runId)
      const variant = checkedVariant(args.variant)
      const submissionPathAbs = path.join(runDir, 'submissions', variant + '.json')
      const submission = await readJson(submissionPathAbs).catch(() => null)
      if (!submission?.task_id) {
        throw new Error('this run has no Tripo task; call i2p_tripo_submit first (it needs the user\'s approval)')
      }
      if (submission.status === 'downloaded' && submission.model_file) {
        const abs = path.isAbsolute(submission.model_file) ? submission.model_file : path.resolve(repoRoot, submission.model_file)
        const exists = await fs.stat(abs).catch(() => null)
        if (exists?.isFile() && await sha256File(abs) === submission.model_sha256) {
          return {
            ok: true,
            run_id: runId,
            task_id: submission.task_id,
            status: 'downloaded',
            progress: 100,
            model_file: submission.model_file,
            model_sha256: submission.model_sha256,
            bytes: submission.model_bytes,
            paid_credits: submission.paid_credits ?? null,
            cached: true,
          }
        }
      }

      const conn = await tripoConnect(exec)
      const waitMs = Math.min(Math.max(Number(args.wait_seconds ?? 60), 0), 240) * 1000
      const deadline = Date.now() + waitMs
      let task = null
      for (;;) {
        task = await getTask({ baseUrl: conn.baseUrl, key: conn.key, taskId: submission.task_id, signal: exec.signal })
        submission.last_poll = { at: nowIso(), status: task.status, progress: task.progress ?? null }
        if (TERMINAL_STATES.has(String(task.status))) break
        if (Date.now() + 3000 > deadline) break
        await sleep(3000, exec.signal)
      }

      const status = String(task.status)
      if (!TERMINAL_STATES.has(status)) {
        await writeJson(submissionPathAbs, submission)
        return {
          ok: true,
          run_id: runId,
          task_id: submission.task_id,
          status,
          progress: task.progress ?? null,
          model_file: null,
          next_step: 'still running; call i2p_tripo_status again',
        }
      }

      if (status !== 'success') {
        submission.status = status
        submission.error = 'task ended as ' + status
        submission.finished_at = nowIso()
        await writeJson(submissionPathAbs, submission)
        return { ok: false, error: 'Tripo task ended as ' + status, task_id: submission.task_id, status }
      }

      const url = modelUrlFromOutput(task.output)
      if (!url) {
        submission.status = 'success_no_model_url'
        submission.model_output = task.output
        await writeJson(submissionPathAbs, submission)
        return { ok: false, error: 'Tripo reported success but returned no model URL', task_id: submission.task_id, status }
      }

      const dest = path.join(runDir, 'models', variant, 'tripo-' + submission.task_id + '.glb')
      const downloaded = await downloadModel({ url, dest, signal: exec.signal })
      const after = await tryBalance({ baseUrl: conn.baseUrl, key: conn.key, signal: exec.signal }).catch(() => null)
      let paidCredits = null
      if (after?.ok && typeof submission.balance_before === 'number' && typeof after.balance === 'number') {
        const delta = Number(submission.balance_before) - Number(after.balance)
        if (delta >= 0) paidCredits = delta
      }

      const at = nowIso()
      Object.assign(submission, {
        status: 'downloaded',
        model_file: toStoredPath(repoRoot, downloaded.path),
        model_sha256: downloaded.sha256,
        model_bytes: downloaded.bytes,
        model_output: task.output,
        downloaded_at: at,
        balance_after: after?.ok ? after.balance : null,
        paid_credits: paidCredits,
      })
      await writeJson(submissionPathAbs, submission)

      const manifest = await loadManifest(runsRoot, runId)
      manifest.models = { ...(manifest.models ?? {}) }
      manifest.models[variant] = {
        variant,
        file: submission.model_file,
        model_file: submission.model_file,
        sha256: downloaded.sha256,
        model_sha256: downloaded.sha256,
        bytes: downloaded.bytes,
        model_bytes: downloaded.bytes,
        task_id: submission.task_id,
        downloaded_at: at,
        mode: submission.mode,
        source_input_sha256: submission.source_input_sha256,
        source_recognition_sha256: submission.source_recognition_sha256,
        selected_subject_ids: submission.selected_subject_ids,
        prompt_sha256: submission.prompt_sha256,
        checked_at: null,
        acceptance: null,
      }
      if (paidCredits !== null) {
        manifest.cost = {
          paid_credits: (manifest.cost?.paid_credits ?? 0) + paidCredits,
          currency: after?.currency ?? submission.balance_currency ?? null,
          note: 'measured from the Tripo balance delta, not from a statement',
          measured_at: at,
          balance_before: submission.balance_before,
          balance_after: after?.balance ?? null,
        }
      }
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        task_id: submission.task_id,
        status: 'downloaded',
        progress: 100,
        model_file: submission.model_file,
        model_sha256: downloaded.sha256,
        bytes: downloaded.bytes,
        paid_credits: paidCredits,
        next_step: 'call i2p_status, then review the model before locking it',
      }
    },
  })

  // ------------------------------------------------------------ model: views
  register({
    name: 'i2p_render_views',
    description: 'Render six orthographic views of the downloaded model with Blender and compose a labelled contact sheet. Refuses if the model file no longer matches its recorded sha256. View names describe camera positions, not the object\'s own front: compare with the original photo before calling one of them the front.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Model variant; defaults to A.' },
        size: { type: 'number', description: 'Square pixel size per view (default 900, max 2000).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'rendered ' + value.views.length + ' views at ' + value.size + 'px -> ' + value.views_dir,
          value.sheet_file ? 'contact sheet -> ' + value.sheet_file : 'contact sheet skipped (no Python/Pillow)',
          value.bounds ? 'bounds ' + value.bounds.extent.join(' x ') + ' units' : '',
          '',
          'open the contact sheet with read_image; the view names are camera positions, not the object front.',
        ])
        : 'views not rendered: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const size = Math.min(Math.max(Number(args.size || 900), 256), 2000)
      const manifest = await loadManifest(runsRoot, runId)
      const candidate = manifest.models?.[variant]
      if (!candidate?.file) {
        return { ok: false, error: 'no downloaded model for variant ' + variant + '; call i2p_tripo_status first' }
      }
      const modelAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, candidate.file)
      const modelSha = await sha256File(modelAbs)
      if (candidate.sha256 && modelSha !== candidate.sha256) {
        return { ok: false, error: 'model file no longer matches its recorded sha256; refusing to render a different file' }
      }

      const blender = await findBlender({ configured: config.blenderPath, signal: exec.signal })
      if (!blender) {
        return {
          ok: false,
          error: 'Blender not found. Install Blender 4.x/5.x, put it on PATH, or set blenderPath in the plugin config. Views are the review evidence, so this step cannot be skipped.',
        }
      }

      const runDir = runDirOf(runsRoot, runId)
      const viewsDir = path.join(runDir, 'models', variant, 'qa', 'views')
      const tmpDir = path.join(runDir, 'models', variant, 'qa', 'views-tmp')
      await fs.rm(tmpDir, { recursive: true, force: true })
      const rendered = await renderViews({
        blender: blender.path, script: VIEWS_SCRIPT, glb: modelAbs, outDir: tmpDir, size, signal: exec.signal,
      })
      const missing = VIEW_ORDER.filter((name) => !rendered.views.some((view) => view.view === name))
      if (missing.length > 0) {
        return { ok: false, error: 'Blender returned an incomplete set; missing ' + missing.join(', ') }
      }
      await fs.rm(viewsDir, { recursive: true, force: true })
      await fs.mkdir(path.dirname(viewsDir), { recursive: true })
      await fs.rename(tmpDir, viewsDir)

      const files = []
      for (const name of VIEW_ORDER) {
        const file = 'view_' + name + '.png'
        const abs = path.join(viewsDir, file)
        const sha = await sha256File(abs)
        const stat = await fs.stat(abs)
        files.push({ view: name, file, sha256: sha, bytes: stat.size })
      }

      let sheetFile = null
      let sheetError = null
      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (python.python) {
        try {
          const sheetAbs = path.join(viewsDir, 'sheet.png')
          await runEngine(python.python, SHEET_SCRIPT, {
            args: ['--out', sheetAbs],
            input: {
              title: 'Model views · ' + runId + ' · variant ' + variant,
              columns: 3,
              tile: 520,
              images: files.map((entry) => ({ path: path.join(viewsDir, entry.file), label: entry.view + '  (' + VIEW_HINT[entry.view] + ')' })),
            },
            timeoutMs: 60000,
            signal: exec.signal,
          })
          sheetFile = toStoredPath(repoRoot, sheetAbs)
        } catch (error) {
          sheetFile = null
          sheetError = error?.message ?? String(error)
        }
      }

      const at = nowIso()
      const record = {
        dir: toStoredPath(repoRoot, viewsDir),
        files: files.map((entry) => ({ view: entry.view, file: toStoredPath(repoRoot, path.join(viewsDir, entry.file)), sha256: entry.sha256, bytes: entry.bytes })),
        sheet: sheetFile,
        sheet_error: sheetError,
        size,
        blender_version: blender.version,
        bounds: rendered.bounds ?? null,
        meshes: rendered.meshes ?? null,
        rendered_at: at,
        model_sha256: modelSha,
      }
      const latest = await loadManifest(runsRoot, runId)
      latest.models = { ...(latest.models ?? {}) }
      latest.models[variant] = { ...(latest.models[variant] ?? {}), views: record, checked_at: null }
      await saveManifest(runsRoot, runId, latest)
      await writeJson(path.join(viewsDir, 'views.json'), { run_id: runId, variant, ...record })

      return {
        ok: true,
        run_id: runId,
        variant,
        size,
        views_dir: record.dir,
        views: record.files,
        sheet_file: sheetFile,
        bounds: rendered.bounds ?? null,
        blender_version: blender.version,
      }
    },
  })

  // ------------------------------------------------------------- model: lock
  register({
    name: 'i2p_lock_model',
    description: 'Lock the reviewed model as the deliverable for this run. Requires a downloaded model whose sha256 still matches, six rendered views that still match their digests, and the user\'s own acceptance words. Locking never claims the model is print-ready or high quality: it records that a human accepted these bytes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'acceptance'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Model variant; defaults to A.' },
        acceptance: {
          type: 'object',
          additionalProperties: false,
          required: ['user_answer'],
          properties: {
            user_answer: { type: 'string', description: 'What the user said when accepting the model.' },
          },
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'model locked: ' + value.file,
          'sha256 ' + value.sha256 + ' | ' + value.bytes + ' bytes | ' + value.views + ' views',
          'accepted by user: "' + value.acceptance + '"',
          value.replaced ? 'replaced a previously locked model' : '',
        ])
        : 'not locked: ' + value.error),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const userAnswer = String(args.acceptance?.user_answer ?? '').trim()
      if (!userAnswer) {
        return { ok: false, error: 'acceptance.user_answer is required: locking records a human decision, and the plugin will not invent one.' }
      }

      const manifest = await loadManifest(runsRoot, runId)
      const candidate = manifest.models?.[variant]
      if (!candidate?.file) {
        return { ok: false, error: 'no downloaded model for variant ' + variant + '; there is nothing to lock' }
      }
      const modelAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, candidate.file)
      const modelSha = await sha256File(modelAbs)
      if (!candidate.sha256 || modelSha !== candidate.sha256) {
        return { ok: false, error: 'the model file does not match its recorded sha256; re-download it before locking' }
      }
      if (candidate.stale) return { ok: false, error: 'candidate is stale; generate a current model' }
      const context = await currentContext(runsRoot, repoRoot, runId)
      if (candidate.source_input_sha256 !== context.inputSha ||
          candidate.source_recognition_sha256 !== context.recognitionSha ||
          candidate.mode !== context.mode ||
          selectionDigest(candidate.selected_subject_ids ?? []) !== selectionDigest(context.selection) ||
          (candidate.prompt_sha256 && candidate.prompt_sha256 !== context.manifest.prompt.text_sha256)) {
        return { ok: false, error: 'candidate does not belong to the current confirmed input; regenerate it' }
      }
      const views = candidate.views
      if (views?.model_sha256 !== modelSha || !views?.files ||
          !VIEW_ORDER.every(name => views.files.some(entry => entry.view === name))) {
        return { ok: false, error: 'no complete view set for this model; call i2p_render_views first. Locking without looking is exactly what this gate prevents.' }
      }
      for (const entry of views.files) {
        const abs = await resolveRunArtifact(runsRoot, repoRoot, runId, entry.file)
        const sha = await sha256File(abs).catch(() => null)
        if (!sha || sha !== entry.sha256) {
          return { ok: false, error: 'view ' + entry.view + ' no longer matches its digest; re-render the views' }
        }
      }

      const at = nowIso()
      const previous = manifest.model
      const lock = {
        variant,
        mode: candidate.mode ?? null,
        file: candidate.file,
        model_file: candidate.file,
        sha256: modelSha,
        model_sha256: modelSha,
        bytes: candidate.bytes ?? null,
        model_bytes: candidate.bytes ?? null,
        task_id: candidate.task_id ?? null,
        source_input_sha256: candidate.source_input_sha256 ?? null,
        source_recognition_sha256: candidate.source_recognition_sha256 ?? null,
        selected_subject_ids: candidate.selected_subject_ids ?? null,
        prompt_sha256: manifest.prompt?.text_sha256 ?? null,
        locked_at: at,
        quality_status: 'USER_ACCEPTED',
        acceptance: { user_answer: userAnswer, recorded_at: at },
        views: { sheet: views.sheet ?? null, files: views.files, rendered_at: views.rendered_at ?? null },
        checks: {
          model_sha256_verified: true,
          views_verified: views.files.length,
          locked_by_user_words: true,
          print_readiness: 'not evaluated',
          quality_score: 'not measured',
        },
      }
      const latest = await loadManifest(runsRoot, runId)
      latest.model = lock
      if (previous?.sha256 && previous.sha256 !== modelSha) {
        for (const kind of ['web', 'print', 'engineering']) {
          if (latest.deliverables?.[kind]) Object.assign(latest.deliverables[kind], { stale: true, stale_reason: 'locked model changed', stale_at: at })
        }
        const historyPath = path.join(runDirOf(runsRoot, runId), 'models', 'lock-history.json')
        const history = await readJson(historyPath).catch(() => [])
        history.push(previous)
        await writeJson(historyPath, history)
      }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        variant,
        file: lock.file,
        sha256: modelSha,
        bytes: lock.bytes,
        views: views.files.length,
        acceptance: userAnswer,
        replaced: Boolean(previous?.sha256 && previous.sha256 !== modelSha),
        locked_at: at,
      }
    },
  })

  // -------------------------------------------------------- web deliverable
  register({
    name: 'i2p_web_deliverable',
    description: 'Build one self-contained HTML page that shows the locked model in 3D with the six views and a record panel. The page opens straight from disk with no server. Refuses unless a model is locked and its bytes still match, so nothing can be published that nobody accepted.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Model variant; defaults to A.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'web deliverable -> ' + value.file,
          value.bytes + ' bytes | model ' + (value.model_inline ? 'embedded (opens offline)' : 'external model.glb (needs a server)'),
          'sha256 ' + value.sha256,
          '',
          'open it in a browser, or publish the folder as-is.',
        ])
        : 'web deliverable not built: ' + value.error),
    },
    timeoutMs: 180000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const manifest = await loadManifest(runsRoot, runId)
      const lock = manifest.model
      if (!lock?.file) {
        return { ok: false, error: 'no locked model for this run; call i2p_lock_model first. The deliverable must show bytes a human accepted.' }
      }
      if (lock.variant && String(lock.variant) !== variant) {
        return { ok: false, error: 'the locked model is variant ' + lock.variant + ', not ' + variant }
      }
      const verified = await lockedSource(runsRoot, repoRoot, runId)
      const modelAbs = verified.path
      const modelSha = verified.sha256
      if (modelSha !== lock.sha256) {
        return { ok: false, error: 'the locked model no longer matches its sha256; re-lock it before publishing' }
      }
      const stat = await fs.stat(modelAbs)

      const assets = await loadViewerAssets(VIEWER_ASSET_DIR)
      const inline = stat.size <= INLINE_MODEL_LIMIT
      const model = inline
        ? { inline: true, base64: (await fs.readFile(modelAbs)).toString('base64') }
        : { inline: false, url: './model.glb' }

      let sheet = null
      if (lock.views?.sheet) {
        const sheetAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, lock.views.sheet).catch(() => null)
        if (sheetAbs) {
          const sheetStat = await fs.stat(sheetAbs).catch(() => null)
          if (sheetStat?.isFile() && sheetStat.size <= 6 * 1024 * 1024) {
            sheet = (await fs.readFile(sheetAbs)).toString('base64')
          }
        }
      }

      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'deliverables', 'web')
      await fs.mkdir(outDir, { recursive: true })

      const rec = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest)
      const appearances = Array.isArray(rec?.data?.visible_colors_textures)
        ? rec.data.visible_colors_textures.map((entry) => (typeof entry === 'string'
          ? { name: entry }
          : { name: entry?.name ?? '', color: entry?.color ?? '', where: entry?.where ?? '', texture: entry?.texture ?? '' }))
        : []
      const html = buildWebPage({
        assets,
        model,
        sheet,
        materials: appearances,
        meta: {
          title: manifest.title || runId,
          runId,
          variant,
          sha256: modelSha,
          file: lock.file,
          bytes: stat.size,
          mode: lock.mode ?? null,
          lockedAt: lock.locked_at ?? null,
          acceptance: lock.acceptance?.user_answer ?? '',
          viewer: assets.version,
          note: '审核副本 · ' + (lock.task_id ? '模型由 Tripo 生成' : '轮廓浮雕兜底模型，并非三维重建') + ' · quality_status ' + (lock.quality_status ?? 'unknown')
            + ' · 打印就绪性未评估（' + (lock.checks?.print_readiness ?? 'not evaluated') + '）',
        },
      })
      const indexPath = path.join(outDir, 'index.html')
      await fs.writeFile(indexPath, html, 'utf8')
      if (!inline) await fs.copyFile(modelAbs, path.join(outDir, 'model.glb'))

      const htmlSha = await sha256File(indexPath)
      const htmlBytes = (await fs.stat(indexPath)).size
      const at = nowIso()
      const record = {
        status: 'built',
        file: toStoredPath(repoRoot, indexPath),
        sha256: htmlSha,
        bytes: htmlBytes,
        model_sha256: modelSha,
        model_inline: inline,
        includes_sheet: Boolean(sheet),
        viewer: assets.version,
        built_at: at,
        stale: false,
      }
      await writeJson(path.join(outDir, 'web.json'), { run_id: runId, variant, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), web: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        variant,
        file: record.file,
        sha256: htmlSha,
        bytes: htmlBytes,
        model_inline: inline,
        model_sha256: modelSha,
        includes_sheet: Boolean(sheet),
        viewer: assets.version,
      }
    },
  })

  // ------------------------------------------------------ print deliverable
  register({
    name: 'i2p_print_deliverable',
    description: 'Export a binary STL at a size the user declares, and report what the mesh really is: triangle count, boundary edges, non-manifold edges, loose vertices, and the millimetres that follow from the declared size. Never claims print readiness: an open shell is reported as an open shell.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        target_mm: { type: 'number', description: 'Largest edge in millimetres. Optional: defaults to the size recorded by i2p_set_size.' },
        axis: { type: 'string', enum: ['z', 'y', 'x'], description: 'Which edge target_mm applies to; defaults to the recorded axis or z (height).' },
        variant: { type: 'string' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'STL -> ' + value.file,
          value.bbox_mm.width + ' x ' + value.bbox_mm.depth + ' x ' + value.bbox_mm.height + ' mm | '
            + value.mesh.triangles + ' triangles | ' + value.bytes + ' bytes',
          'watertight: ' + (value.watertight ? 'yes' : 'NO — ' + value.mesh.boundary_edges + ' boundary edges, '
            + value.mesh.non_manifold_edges + ' non-manifold edges'),
          value.note,
        ])
        : 'no STL: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const manifest = await loadManifest(runsRoot, runId)
      const declared = resolveDeclaredSize(manifest, args)
      if (declared?.error) return { ok: false, error: declared.error }
      if (!declared) {
        return {
          ok: false,
          error: 'no size declared for this run. Ask the user one number — the largest edge in millimetres — then call i2p_set_size, or pass target_mm here.',
        }
      }
      const targetMm = declared.targetMm
      const lock = manifest.model
      if (!lock?.file) {
        return { ok: false, error: 'no locked model; lock the model before exporting print files' }
      }
      const verified = await lockedSource(runsRoot, repoRoot, runId)
      const modelAbs = verified.path
      const modelSha = verified.sha256
      if (modelSha !== lock.sha256) {
        return { ok: false, error: 'the locked model no longer matches its sha256; re-lock it first' }
      }
      const blender = await findBlender({ configured: config.blenderPath, signal: exec.signal })
      if (!blender) {
        return { ok: false, error: 'Blender not found; the STL export needs it. Set blenderPath or install Blender 4.x/5.x.' }
      }

      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'deliverables', 'print')
      await fs.mkdir(outDir, { recursive: true })
      const stlPath = path.join(outDir, 'model.stl')
      const result = await runBlenderScript({
        blender: blender.path,
        script: STL_SCRIPT,
        args: ['--glb', modelAbs, '--stl', stlPath, '--target-mm', String(targetMm), '--axis', declared.axis],
        timeoutMs: 300000,
        signal: exec.signal,
      })

      const stlSha = await sha256File(stlPath)
      const at = nowIso()
      const record = {
        status: 'exported',
        file: toStoredPath(repoRoot, stlPath),
        sha256: stlSha,
        bytes: result.bytes,
        model_sha256: modelSha,
        variant,
        target_mm: targetMm,
        declared_via: declared.source,
        declared_axis: result.declared_axis,
        scale_units_to_mm: result.scale,
        bbox_mm: result.bbox_mm,
        mesh: result.mesh,
        watertight: result.watertight,
        readiness: result.watertight ? 'closed shell' : 'open shell — needs repair before slicing',
        built_at: at,
        stale: false,
        note: '尺寸由声明的 ' + targetMm + ' mm 换算，不是实测值；不是打印就绪证明。',
      }
      await writeJson(path.join(outDir, 'print-report.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), print: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        variant,
        file: record.file,
        sha256: stlSha,
        bytes: record.bytes,
        bbox_mm: result.bbox_mm,
        mesh: result.mesh,
        watertight: result.watertight,
        readiness: record.readiness,
        note: result.watertight
          ? 'closed shell; the size still comes from your declared value, not from a measurement.'
          : 'this mesh is an open shell: ' + result.mesh.boundary_edges + ' boundary edges. A slicer will either refuse it or fill it in ways you did not choose. Say this plainly.',
      }
    },
  })

  // ------------------------------------------------ engineering deliverable
  register({
    name: 'i2p_engineering_deliverable',
    description: 'Compose an A3 landscape drawing sheet (PNG + PDF) from the rendered views, with dimension lines and a record block. Dimensions come from the size the user declares, because the model carries no units; the sheet says so in its notes and never presents them as measurements.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        target_mm: { type: 'number', description: 'Largest edge in millimetres. Optional: defaults to the size recorded by i2p_set_size.' },
        axis: { type: 'string', enum: ['z', 'y', 'x'], description: 'Which edge target_mm applies to; defaults to the recorded axis or z.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'engineering sheet -> ' + value.png,
          'pdf -> ' + value.pdf,
          value.width_mm + ' x ' + value.depth_mm + ' x ' + value.height_mm + ' mm (from the declared ' + value.target_mm + ' mm)',
          '',
          'open the PNG or send the PDF; the notes say the dimensions are derived, not measured.',
        ])
        : 'no drawing: ' + value.error),
    },
    timeoutMs: 180000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      const declared = resolveDeclaredSize(manifest, args)
      if (declared?.error) return { ok: false, error: declared.error }
      if (!declared) {
        return {
          ok: false,
          error: 'no size declared for this run. Ask the user one number — the largest edge in millimetres — then call i2p_set_size, or pass target_mm here.',
        }
      }
      const targetMm = declared.targetMm
      const lock = manifest.model
      if (!lock?.file) return { ok: false, error: 'no locked model; lock it before drawing the sheet' }
      const views = lock.views?.files
      if (!views || views.length < 4) {
        return { ok: false, error: 'no rendered views for this model; call i2p_render_views first, the sheet is drawn from them' }
      }
      const verified = await lockedSource(runsRoot, repoRoot, runId)
      const modelAbs = verified.path
      const modelSha = verified.sha256
      if (modelSha !== lock.sha256) {
        return { ok: false, error: 'the locked model no longer matches its sha256; re-lock it' }
      }
      const bounds = manifest.models?.[lock.variant || 'A']?.views?.bounds
      if (!bounds?.extent) {
        return { ok: false, error: 'the model bounds were not recorded; re-run i2p_render_views to capture them' }
      }

      const axis = declared.axis
      const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
      const unitExtent = Number(bounds.extent[index])
      if (!(unitExtent > 0)) return { ok: false, error: 'the recorded bounds are degenerate; re-run i2p_render_views' }
      const scale = targetMm / unitExtent
      const widthMm = Math.round(Number(bounds.extent[0]) * scale * 10) / 10
      const depthMm = Math.round(Number(bounds.extent[1]) * scale * 10) / 10
      const heightMm = Math.round(Number(bounds.extent[2]) * scale * 10) / 10

      const byName = Object.fromEntries(views.map((entry) => [entry.view, entry]))
      const need = ['front', 'top', 'right', 'axon']
      const missing = need.filter((name) => !byName[name])
      if (missing.length > 0) return { ok: false, error: 'the sheet needs these views: ' + missing.join(', ') }
      const paths = {}
      for (const name of need) {
        const entry = byName[name]
        const abs = await resolveRunArtifact(runsRoot, repoRoot, runId, entry.file)
        const sha = await sha256File(abs).catch(() => null)
        if (sha !== entry.sha256) return { ok: false, error: 'view ' + name + ' no longer matches its digest; re-render the views' }
        paths[name] = abs
      }

      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'deliverables', 'engineering')
      await fs.mkdir(outDir, { recursive: true })
      const pngPath = path.join(outDir, 'sheet.png')
      const pdfPath = path.join(outDir, 'sheet.pdf')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) {
        return { ok: false, error: 'the drawing sheet needs Python 3 with Pillow; install it or set pythonPath' }
      }
      const mm = (value) => value.toFixed(1) + ' mm'
      const spec = {
        title: (manifest.title || runId) + ' · 工程视图',
        subtitle: runId + ' · variant ' + (lock.variant || 'A') + ' · ' + (lock.mode || '') + ' · 正交三视图 + 轴测',
        views: [
          { path: paths.front, label: '正面 front', h_label: mm(widthMm), v_label: mm(heightMm) },
          { path: paths.top, label: '顶部 top', h_label: mm(widthMm), v_label: mm(depthMm) },
          { path: paths.right, label: '右侧 right', h_label: mm(depthMm), v_label: mm(heightMm) },
          { path: paths.axon, label: '轴测 axon' },
        ],
        fields: [
          ['运行', runId],
          ['模型 sha256', String(modelSha).slice(0, 16)],
          ['变体 / 模式', (lock.variant || 'A') + ' / ' + (lock.mode || '-')],
          ['尺寸依据', '声明最大边 ' + targetMm + ' mm'],
          ['换算比例', (Math.round(scale * 10000) / 10000) + ' 单位 → mm'],
          ['日期', nowIso().slice(0, 10)],
        ],
        notes: [
          '尺寸由声明的最大边换算得出，不是实测值。',
          '视图为正交渲染，轮廓即几何外轮廓；视图名表示相机位置而非物体正面。',
          '本图纸不是制造依据；打印前请自行检查壁厚与封闭性。',
        ],
      }
      const rendered = await runEngine(python.python, DRAWING_SCRIPT, {
        args: ['--png', pngPath, '--pdf', pdfPath],
        input: spec,
        timeoutMs: 120000,
        signal: exec.signal,
      })

      const at = nowIso()
      const record = {
        status: 'drawn',
        png: toStoredPath(repoRoot, pngPath),
        png_sha256: await sha256File(pngPath),
        png_bytes: rendered.bytes,
        pdf: toStoredPath(repoRoot, pdfPath),
        pdf_sha256: await sha256File(pdfPath),
        pdf_bytes: rendered.pdf_bytes ?? null,
        model_sha256: modelSha,
        target_mm: targetMm,
        declared_via: declared.source,
        declared_axis: axis,
        scale_units_to_mm: scale,
        width_mm: widthMm,
        depth_mm: depthMm,
        height_mm: heightMm,
        built_at: at,
        stale: false,
        note: '尺寸由声明值换算，不是实测；本图纸不是制造依据。',
      }
      await writeJson(path.join(outDir, 'drawing.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), engineering: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        png: record.png,
        pdf: record.pdf,
        png_sha256: record.png_sha256,
        target_mm: targetMm,
        width_mm: widthMm,
        depth_mm: depthMm,
        height_mm: heightMm,
      }
    },
  })

  // ------------------------------------------------------ declared real size
  register({
    name: 'i2p_set_size',
    description: 'Record the single size the user declared for this run: the largest edge in millimetres. Every other dimension is derived from it by proportion, so it is asked once and reused by print and engineering. Changing it marks existing print and drawing records stale, because their numbers came from the old value.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'target_mm'],
      properties: {
        run_id: { type: 'string' },
        target_mm: { type: 'number', description: 'Largest edge the user wants, in millimetres.' },
        axis: { type: 'string', enum: ['z', 'y', 'x'], description: 'Which edge that number refers to; defaults to z (height).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'declared size: largest edge ' + value.target_mm + ' mm along ' + value.axis,
          value.width_mm + ' x ' + value.depth_mm + ' x ' + value.height_mm + ' mm derived from the model bounds',
          value.stale_deliverables > 0 ? 'marked ' + value.stale_deliverables + ' existing deliverable(s) stale' : '',
          'print and engineering no longer need a size argument.',
        ])
        : 'size not recorded: ' + value.error),
    },
    async execute(args, exec) {
      const { runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const targetMm = Number(args.target_mm)
      if (!Number.isFinite(targetMm) || targetMm <= 0) {
        return { ok: false, error: 'target_mm must be a positive number of millimetres.' }
      }
      const axis = ['x', 'y', 'z'].includes(String(args.axis)) ? String(args.axis) : 'z'
      const manifest = await loadManifest(runsRoot, runId)
      const previous = manifest.size ?? null
      const changed = !previous || Number(previous.target_mm) !== targetMm || String(previous.axis) !== axis

      manifest.size = {
        target_mm: targetMm,
        axis,
        recorded_at: nowIso(),
        source: 'user',
      }
      const staleCount = changed
        ? invalidateDeliverablesForSize(manifest, 'declared size ' + (previous ? previous.target_mm + ' mm → ' : '') + targetMm + ' mm')
        : 0
      await saveManifest(runsRoot, runId, manifest)

      const bounds = manifest.models?.[manifest.model?.variant || 'A']?.views?.bounds
      let widthMm = null
      let depthMm = null
      let heightMm = null
      if (bounds?.extent) {
        const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
        const unit = Number(bounds.extent[index])
        if (unit > 0) {
          const scale = targetMm / unit
          widthMm = Math.round(Number(bounds.extent[0]) * scale * 10) / 10
          depthMm = Math.round(Number(bounds.extent[1]) * scale * 10) / 10
          heightMm = Math.round(Number(bounds.extent[2]) * scale * 10) / 10
        }
      }

      return {
        ok: true,
        run_id: runId,
        target_mm: targetMm,
        axis,
        previous,
        width_mm: widthMm,
        depth_mm: depthMm,
        height_mm: heightMm,
        derived_from: bounds?.extent ? 'recorded model bounds' : 'model bounds not rendered yet; dimensions will appear after i2p_render_views',
        stale_deliverables: staleCount,
      }
    },
  })

  // ------------------------------------------------------ fallback modelling
  register({
    name: 'i2p_fallback_model',
    description: 'Build a model without Tripo when Tripo is unavailable: cut the subject out of the photo, extrude its silhouette into a closed relief with Blender, and store it where Tripo would put a model. It reproduces the outline you can see and invents nothing behind it. Say that plainly when you hand it over.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        thickness: { type: 'number', description: 'Relief depth as a fraction of the longest side (default 0.22).' },
        segments: { type: 'number', description: 'Grid resolution of the extrusion (default 320, max 640).' },
        tolerance: { type: 'number', description: 'Background colour tolerance for the cut-out (default 26).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'fallback model -> ' + value.file,
          value.triangles + ' triangles | ' + value.bytes + ' bytes | watertight: ' + (value.watertight ? 'yes' : 'no'),
          'cut-out confidence ' + value.border_confidence + ' | subject ' + Math.round(value.subject_ratio * 100) + '% of the photo',
          '',
          value.note,
        ])
        : 'fallback not built: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      if (manifest.model?.file) {
        return { ok: false, error: 'this run already has a locked model; unlock or start a new run before replacing it' }
      }
      const context = await currentContext(runsRoot, repoRoot, runId)
      const photo = context.original
      const boxes = (context.recognition.subjects ?? []).filter(s => context.selection.includes(s.id) && Array.isArray(s.bbox_normalized)).map(s => s.bbox_normalized)
      if (!boxes.length && context.scope.requires_target_crop) {
        return { ok: false, error: 'The selected subject needs its own bounding box; amend recognition and confirm again.' }
      }
      const bounds = boxes.length
        ? boxes.reduce((a,b) => [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])],[1,1,0,0])
        : context.recognition.subject_scope?.bbox_normalized
      const thickness = Math.min(Math.max(Number(args.thickness || 0.22), 0.05), 0.6)
      const segments = Math.min(Math.max(Number(args.segments || 320), 96), 640)
      const tolerance = Math.min(Math.max(Number(args.tolerance || 26), 4), 90)

      const runDir = runDirOf(runsRoot, runId)
      const workDir = path.join(runDir, 'models', 'A')
      await fs.mkdir(workDir, { recursive: true })
      const maskPath = path.join(workDir, 'fallback-mask.png')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) return { ok: false, error: 'the cut-out needs Python 3 with Pillow; install it or set pythonPath' }
      const mask = await runEngine(python.python, MASK_SCRIPT, {
        args: ['--photo', photo, '--out', maskPath],
        input: { bbox: Array.isArray(bounds) ? bounds : undefined, tolerance, max_side: segments },
        timeoutMs: 120000,
        signal: exec.signal,
      })
      if (mask.border_confidence < 0.6) {
        return {
          ok: false,
          error: 'the subject touches the photo border (cut-out confidence ' + mask.border_confidence
            + '); a relief from this outline would be a guess. Use a photo with a clean margin, or use Tripo.',
        }
      }

      const blender = await findBlender({ configured: config.blenderPath, signal: exec.signal })
      if (!blender) return { ok: false, error: 'Blender not found; the relief is built with it. Set blenderPath or install Blender 4.x/5.x.' }

      const glbPath = path.join(workDir, 'fallback-relief.glb')
      const colour = (mask.average_colour || [200, 200, 200]).join(',')
      const relief = await runBlenderScript({
        blender: blender.path,
        script: RELIEF_SCRIPT,
        args: ['--mask', maskPath, '--glb', glbPath, '--thickness', String(thickness), '--segments', String(segments), '--colour', colour],
        timeoutMs: 300000,
        signal: exec.signal,
      })

      const modelSha = await sha256File(glbPath)
      const maskSha = await sha256File(maskPath)
      const at = nowIso()
      const record = {
        variant: 'A',
        mode: manifest.mode_choice?.mode ?? null,
        file: toStoredPath(repoRoot, glbPath),
        sha256: modelSha,
        bytes: relief.bytes,
        task_id: null,
        provenance: 'fallback:silhouette-relief',
        method: 'silhouette-relief',
        source_input_sha256: manifest.input?.sha256 ?? null,
        source_recognition_sha256: context.recognitionSha,
        prompt_sha256: manifest.prompt.text_sha256,
        selected_subject_ids: context.selection,
        thickness,
        segments,
        mask: { file: toStoredPath(repoRoot, maskPath), sha256: maskSha, border_confidence: mask.border_confidence, subject_ratio: mask.subject_ratio },
        mesh: { triangles: relief.triangles, vertices: relief.vertices, watertight: relief.watertight },
        created_at: at,
        checked_at: null,
        views: null,
        note: '浮雕兜底：只有照片里可见的外轮廓被还原，背面与内部结构没有建模。它不是 Tripo 的等价物。',
      }
      await writeJson(path.join(workDir, 'fallback.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.models = { ...(latest.models ?? {}), A: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        file: record.file,
        sha256: modelSha,
        bytes: relief.bytes,
        triangles: relief.triangles,
        watertight: relief.watertight,
        border_confidence: mask.border_confidence,
        subject_ratio: mask.subject_ratio,
        provenance: record.provenance,
        note: '轮廓浮雕：只还原照片里能看到的外形，厚度是按比例给的，背面没有建模。接下来照常 i2p_render_views → 让用户看 → i2p_lock_model。',
      }
    },
  })

  // ------------------------------------------------------------- parts plan
  register({
    name: 'i2p_save_parts',
    description: 'Record the parts plan: what the object is made of, as data. Each part is a primitive with a position, a size and a material, so the model can be rebuilt, edited and taken apart. Validates every field and returns exact field paths on error. This is what makes a model disassemblable — parts exist before the mesh, not after.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'plan'],
      properties: {
        run_id: { type: 'string' },
        plan: { type: 'object', description: 'schema_version, texture, materials, parts[]' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'plan recorded: ' + value.parts + ' parts, ' + value.materials + ' materials',
          'names: ' + value.names.join(', '),
          'sha256 ' + value.sha256,
          '',
          'next: i2p_build_parts to make the mesh',
        ])
        : 'plan refused: ' + (value.errors ?? []).slice(0, 8).join(' | ')),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      const errors = validateParts(args.plan)
      if (errors.length > 0) {
        return { ok: false, errors, error: errors.slice(0, 5).join('; ') }
      }
      const plan = normalizeParts(args.plan)
      const runDir = runDirOf(runsRoot, runId)
      const planPath = path.join(runDir, 'parts', 'parts.json')
      await fs.mkdir(path.dirname(planPath), { recursive: true })
      await fs.writeFile(planPath, JSON.stringify(plan, null, 2) + '\n', 'utf8')
      const sha = await sha256File(planPath)
      const record = {
        file: toStoredPath(repoRoot, planPath),
        sha256: sha,
        schema_version: PARTS_SCHEMA_VERSION,
        parts: plan.parts.length,
        names: plan.parts.map((part) => part.name),
        texture: plan.texture,
        saved_at: nowIso(),
      }
      manifest.parts = record
      manifest.models = { ...(manifest.models ?? {}) }
      const candidate = manifest.models.A
      if (candidate && candidate.source_parts_sha256 && candidate.source_parts_sha256 !== sha) {
        manifest.models.A = { ...candidate, stale: true, stale_reason: 'the parts plan changed' }
      }
      await saveManifest(runsRoot, runId, manifest)
      return {
        ok: true,
        run_id: runId,
        parts: record.parts,
        materials: Object.keys(plan.materials).length,
        names: record.names,
        sha256: sha,
        file: record.file,
      }
    },
  })

  // ------------------------------------------------------------ parts build
  register({
    name: 'i2p_build_parts',
    description: 'Build the mesh from the recorded parts plan, one named node per part, with optional photo projection on the fur. Refuses if the plan is missing or the model would be unbuildable. The result feeds the same review, lock and delivery tools as a Tripo download.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Variant key; defaults to "parts" so a Tripo download keeps its own slot.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'parts model -> ' + value.file,
          value.parts + ' named nodes | ' + value.triangles + ' triangles | ' + value.bytes + ' bytes',
          value.projection ? 'photo colour projected on the fur' : 'flat colours',
          'sha256 ' + value.sha256,
          '',
          'next: i2p_render_views, then let the user look',
        ])
        : 'not built: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      if (!manifest.parts?.file) {
        return { ok: false, error: 'no parts plan yet; call i2p_save_parts first' }
      }
      const variant = String(args.variant || 'parts')
      if (manifest.model?.file) {
        return { ok: false, error: 'a model is already locked for this run; start a new run to rebuild' }
      }
      const planAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, manifest.parts.file)
      const planSha = await sha256File(planAbs)
      if (planSha !== manifest.parts.sha256) {
        return { ok: false, error: 'the parts plan no longer matches its recorded sha256; save it again' }
      }
      const plan = await readJson(planAbs)
      const blender = await findBlender({ configured: config.blenderPath, signal: exec.signal })
      if (!blender) return { ok: false, error: 'Blender not found; set blenderPath or install Blender 4.x/5.x' }

      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'models', 'A')
      await fs.mkdir(outDir, { recursive: true })
      const glbPath = path.join(outDir, 'parts-model.glb')

      let photo = null
      if (plan.texture === 'photo') {
        if (!manifest.input?.archived_path) {
          return { ok: false, error: 'the plan asks for photo projection but this run has no archived photo' }
        }
        const source = await resolveRunArtifact(runsRoot, repoRoot, runId, manifest.input.archived_path)
        const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
        if (!python.python) return { ok: false, error: 'photo projection needs Python 3 with Pillow; install it or set pythonPath' }
        const furColour = plan.materials?.[plan.fur_material]?.color ?? '#b8aed3'
        const base = [1, 3, 5].map((index) => parseInt(furColour.slice(index, index + 2), 16) / 255)
        photo = path.join(outDir, 'fur-front.png')
        await runEngine(python.python, MASK_SCRIPT, {
          args: ['--photo', source, '--out', path.join(outDir, 'parts-mask.png'), '--fur-front', photo],
          input: { base_colour: base, bbox: manifest.recognition?.subject_scope?.bbox_normalized },
          timeoutMs: 120000,
          signal: exec.signal,
        })
      }

      const result = await runBlenderScript({
        blender: blender.path,
        script: BUILD_PARTS_SCRIPT,
        args: ['--plan', planAbs, '--glb', glbPath, ...(photo ? ['--photo', photo] : [])],
        timeoutMs: 300000,
        signal: exec.signal,
      })
      const sha = await sha256File(glbPath)
      const at = nowIso()
      const record = {
        variant,
        mode: manifest.mode_choice?.mode ?? null,
        file: toStoredPath(repoRoot, glbPath),
        sha256: sha,
        bytes: result.bytes,
        task_id: null,
        provenance: 'parts:' + String(planSha).slice(0, 12),
        method: 'parts',
        source_parts_sha256: planSha,
        source_input_sha256: manifest.input?.sha256 ?? null,
        source_recognition_sha256: manifest.recognition?.content_sha256 ?? null,
        selected_subject_ids: manifest.object_selection?.subject_ids ?? null,
        nodes: result.names,
        mesh: { triangles: result.triangles, watertight: null },
        projection: Boolean(result.projection),
        created_at: at,
        checked_at: null,
        views: null,
        note: '部件模型：每个部件是独立节点，可以单独拆出；外观为程序化重建，不是照片级复刻。',
      }
      await writeJson(path.join(outDir, 'parts-model.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.models = { ...(latest.models ?? {}), [variant]: record }
      await saveManifest(runsRoot, runId, latest)
      return {
        ok: true,
        run_id: runId,
        variant,
        file: record.file,
        sha256: sha,
        bytes: result.bytes,
        parts: result.parts,
        triangles: result.triangles,
        projection: Boolean(result.projection),
        names: result.names,
      }
    },
  })

  // ---------------------------------------------------------- patterns
  register({
    name: 'i2p_pattern_templates',
    description: 'List the sewing-pattern templates shipped with the plugin. Each one is designed seam data: pieces, which edge joins which, where the neck ring is. Read-only, no engine run.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize(value.templates.map((t) => t.id + ' — ' + t.title + ' (' + t.pieces + ' pieces)'))
        : 'no templates: ' + value.error),
    },
    timeoutMs: 30000,
    async execute() {
      const dir = path.join(HERE, '..', 'templates')
      const names = await fs.readdir(dir).catch(() => [])
      const templates = []
      for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
        const doc = await readJson(path.join(dir, name)).catch(() => null)
        if (!doc || !Array.isArray(doc.pieces)) continue
        templates.push({
          id: doc.id, title: doc.title ?? doc.id, file: name,
          pieces: doc.pieces.length, units: doc.units ?? 'mm',
          reference_height_mm: doc.reference_height_mm ?? null,
        })
      }
      return { ok: true, templates, count: templates.length }
    },
  })

  register({
    name: 'i2p_build_pattern',
    description: 'Turn one pattern template into a sewable set: a 1:1 sheet packed onto A4 pages, a JSON record of every seam length check, and a step-by-step assembly sheet derived from the seam graph. Refuses to call a template good when a piece crosses itself, two seams disagree, an opening is too close to another, or a seam was declared twice.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['template'],
      properties: {
        template: { type: 'string', description: 'Template id from i2p_pattern_templates, or an absolute path to a template JSON.' },
        run_id: { type: 'string', description: 'Optional run to record the result against.' },
        seam_mm: { type: 'number', description: 'Seam allowance in millimetres, 0..40 (default 8).' },
        out_dir: { type: 'string', description: 'Optional absolute output directory; defaults to <runs>/<run>/patterns/<template>.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'template ' + value.template,
          (value.cuttable ? 'CUTTABLE' : 'NOT CUTTABLE') + ' · ' + value.pieces + ' pieces · ' + value.pages + ' A4 pages',
          'seams ' + value.seams_ok + '/' + value.seams_total + ' · rings ' + value.rings_ok + '/' + value.rings_total + ' · ' + value.mismatches + ' mismatches',
          'sheet ' + value.pdf,
          'assembly ' + value.assembly,
          '',
          value.cuttable ? 'say what it does not prove: no one has sewn it' : 'do not hand this over: ' + JSON.stringify(value.problems),
        ])
        : 'not built: ' + value.error),
    },
    timeoutMs: 300000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const seam = Number(args.seam_mm ?? 8)
      if (!Number.isFinite(seam) || seam < 0 || seam > 40) return { ok: false, error: 'seam_mm must be between 0 and 40' }
      const wanted = String(args.template)

      let templatePath = wanted
      if (!path.isAbsolute(wanted)) {
        if (!/^[A-Za-z0-9_-]+(?:\.json)?$/.test(wanted)) return { ok: false, error: 'Use a template id or an absolute JSON path' }
        templatePath = path.join(HERE, '..', 'templates', wanted.endsWith('.json') ? wanted : wanted + '.json')
      }
      const template = await readJson(templatePath).catch(() => null)
      if (!template || !Array.isArray(template.pieces) || !template.pieces.length || !/^[A-Za-z0-9_-]{1,128}$/.test(String(template.id ?? ''))) {
        return { ok: false, error: 'invalid template at ' + templatePath + '; call i2p_pattern_templates first' }
      }
      const runId = args.run_id ? String(args.run_id) : null
      if (runId) await loadManifest(runsRoot, runId)
      if (args.out_dir && !path.isAbsolute(String(args.out_dir))) return { ok: false, error: 'out_dir must be an absolute path' }
      const outDir = args.out_dir
        ? path.resolve(String(args.out_dir))
        : path.join(runId ? runDirOf(runsRoot, runId) : runsRoot, 'patterns', String(template.id))
      if (runId) {
        const rel = path.relative(runDirOf(runsRoot, runId), outDir)
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: 'A pattern recorded against a run must stay in its run directory' }
      }

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) return { ok: false, error: 'the pattern engine needs Python 3; install it or set pythonPath' }
      await fs.mkdir(outDir, { recursive: true })

      const report = await runEngine(python.python, PATTERN_SCRIPT, {
        args: ['--template', templatePath, '--out-dir', outDir, '--seam', String(seam)],
        timeoutMs: 180000,
        signal: exec.signal,
      })
      const pdf = await runEngine(python.python, SHEET_PDF_SCRIPT, {
        args: ['--template', templatePath, '--out-dir', outDir, '--seam', String(seam)],
        timeoutMs: 240000,
        signal: exec.signal,
      })
      if (pdf.too_big_for_a4?.length || pdf.placed !== report.pieces) {
        return { ok: false, error: 'A4 PDF omitted one or more pieces; do not deliver it', too_big_for_a4: pdf.too_big_for_a4, placed: pdf.placed, expected: report.pieces }
      }
      const assemblyPath = path.join(outDir, 'assembly.md')
      const asm = await runEngine(python.python, ASSEMBLY_SCRIPT, {
        args: ['--template', templatePath, '--out', assemblyPath],
        timeoutMs: 120000,
        signal: exec.signal,
      })

      const result = {
        ok: true,
        template: template.id,
        title: template.title ?? template.id,
        seam_mm: seam,
        cuttable: Boolean(report.cuttable),
        pieces: report.pieces,
        pages: pdf.pages,
        pdf: toStoredPath(repoRoot, path.join(outDir, String(pdf.pdf))),
        assembly: toStoredPath(repoRoot, assemblyPath),
        assembly_steps: asm.steps,
        seams_ok: (report.seams ?? []).filter((s) => s.status === 'ok').length,
        seams_total: (report.seams ?? []).length,
        rings_ok: (report.rings ?? []).filter((r) => r.status === 'ok').length,
        rings_total: (report.rings ?? []).length,
        mismatches: report.mismatches,
        problems: report.self_intersections ?? [],
        notes: [
          'a pattern that has never been sewn is a draft, not a product',
          'the sheet is 1:1: print at 100% and measure the 100 mm square before cutting',
        ],
      }

      if (runId) {
        const manifest = await loadManifest(runsRoot, runId)
        manifest.deliverables = { ...(manifest.deliverables ?? {}) }
        manifest.deliverables.pattern = {
          template: template.id, seam_mm: seam, cuttable: result.cuttable,
          pieces: result.pieces, pages: result.pages, pdf: result.pdf,
          assembly: result.assembly, mismatches: result.mismatches,
          pdf_sha256: await sha256File(path.join(outDir, String(pdf.pdf))),
          assembly_sha256: await sha256File(assemblyPath),
          report: toStoredPath(repoRoot, path.join(outDir, 'pattern.json')),
          report_sha256: await sha256File(path.join(outDir, 'pattern.json')),
          template_sha256: await sha256File(templatePath),
          created_at: nowIso(),
        }
        await saveManifest(runsRoot, runId, manifest)
      }
      return result
    },
  })

  // ---------------------------------------------------------- cut patterns
  register({
    name: 'i2p_patterns',
    description: 'Flatten every part into 2D cutting patterns: DXF for cutting software and SVG for people, in millimetres derived from the size the user declared. The unwrap is automatic, so the pieces are geometrically correct but not seam-planned — say that when handing them over.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        seam_mm: { type: 'number', description: 'Seam allowance in millimetres, 0..40 (default 8). Applied to every edge.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'patterns -> ' + value.dir,
          value.parts + ' parts / ' + value.pieces + ' pieces / ' + value.area_mm2 + ' mm2 of fabric',
          'scale: ' + value.mm_per_unit + ' mm per unit (declared ' + value.target_mm + ' mm) | seam ' + value.seam_mm + ' mm',
          '',
          'DXF has two layers: CUT (cut along this) and STITCH (sew along this).',
          'Every edge got the allowance; fold edges would normally get none.',
        ])
        : 'no patterns: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      if (!manifest.parts?.file) return { ok: false, error: 'no parts plan; patterns come from parts' }
      const variant = String(args.variant || (manifest.models?.parts ? 'parts' : 'A'))
      const candidate = manifest.models?.[variant]
      if (!candidate?.file) return { ok: false, error: 'no parts model built; call i2p_build_parts first' }
      const declared = resolveDeclaredSize(manifest, args)
      if (declared?.error) return { ok: false, error: declared.error }
      if (!declared) {
        return { ok: false, error: 'no size declared. Ask the user one number — the largest edge in millimetres — then call i2p_set_size.' }
      }
      const modelAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, candidate.file)
      const modelSha = await sha256File(modelAbs)
      if (modelSha !== candidate.sha256) return { ok: false, error: 'the model no longer matches its sha256; rebuild it' }
      const seamMm = Number(args.seam_mm === undefined ? 8 : args.seam_mm)
      if (!Number.isFinite(seamMm) || seamMm < 0 || seamMm > 40) {
        return { ok: false, error: 'seam_mm must be between 0 and 40 millimetres' }
      }
      const blender = await findBlender({ configured: config.blenderPath, signal: exec.signal })
      if (!blender) return { ok: false, error: 'Blender not found; set blenderPath or install Blender 4.x/5.x' }

      const outDir = path.join(runDirOf(runsRoot, runId), 'deliverables', 'patterns')
      const result = await runBlenderScript({
        blender: blender.path,
        script: PATTERNS_SCRIPT,
        args: ['--glb', modelAbs, '--out-dir', outDir, '--target-mm', String(declared.targetMm), '--axis', declared.axis,
          '--seam-mm', String(seamMm)],
        timeoutMs: 300000,
        signal: exec.signal,
      })
      const at = nowIso()
      const record = {
        status: 'cut',
        dir: toStoredPath(repoRoot, outDir),
        parts: result.parts,
        pieces: result.pieces,
        area_mm2: result.area_mm2,
        mm_per_unit: result.mm_per_unit,
        target_mm: declared.targetMm,
        seam_mm: seamMm,
        layers: result.layers ?? ['STITCH', 'CUT'],
        declared_axis: declared.axis,
        declared_via: declared.source,
        model_sha256: modelSha,
        built_at: at,
        stale: false,
        note: '自动展开：每片几何正确，已按 ' + seamMm + ' mm 加放缝份（每条边都加了，折边本不该加）。',
      }
      await writeJson(path.join(outDir, 'patterns.json'), { run_id: runId, items: result.items, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), patterns: record }
      await saveManifest(runsRoot, runId, latest)
      return {
        ok: true,
        run_id: runId,
        dir: record.dir,
        parts: record.parts,
        pieces: record.pieces,
        area_mm2: record.area_mm2,
        mm_per_unit: record.mm_per_unit,
        target_mm: declared.targetMm,
        seam_mm: seamMm,
        layers: record.layers,
      }
    },
  })
}
