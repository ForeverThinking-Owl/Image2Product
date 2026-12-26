// Isolated Living Workspace 2.0 server launcher for the V4 Hero Deliverable Demo & T8 Browser Verification.
// Clones cloned-t6a-home into a fresh t8-hero-demo-home (never mutating historical T6-A artifacts).
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRuntime } from '../../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from '../../../packages/ai-native/runtime.mjs'

const SRC_CLONE = resolve('test-results/opencode-deepseek/v4-t7-t9-2026-12-26/cloned-t6a-home')
const HERO_HOME = resolve('test-results/opencode-deepseek/v4-t7-t9-2026-12-26/t8-hero-demo-home')
const INFO_FILE = resolve('test-results/opencode-deepseek/v4-t7-t9-2026-12-26/t8-hero-server-info.json')
const PROJECT_ID = 'aabbbfd221debc21ae0d0e936b1065bf'

if (process.argv.includes('--reset')) {
  rmSync(HERO_HOME, { recursive: true, force: true })
  cpSync(SRC_CLONE, HERO_HOME, { recursive: true })
} else {
  mkdirSync(HERO_HOME, { recursive: true })
  try {
    cpSync(SRC_CLONE, HERO_HOME, { recursive: true, force: false })
  } catch {}
}

const env = {
  ...process.env,
  I2P_HOME: HERO_HOME,
  I2P_RUNS_ROOT: join(HERO_HOME, 'Workspace', 'Projects'),
  I2P_OFFLINE: '1'
}
const core = await createRuntime({ probe: true, env })
const rt = createProductAgentRuntime({ coreRuntime: core, runsRoot: core.paths.runs })

// Ensure overall_height_mm <= 95 mm is pinned on the Hero Demo isolated copy
if (process.argv.includes('--reset')) {
  const st = await rt.enrichState(PROJECT_ID)
  const cid = st.active_candidate?.candidate_id
  if (cid) {
    await rt.applyLocalEdit({
      project_id: PROJECT_ID,
      candidate_id: cid,
      request_id: 'hero-pin-h95',
      local_op: { op: 'pin_parameter', key: 'overall_height_mm', max: 95 },
      incremental_rebuild: false
    })
  }
}

const ws = await rt.callTool('open_living_workspace', { project_id: PROJECT_ID })
const fullUrl = `${ws.workspace_url}?project=${encodeURIComponent(PROJECT_ID)}`
const info = {
  pid: process.pid,
  hero_home: HERO_HOME,
  project_id: PROJECT_ID,
  workspace_url: ws.workspace_url,
  full_url: fullUrl,
  started_at: new Date().toISOString()
}
writeFileSync(INFO_FILE, JSON.stringify(info, null, 2) + '\n', 'utf8')
console.log(JSON.stringify(info))

process.on('SIGINT', async () => {
  await rt.close().catch(() => {})
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await rt.close().catch(() => {})
  process.exit(0)
})
