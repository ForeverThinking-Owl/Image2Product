import { runDomain } from '../industrial/python-domain.js'
import fs from 'node:fs/promises'
import path from 'node:path'
import { resolvePython } from '../engine.js'
import { VIEWER_ASSETS } from '../web.js'
import { TEXT, CARD_SCRIPT, VIEWER_ASSET_DIR } from './shared.js'

export function registerDiagnostics({register, resolveEnv, config, tripoKey, blenderCall}) {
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
        recognize: true, prompt: true, card: false, generate: false, views: false, print: false, web: false, industrial_domain: false,
      }

      let writable = true
      try {
        await fs.mkdir(runsRoot, { recursive: true })
        const folder = await fs.mkdtemp(path.join(runsRoot, '.i2p-write-probe-'))
        const probeFile = path.join(folder, 'check')
        try {
          await fs.writeFile(probeFile, 'ok', {flag:'wx'})
        } finally {
          await fs.rm(probeFile, {force:true})
          await fs.rmdir(folder)
        }
      } catch (error) {
        writable = false
        checks.push({ id: 'runsRoot', status: 'fail', detail: runsRoot + ' (' + error.message + ')' })
      }
      if (writable) checks.push({ id: 'runsRoot', status: 'ok', detail: runsRoot })

      try {
        const domain = await runDomain('probe', {}, { configured: config.pythonPath, signal: exec.signal })
        capabilities.industrial_domain = true
        checks.push({ id: 'python-domain', status: 'ok', detail: domain.domain_protocol + ' | Python ' + domain.python_version })
      } catch (error) {
        if (exec.signal?.aborted) throw error
        checks.push({ id: 'python-domain', status: 'warn', detail: error.message })
      }
      const renderer = await resolvePython({configured:config.pythonPath,engineScript:CARD_SCRIPT,signal:exec.signal})
      capabilities.card = !!renderer.python
      checks.push({id:'python',status:renderer.python?'ok':'warn',
        detail:renderer.python ? renderer.python+' | Pillow card renderer ready' :
          'Set I2P_PYTHON to an interpreter with Pillow for cards. '+renderer.failures.join(' | ')})

      let blender
      try { blender = await blenderCall('probe',{},exec.signal) }
      catch (error) { if (exec.signal?.aborted) throw error; blender={available:false,reason:error.message} }
      if (blender?.available) {
        checks.push({ id: 'blender', status: 'ok', detail: blender.path + ' | ' + blender.version })
        capabilities.views = true
        capabilities.print = true
      } else {
        checks.push({
          id: 'blender',
          status: 'warn',
          detail: blender?.reason || 'Blender unavailable. Configure Blender and the Python connector before rendering or exporting.',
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
        checks.push({ id: 'tripo', status: 'ok', detail: 'key present via ' + key.source + ' (not shown)' })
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
  }, {software:true})
}
