// Shared composition root: preserve one registry, lock and trace boundary for every host.
import fs from 'node:fs/promises'
import path from 'node:path'
import { repoRootFrom, resolveRunsRoot, runDirOf } from './paths.js'
import { loadManifest } from './manifest.js'
import { traceToolCall, tracedStage } from './industrial/workflow/journal.js'
import { registerIndustrialTools } from './industrial/tools.js'
import { registerLegacyTools } from './legacy/tools.js'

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

  registerIndustrialTools({register,resolveEnv,config})
  registerLegacyTools({register,resolveEnv,config})
}
