/**
 * Smoke test: the plugin entry loads and registers its surface without DSH.
 * Run: node test/smoke.mjs
 */
import * as plugin from '../index.js'

const registered = []
const ctx = {
  tools: { register(def) { registered.push(def.name) } },
  get(key) {
    if (key === 'skills') return { register(skill) { registered.push('skill:' + skill.name) } }
    return undefined
  },
}

plugin.apply(ctx, {})

const tools = registered.filter((name) => name.startsWith('i2p_'))
const skills = registered.filter((name) => name.startsWith('skill:'))
const expected = [
  'i2p_doctor', 'i2p_create_project', 'i2p_save_recognition', 'i2p_confirm', 'i2p_build_prompt',
  'i2p_prompt_card', 'i2p_status', 'i2p_tripo_balance', 'i2p_tripo_submit', 'i2p_tripo_status',
  'i2p_render_views', 'i2p_lock_model', 'i2p_web_deliverable', 'i2p_print_deliverable',
  'i2p_engineering_deliverable', 'i2p_set_size', 'i2p_fallback_model',
  'i2p_pattern_templates', 'i2p_build_pattern', 'i2p_capabilities', 'i2p_algorithms', 'i2p_calculate', 'i2p_hardware_catalog', 'i2p_hardware_check', 'i2p_furniture_reference', 'i2p_furniture_parameters', 'i2p_furniture_save', 'i2p_product_get', 'i2p_provider_probe', 'i2p_provider_execute', 'i2p_provider_result', 'i2p_iteration_feedback', 'i2p_project_history', 'i2p_connections_refresh',
]

const problems = []
if (plugin.name !== 'image2project') problems.push('unexpected plugin name: ' + plugin.name)
for (const name of expected) {
  if (!tools.includes(name)) problems.push('missing tool: ' + name)
}
for (const name of ['i2p_save_parts', 'i2p_build_parts', 'i2p_patterns']) {
  if (tools.includes(name)) problems.push('retired tool registered: ' + name)
}
if (tools.length !== expected.length) problems.push('unexpected number of tools: ' + tools.length)
if (!skills.includes('skill:image2project')) problems.push('missing skill: image2project')
if (!plugin.Config || !plugin.Config['~standard']) problems.push('Config is not a Standard Schema')

console.log('plugin   : ' + plugin.name)
console.log('inject   : ' + JSON.stringify(plugin.inject))
console.log('tools    : ' + tools.join(', '))
console.log('skills   : ' + skills.join(', '))
console.log(problems.length === 0 ? '\nSMOKE PASSED' : '\nSMOKE FAILED\n - ' + problems.join('\n - '))
process.exit(problems.length === 0 ? 0 : 1)
