#!/usr/bin/env node
// Aggregates one or more runs.json files from Arms A / B / C into a controlled-experiment
// JSON + Markdown comparison report with explicit anti-gaming guardrails.
import { parseArgs } from 'node:util'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderComparisonMarkdown, summarizeArmComparison } from './lib/metrics.mjs'

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      'out-json': { type: 'string' }
    }
  })

  if (!positionals.length) {
    console.error('Usage: node benchmarks/opencode-deepseek/scripts/compare-results.mjs <runs.json...> [--out report.md] [--out-json report.json]')
    process.exit(1)
  }

  const allRuns = []
  for (const file of positionals) {
    const doc = JSON.parse(readFileSync(resolve(file), 'utf8'))
    if (Array.isArray(doc)) allRuns.push(...doc)
    else if (Array.isArray(doc.results)) allRuns.push(...doc.results)
    else if (doc.record) allRuns.push(doc.record)
    else if (doc.arm) allRuns.push(doc)
  }

  const comparison = summarizeArmComparison(allRuns)
  const markdown = renderComparisonMarkdown(comparison)

  if (values['out-json']) {
    writeFileSync(resolve(values['out-json']), JSON.stringify(comparison, null, 2) + '\n', 'utf8')
  }
  if (values.out) {
    writeFileSync(resolve(values.out), markdown + '\n', 'utf8')
  }
  console.log(markdown)
}
