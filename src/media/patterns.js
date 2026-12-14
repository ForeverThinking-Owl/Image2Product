import fs from 'node:fs/promises'
import path from 'node:path'
import { nowIso, readJson, runDirOf, sha256File, toStoredPath } from '../paths.js'
import { loadManifest, saveManifest } from '../manifest.js'
import { resolvePython, runEngine } from '../engine.js'
import { TEXT, CARD_SCRIPT, PATTERN_SCRIPT, SHEET_PDF_SCRIPT, ASSEMBLY_SCRIPT, summarize } from './shared.js'

export function registerPatterns({register, resolveEnv, config}) {
  // ---------------------------------------------------------- patterns
  register({
    name: 'i2p_build_pattern',
    description: 'Validate and paginate user-supplied pattern geometry and seam pairings. Use i2p_industry_plan for a new textile design.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['pattern_file'],
      properties: {
        pattern_file: { type: 'string', description: 'Absolute path to explicit pattern JSON.' },
        run_id: { type: 'string', description: 'Optional run to record the result against.' },
        seam_mm: { type: 'number', description: 'Seam allowance in millimetres, 0..40 (default 8).' },
        out_dir: { type: 'string', description: 'Optional absolute output directory; defaults to <runs>/<run>/patterns/<template>.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'template ' + value.template,
          (value.cuttable ? 'CUTTABLE' : 'NOT CUTTABLE') + ' · ' + value.pieces + ' pieces · ' + value.pages + ' A4 pages',
          'seams ' + value.seams_ok + '/' + value.seams_total + ' · rings ' + value.rings_ok + '/' + value.rings_total + ' · ' + value.mismatches + ' mismatches',
          'sheet ' + value.pdf,
          'assembly ' + value.assembly,
          '',
          value.cuttable ? 'say what it does not prove: no one has sewn it' : 'do not hand this over: ' + JSON.stringify(value.problems),
        ])
        : 'not built: ' + value.error),
    },
    timeoutMs: 300000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const seam = Number(args.seam_mm ?? 8)
      if (!Number.isFinite(seam) || seam < 0 || seam > 40) return { ok: false, error: 'seam_mm must be between 0 and 40' }
      const templatePath = String(args.pattern_file)
      if (!path.isAbsolute(templatePath)) return { ok: false, error: 'Supply an absolute pattern path' }
      const template = await readJson(templatePath).catch(() => null)
      if (!template || !Array.isArray(template.pieces) || !template.pieces.length || !/^[A-Za-z0-9_-]{1,128}$/.test(String(template.id ?? ''))) {
        return { ok: false, error: 'invalid pattern at ' + templatePath + '' }
      }
      const runId = args.run_id ? String(args.run_id) : null
      if (runId) await loadManifest(runsRoot, runId)
      if (args.out_dir && !path.isAbsolute(String(args.out_dir))) return { ok: false, error: 'out_dir must be an absolute path' }
      const outDir = args.out_dir
        ? path.resolve(String(args.out_dir))
        : path.join(runId ? runDirOf(runsRoot, runId) : runsRoot, 'patterns', String(template.id))
      if (runId) {
        const rel = path.relative(runDirOf(runsRoot, runId), outDir)
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: 'A pattern recorded against a run must stay in its run directory' }
      }

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) return { ok: false, error: 'the pattern engine needs Python 3; install it or set pythonPath' }
      await fs.mkdir(outDir, { recursive: true })

      const report = await runEngine(python.python, PATTERN_SCRIPT, {
        args: ['--template', templatePath, '--out-dir', outDir, '--seam', String(seam)],
        timeoutMs: 180000,
        signal: exec.signal,
      })
      const pdf = await runEngine(python.python, SHEET_PDF_SCRIPT, {
        args: ['--template', templatePath, '--out-dir', outDir, '--seam', String(seam)],
        timeoutMs: 240000,
        signal: exec.signal,
      })
      if (pdf.too_big_for_a4?.length || pdf.placed !== report.pieces) {
        return { ok: false, error: 'A4 PDF omitted one or more pieces; do not deliver it', too_big_for_a4: pdf.too_big_for_a4, placed: pdf.placed, expected: report.pieces }
      }
      const assemblyPath = path.join(outDir, 'assembly.md')
      const asm = await runEngine(python.python, ASSEMBLY_SCRIPT, {
        args: ['--template', templatePath, '--out', assemblyPath],
        timeoutMs: 120000,
        signal: exec.signal,
      })

      const result = {
        ok: true,
        template: template.id,
        title: template.title ?? template.id,
        seam_mm: seam,
        cuttable: Boolean(report.cuttable),
        pieces: report.pieces,
        pages: pdf.pages,
        pdf: toStoredPath(repoRoot, path.join(outDir, String(pdf.pdf))),
        assembly: toStoredPath(repoRoot, assemblyPath),
        assembly_steps: asm.steps,
        seams_ok: (report.seams ?? []).filter((s) => s.status === 'ok').length,
        seams_total: (report.seams ?? []).length,
        rings_ok: (report.rings ?? []).filter((r) => r.status === 'ok').length,
        rings_total: (report.rings ?? []).length,
        mismatches: report.mismatches,
        problems: report.self_intersections ?? [],
        notes: [
          'a pattern that has never been sewn is a draft, not a product',
          'the sheet is 1:1: print at 100% and measure the 100 mm square before cutting',
        ],
      }

      if (runId) {
        const manifest = await loadManifest(runsRoot, runId)
        manifest.deliverables = { ...(manifest.deliverables ?? {}) }
        manifest.deliverables.pattern = {
          template: template.id, seam_mm: seam, cuttable: result.cuttable,
          pieces: result.pieces, pages: result.pages, pdf: result.pdf,
          assembly: result.assembly, mismatches: result.mismatches,
          pdf_sha256: await sha256File(path.join(outDir, String(pdf.pdf))),
          assembly_sha256: await sha256File(assemblyPath),
          report: toStoredPath(repoRoot, path.join(outDir, 'pattern.json')),
          report_sha256: await sha256File(path.join(outDir, 'pattern.json')),
          template_sha256: await sha256File(templatePath),
          created_at: nowIso(),
        }
        await saveManifest(runsRoot, runId, manifest)
      }
      return result
    },
  }, {software:true})
}
