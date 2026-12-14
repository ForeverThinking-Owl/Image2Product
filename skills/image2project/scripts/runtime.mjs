// One registry for every local Agent host. No DSH SDK dependency.
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
async function loadCore() {
  for (const base of [path.resolve(here, '../runtime'), path.resolve(here, '../../..')]) {
    // Use pathToFileURL rather than hand-building URLs: paths can contain #, spaces and Unicode.
    const { pathToFileURL } = await import('node:url')
    const entry = path.join(base, 'src', 'tools.js')
    if (await fs.stat(entry).then(s => s.isFile(), () => false)) {
      return { ...(await import(pathToFileURL(entry).href)), version: JSON.parse(await fs.readFile(path.join(base, 'package.json'), 'utf8')).version }
    }
  }
  throw new Error('Image2Project engine not found. Install the full repository or the generated skill bundle, not just SKILL.md.')
}

// Plugin entry points default to the two project actions. Full access is a host choice.
export function pluginEnv(env=process.env) {
  return {...env,I2P_PROJECT_ONLY:env.I2P_PROJECT_ONLY==='0'?'0':'1',I2P_PROJECT_GUIDED:'1'}
}

export async function createRuntime({ env = process.env, probe = false } = {}) {
  const home = path.resolve(env.I2P_HOME || path.join(os.homedir(), '.image2project'))
  const runsRoot = path.resolve(env.I2P_RUNS_ROOT || path.join(home, 'runs'))
  // Stable anchor across hosts. Default runs are siblings of this workspace anchor,
  // so their artifact references are absolute, independent of plugin cache paths.
  const workspaceRoot = path.resolve(env.I2P_WORKSPACE || path.join(home, 'workspace'))
  const keyEnv = env.I2P_TRIPO_KEY_ENV || 'TRIPO_API_KEY'
  const projectOnly = env.I2P_PROJECT_ONLY==='1'
  const localKey = projectOnly || probe ? '' : env[keyEnv] || await fs.readFile(path.join(home, 'tripo_api_key.txt'), 'utf8').catch(() => '')
  const config = {
    projectOnly,projectGuided: env.I2P_PROJECT_GUIDED === '1',cadPythonPath:env.I2P_CAD_PYTHON||'',
    runsRoot, workspaceRoot, pythonPath: env.I2P_PYTHON || '',
    blenderPath: env.I2P_BLENDER || '', tripoApiKeyEnv: keyEnv,
    tripoApiKey: localKey.trim(), tripoDomain: env.I2P_TRIPO_DOMAIN === 'com' ? 'com' : 'ai',
    tripoModel: env.I2P_TRIPO_MODEL || 'v3.1-20260211',
    tripoBaseUrl: env.I2P_TRIPO_BASE_URL || '',
  }
  const core = await loadCore()
  const registry = new Map()
  core.registerTools({
    tools: { register(def) { if (registry.has(def.name)) throw new Error('duplicate tool: ' + def.name); registry.set(def.name, def) } },
    get(name) { return name === 'workingDirectory' ? { ensure: async () => workspaceRoot } : undefined },
  }, config)
  const readOnly = new Set(['i2p_host_capabilities', 'i2p_recognition_guide', 'i2p_product_analysis', 'i2p_structure_draft', 'i2p_structure_cad_check','i2p_structure_process_check','i2p_structure_verify','i2p_structure_package_check','i2p_structure_preflight','i2p_structure_workflow','i2p_design_structures','i2p_design_search','i2p_design_select','i2p_supply_catalog','i2p_supply_select','i2p_supply_bom','i2p_process_catalog','i2p_process_plan','i2p_process_check','i2p_assembly_model','i2p_assembly_design','i2p_assembly_check','i2p_mechanics_model','i2p_mechanics_check','i2p_mechanics_feedback','i2p_simulation_model','i2p_simulation_solve','i2p_simulation_optimize','i2p_contact_mesh','i2p_contact_solve','i2p_contact_refine','i2p_dynamics_modes','i2p_dynamics_response','i2p_dynamics_compare','i2p_verification_plan','i2p_verification_refine','i2p_verification_assess','i2p_engineering_plan','i2p_engineering_search','i2p_industry_plan','i2p_industry_check','i2p_design_requirements','i2p_design_strategy','i2p_design_compare','i2p_design_knowledge','i2p_design_reuse','i2p_design_feedback','i2p_design_optimize','i2p_design_plan','i2p_topology_plan','i2p_topology_cad_check','i2p_surface_study','i2p_surface_cad_check','i2p_component_assembly','i2p_component_cad_check', 'i2p_status', 'i2p_tripo_balance',  'i2p_capabilities', 'i2p_algorithms', 'i2p_calculate', 'i2p_hardware_catalog', 'i2p_hardware_check', 'i2p_product_get', 'i2p_provider_probe', 'i2p_provider_result', 'i2p_project_history'])
  const list = () => [...registry.values()].map(def => ({
    name: def.name, description: def.description, inputSchema: def.parameters,
    annotations: { readOnlyHint: readOnly.has(def.name), openWorldHint: ['i2p_tripo_submit','i2p_tripo_balance','i2p_tripo_status'].includes(def.name) },
  }))
  async function call(name, args = {}, signal) {
    const def = registry.get(name)
    if (!def) throw new Error('Unknown tool: ' + name)
    validate(def.parameters, args)
    // Avoid simultaneous manifest writes from independent portable clients.
    // This is a local runtime, not a multi-tenant service.
    const id = args.run_id
    let lock
    let lockPath
    if (id !== undefined) {
      if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/.test(id) || /[. ]$/.test(id)) throw new Error('invalid run_id')
      if (!readOnly.has(name)) {
        const locks = path.join(runsRoot, '.locks')
        await fs.mkdir(locks, { recursive: true })
        lockPath = path.join(locks, id + '.lock')
        try { lock = await fs.open(lockPath, 'wx') } catch (error) {
          if (error.code === 'EEXIST') throw new Error('Run is busy or was interrupted. Check the active process and any paid task before manually clearing the lock.')
          throw error
        }
      }
    }
    try {
      if (signal?.aborted) throw new Error('cancelled')
      return await def.execute(args, { agent: {}, signal })
    } finally {
      if (lock) { await lock.close(); await fs.rm(lockPath, { force: true }) }
    }
  }
  async function check(){
    const report=await call('i2p_project_continue',{project_id:'environment'})
    return {...report,version:core.version,runs_root:runsRoot,tools:list().map(t=>t.name)}
  }
  return { version: core.version, home, runsRoot, workspaceRoot, list, call, check }
}

