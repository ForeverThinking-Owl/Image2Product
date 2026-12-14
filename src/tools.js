// Shared composition root: preserve one registry, lock and trace boundary for every host.
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { repoRootFrom, resolveRunsRoot, runDirOf } from './paths.js'
import { loadManifest } from './manifest.js'
import { traceToolCall, tracedStage } from './industrial/workflow/journal.js'
import { registerIndustrialTools } from './industrial/tools.js'
import { registerMediaTools } from './media/tools.js'

export function registerTools(ctx, config, { softwareOnly = false, describe } = {}) {
  // Unclassified tools are local writes and stay out of the software-only server.
  const register = (definition, policy = {}) => {
    if (softwareOnly && !policy.software) return
    describe?.(definition.name, {
      readOnlyHint: policy.readOnly === true,
      openWorldHint: policy.openWorld === true,
    })
    if (['i2p_tripo_submit','i2p_tripo_status'].includes(definition.name)) {
      // Serialize paid dispatch and status/manifest writes. A crash leaves a lock for manual reconciliation.
      const execute = definition.execute
      definition.execute = async (args, exec) => {
        const { runsRoot } = await resolveEnv(exec)
        const dir = runDirOf(runsRoot, String(args.run_id))
        await loadManifest(runsRoot, String(args.run_id))
        const file = path.join(dir, 'submissions', '.submit.lock')
        await fs.mkdir(path.dirname(file), { recursive: true })
        let lock
        try { lock = await fs.open(file, 'wx') } catch (error) {
          if (error.code === 'EEXIST') return { ok: false, error: 'Tripo operation lock exists; check the running process and Tripo dashboard before clearing it.' }
          throw error
        }
        const lockToken=randomBytes(16).toString('hex')
        let bound=false
        try {
          await lock.writeFile(lockToken,'ascii');await lock.sync();bound=true
          return await execute(args, exec, lockToken)
        } finally {
          await lock.close()
          // Never remove a different owner's lock or silently clear an interrupted write.
          if(bound&&(await fs.readFile(file,'utf8').catch(()=>null))===lockToken)await fs.rm(file,{force:true})
        }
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
  if (!config.projectOnly) registerMediaTools({register,resolveEnv,config})
}
