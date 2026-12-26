import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runOpenCodeCommand } from '../run-benchmark.mjs'

test('T9 Runner Lifecycle: normal completion, execution timeout cleanup, exception exit, and prior artifact preservation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-t9-life-'))
  try {
    const priorFile = join(dir, 'prior-result.json')
    writeFileSync(priorFile, '{"preserved":true}\n', 'utf8')

    // 1. Normal completion with JSON stdout contract intact
    const okRes = await runOpenCodeCommand({
      opencodeBin: process.execPath,
      args: ['-e', 'console.log(JSON.stringify({ok:true,step:1}))'],
      cwd: dir,
      timeoutMs: 5000,
      idleTimeoutMs: 5000
    })
    assert.equal(okRes.exitCode, 0)
    assert.equal(okRes.timedOut, false)
    assert.equal(okRes.idleTimedOut, false)
    assert.equal(JSON.parse(okRes.stdout.trim()).ok, true)

    // 2. Hard execution timeout kills child cleanly
    const toRes = await runOpenCodeCommand({
      opencodeBin: process.execPath,
      args: ['-e', 'setInterval(() => {}, 1000)'],
      cwd: dir,
      timeoutMs: 800,
      idleTimeoutMs: 5000
    })
    assert.equal(toRes.timedOut, true)
    assert.equal(toRes.failure_reason, 'EXECUTION_TIMEOUT')

    // 3. Non-zero exception exit preserves prior files untouched
    const errRes = await runOpenCodeCommand({
      opencodeBin: process.execPath,
      args: ['-e', 'console.error("simulated_err"); process.exit(2)'],
      cwd: dir,
      timeoutMs: 5000,
      idleTimeoutMs: 5000
    })
    assert.equal(errRes.exitCode, 2)
    assert.match(errRes.stderr, /simulated_err/)
    assert.equal(JSON.parse(readFileSync(priorFile, 'utf8')).preserved, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
