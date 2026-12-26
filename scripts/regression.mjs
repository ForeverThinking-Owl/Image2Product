// Offline release regression, using an isolated home. No agent or remote publishing.
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const bench = 'benchmarks/opencode-deepseek/scripts'
const home = mkdtempSync(join(tmpdir(), 'i2p-ci-'))
const env = { ...process.env, I2P_HOME: home, I2P_RUNS_ROOT: join(home, 'Workspace', 'Projects'), I2P_OFFLINE: '1' }
const out = process.env.I2P_V4_RESULTS || 'test-results/release'
const source_revision = execFileSync('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim()
const tests = [bench, bench + '/tests'].flatMap(dir => readdirSync(dir)
  .filter(x => x.endsWith('.test.mjs')).map(x => join(dir,x)))
const results = []
const jobs = [
  ['--test','--test-concurrency=1', ...tests],
  ...['ai-native-phase1','ai-native-phase2','ai-native-phase3','manufacturing-m1','release'].map(name => ['scripts/check-' + name + '.mjs']),
  [bench + '/verify-acceptance.mjs']
]
mkdirSync(out, { recursive:true })
const persist = () => writeFileSync(join(out, 't9-regression.json'), JSON.stringify({
  source_revision, results, ok: results.length === jobs.length && results.every(r => r.ok)
}, null, 2))
try {
  persist()
  for (const args of jobs) {
    const start = Date.now()
    console.log('Running', args[0])
    const p = spawnSync(process.execPath, args, { env, stdio:'inherit', timeout: 600000 })
    const ok = !p.error && p.status === 0
    results.push({ target:args[0], ok, duration_ms:Date.now()-start, exit:p.status, error:p.error?.code })
    persist()
    if (!ok) process.exitCode = 1
  }
} finally {
  rmSync(home, { recursive:true, force:true })
}
