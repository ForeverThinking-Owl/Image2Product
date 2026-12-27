// Build a read-only evidence index. Do not mint test results from prose or screenshots.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const pictures = ['hero-demo-screenshots/hero-01-original-iso.png',
  'hero-demo-screenshots/hero-02-original-rear.png',
  'hero-demo-screenshots/hero-03-h2-picked-axis.png',
  'hero-demo-screenshots/hero-04-h2-moved-5mm-rear.png',
  'hero-demo-screenshots/hero-05-after-selective-undo-rear.png',
  'hero-demo-screenshots/hero-06-after-selective-undo-iso.png',
  'hero-demo-screenshots/hero-07-after-reload-iso.png',
  't7-controlled/images/ref-input.jpg',
  't7-controlled/images/t7-a-initial.png',
  't7-controlled/images/t7-b-final.png',
  't7-controlled/images/t7-c-round-1.png',
  't7-controlled/images/fixture-oob-rejected.png',
  't7-controlled/images/fixture-front-deep.png']
const digest = data => createHash('sha256').update(data).digest('hex')
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function buildEvidenceIndex(dir, revision) {
  const read = file => {
    const full = resolve(dir, file)
    const rel = relative(dir, full)
    if (isAbsolute(rel) || rel.startsWith('..')) throw new Error('Invalid report path')
    return existsSync(full) ? readFileSync(full) : null
  }
  const json = file => JSON.parse(read(file)?.toString() ?? 'null')
  const t7 = json('t7-controlled/t7-summary.json')
  const t8 = json('t8-hero-and-live-agent.json')
  const t9 = json('t9-regression.json')
  const hero = t8?.hero_delivery
  const live = t8?.live_single_agent_equivalence
  const checks = []
  const check = (name, value) => checks.push({ name, status: value == null ? 'NOT_RUN' : value === true ? 'PASS' : 'FAIL' })
  for (const [name, obj] of Object.entries({ t7, t8, t9 })) {
    check(name + ' source revision', obj?.source_revision ? obj.source_revision === revision : null)
  }
  for (const arm of ['T7-A','T7-B','T7-C']) {
    const run = t7?.arms?.[arm]
    check(arm, arm === 'T7-C' && run?.execution_mode !== 'LIVE' ? null : run?.hard_gate_passed)
  }
  check('T8 delivery', hero?.ok)
  check('T8 readback', hero?.deliverables?.pdf?.readback_ok)
  check('T8 live interaction', live?.ok)
  check('T8 live equivalence', live?.ui_agent_equivalence_match)
  check('T9 regression', t9?.ok)
  const artifacts = []
  for (const ext of ['pdf','step','glb']) {
    const record = hero?.deliverables?.[ext]
    const bytes = record?.rel && read(record.rel)
    check(ext, bytes ? digest(bytes) === record.sha256 : null)
    if (bytes) artifacts.push({ kind:ext, bytes:bytes.length, sha256:digest(bytes) })
  }
  const shots = pictures.map(file => {
    const bytes = read(file)
    check(file, bytes ? bytes.length > 0 : null)
    return { file, sha256: bytes ? digest(bytes) : null }
  })
  const status = checks.some(c => c.status === 'FAIL') ? 'FAIL' : checks.every(c => c.status === 'PASS') ? 'PASS' : 'NOT_RUN'
  return { status, source_revision: revision, production_release: 'NONE', checks, artifacts, shots,
    measured: { times_ms:hero?.timings_ms, agent_cost_usd:live?.cost_usd, tokens:live?.tokens,
      visual_scores:Object.fromEntries(Object.entries(t7?.arms ?? {}).map(([k,v]) => [k, v.metrics?.composite_visual_score])) } }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = resolve(process.argv[2] || process.env.I2P_V4_RESULTS || 'test-results/release')
  const revision = execFileSync('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim()
  const result = buildEvidenceIndex(dir, revision)
  const text = JSON.stringify(result, null, 2)
  const md = ['# V4 evidence index / ' + result.status, revision, ...result.checks.map(r => '- ' + r.status + ' ' + r.name)]
  const gallery = result.shots.filter(s => s.sha256).map(s => '<figure><img width="640" src="' + s.file + '"><figcaption>' + s.file + '</figcaption></figure>').join('')
  writeFileSync(join(dir,'v4-manifest.json'), text)
  writeFileSync(join(dir,'V4-Delivery-Report.md'), md.join('\n') + '\n')
  writeFileSync(join(dir,'V4-Visual-Delivery-Report.html'), '<!doctype html><meta charset="utf-8"><title>V4 evidence</title><pre>' + escape(text) + '</pre>' + gallery)
  console.log(result.status)
  if (result.status !== 'PASS') process.exitCode = 1
}