// Validate the subset of JSON Schema used by the shared tool definitions.
// Core domain validation remains authoritative.
export function validate(schema, value, at = 'arguments') {
  if (!schema || typeof schema !== 'object') return
  if (schema.enum && !schema.enum.includes(value)) throw new Error(at + ': expected one of ' + schema.enum.join(', '))
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []
  const matches = type => {
    if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value)
    if (type === 'array') return Array.isArray(value)
    if (type === 'integer') return Number.isInteger(value)
    if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
    if (type === 'null') return value === null
    return typeof value === type
  }
  if (types.length && !types.some(matches)) throw new Error(at + ': expected ' + types.join('|'))
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const required of schema.required || []) if (!Object.hasOwn(value, required)) throw new Error(at + '.' + required + ': required')
    for (const [key, item] of Object.entries(value)) {
      if (Object.hasOwn(schema.properties || {}, key)) validate(schema.properties[key], item, at + '.' + key)
      else if (schema.additionalProperties === false) throw new Error(at + '.' + key + ': unexpected field')
    }
  }
  if (Array.isArray(value) && schema.items) value.forEach((item, index) => validate(schema.items, item, at + '[' + index + ']'))
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) throw new Error(at + ': below minimum')
    if (schema.maximum !== undefined && value > schema.maximum) throw new Error(at + ': above maximum')
  }
}
