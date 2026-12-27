import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { buildEvidenceIndex } from '../build-v4-report.mjs'

test('missing screenshots and results cannot be represented as a verified run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i2p-audit-'))
  try {
    const index = () => buildEvidenceIndex(dir, 'abc')
    assert.equal(index().status, 'NOT_RUN')
    writeFileSync(join(dir, 't8-hero-and-live-agent.json'), JSON.stringify({ source_revision:'abc', hero_delivery:{ ok:false } }))
    assert.equal(index().status, 'FAIL')
    writeFileSync(join(dir, 't8-hero-and-live-agent.json'), JSON.stringify({ source_revision:'other', hero_delivery:{ ok:true } }))
    assert.equal(index().status, 'FAIL')
  } finally { rmSync(dir, { recursive:true, force:true }) }
})
