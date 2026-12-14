import fs from 'node:fs/promises'
import path from 'node:path'
import { currentContext, selectionDigest } from '../guard.js'
import { nowIso, readJson, resolveRunArtifact, runDirOf, sha256File, toStoredPath, writeJson } from '../paths.js'
import { loadManifest, saveManifest } from '../manifest.js'
import { resolvePython, runEngine } from '../engine.js'
import { TEXT, CARD_SCRIPT, SHEET_SCRIPT, summarize, checkedVariant } from './shared.js'

const VIEW_ORDER = ['front', 'right', 'top', 'back', 'left', 'axon']
const VIEW_HINT = {
  front: 'camera at -Y', right: 'camera at +X', top: 'camera at +Z',
  back: 'camera at +Y', left: 'camera at -X', axon: 'three quarter',
}


export function registerModelReview({register, resolveEnv, config, blenderExecute}) {
  // ------------------------------------------------------------ model: views
  register({
    name: 'i2p_render_views',
    description: 'Render six orthographic views of the downloaded model with Blender and compose a labelled contact sheet. Refuses if the model file no longer matches its recorded sha256. View names describe camera positions, not the object\'s own front: compare with the original photo before calling one of them the front.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Model variant; defaults to A.' },
        size: { type: 'number', description: 'Square pixel size per view (default 900, max 2000).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'rendered ' + value.views.length + ' views at ' + value.size + 'px -> ' + value.views_dir,
          value.sheet_file ? 'contact sheet -> ' + value.sheet_file : 'contact sheet skipped (no Python/Pillow)',
          value.bounds ? 'bounds ' + value.bounds.extent.join(' x ') + ' units' : '',
          '',
          'open the contact sheet with read_image; the view names are camera positions, not the object front.',
        ])
        : 'views not rendered: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const size = Math.trunc(Math.min(Math.max(Number(args.size || 900), 256), 2000))
      const manifest = await loadManifest(runsRoot, runId)
      const candidate = manifest.models?.[variant]
      if (!candidate?.file) {
        return { ok: false, error: 'no downloaded model for variant ' + variant + '; call i2p_tripo_status first' }
      }
      const modelAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, candidate.file)
      const modelSha = await sha256File(modelAbs)
      if (candidate.sha256 && modelSha !== candidate.sha256) {
        return { ok: false, error: 'model file no longer matches its recorded sha256; refusing to render a different file' }
      }

      const runDir = runDirOf(runsRoot, runId)
      const viewsDir = path.join(runDir, 'models', variant, 'qa', 'views')
      const tmpDir = path.join(runDir, 'models', variant, 'qa', 'views-tmp')
      await fs.rm(tmpDir, { recursive: true, force: true })
      const rendered = await blenderExecute('render_views',runDir,modelAbs,modelSha,tmpDir,{size},exec.signal)
      const missing = VIEW_ORDER.filter((name) => !rendered.views.some((view) => view.view === name))
      if (missing.length > 0) {
        return { ok: false, error: 'Blender returned an incomplete set; missing ' + missing.join(', ') }
      }
      await fs.rm(viewsDir, { recursive: true, force: true })
      await fs.mkdir(path.dirname(viewsDir), { recursive: true })
      await fs.rename(tmpDir, viewsDir)

      const files = []
      for (const name of VIEW_ORDER) {
        const file = 'view_' + name + '.png'
        const abs = path.join(viewsDir, file)
        const sha = await sha256File(abs)
        const stat = await fs.stat(abs)
        files.push({ view: name, file, sha256: sha, bytes: stat.size })
      }

      let sheetFile = null
      let sheetError = null
      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (python.python) {
        try {
          const sheetAbs = path.join(viewsDir, 'sheet.png')
          await runEngine(python.python, SHEET_SCRIPT, {
            args: ['--out', sheetAbs],
            input: {
              title: 'Model views · ' + runId + ' · variant ' + variant,
              columns: 3,
              tile: 520,
              images: files.map((entry) => ({ path: path.join(viewsDir, entry.file), label: entry.view + '  (' + VIEW_HINT[entry.view] + ')' })),
            },
            timeoutMs: 60000,
            signal: exec.signal,
          })
          sheetFile = toStoredPath(repoRoot, sheetAbs)
        } catch (error) {
          sheetFile = null
          sheetError = error?.message ?? String(error)
        }
      }

      const at = nowIso()
      const record = {
        dir: toStoredPath(repoRoot, viewsDir),
        files: files.map((entry) => ({ view: entry.view, file: toStoredPath(repoRoot, path.join(viewsDir, entry.file)), sha256: entry.sha256, bytes: entry.bytes })),
        sheet: sheetFile,
        sheet_error: sheetError,
        size,
        blender_version: rendered.blender_version,
        bounds: rendered.bounds ?? null,
        meshes: rendered.meshes ?? null,
        rendered_at: at,
        model_sha256: modelSha,
      }
      const latest = await loadManifest(runsRoot, runId)
      latest.models = { ...(latest.models ?? {}) }
      latest.models[variant] = { ...(latest.models[variant] ?? {}), views: record, checked_at: null }
      await saveManifest(runsRoot, runId, latest)
      await writeJson(path.join(viewsDir, 'views.json'), { run_id: runId, variant, ...record })

      return {
        ok: true,
        run_id: runId,
        variant,
        size,
        views_dir: record.dir,
        views: record.files,
        sheet_file: sheetFile,
        bounds: rendered.bounds ?? null,
        blender_version: rendered.blender_version,
      }
    },
  }, {software:true})

  // ------------------------------------------------------------- model: lock
  register({
    name: 'i2p_lock_model',
    description: 'Lock the reviewed model as the deliverable for this run. Requires a downloaded model whose sha256 still matches, six rendered views that still match their digests, and the user\'s own acceptance words. Locking never claims the model is print-ready or high quality: it records that a human accepted these bytes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'acceptance'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Model variant; defaults to A.' },
        acceptance: {
          type: 'object',
          additionalProperties: false,
          required: ['user_answer'],
          properties: {
            user_answer: { type: 'string', description: 'What the user said when accepting the model.' },
          },
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'model locked: ' + value.file,
          'sha256 ' + value.sha256 + ' | ' + value.bytes + ' bytes | ' + value.views + ' views',
          'accepted by user: "' + value.acceptance + '"',
          value.replaced ? 'replaced a previously locked model' : '',
        ])
        : 'not locked: ' + value.error),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const userAnswer = String(args.acceptance?.user_answer ?? '').trim()
      if (!userAnswer) {
        return { ok: false, error: 'acceptance.user_answer is required: locking records a human decision, and the plugin will not invent one.' }
      }

      const manifest = await loadManifest(runsRoot, runId)
      const candidate = manifest.models?.[variant]
      if (!candidate?.file) {
        return { ok: false, error: 'no downloaded model for variant ' + variant + '; there is nothing to lock' }
      }
      const modelAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, candidate.file)
      const modelSha = await sha256File(modelAbs)
      if (!candidate.sha256 || modelSha !== candidate.sha256) {
        return { ok: false, error: 'the model file does not match its recorded sha256; re-download it before locking' }
      }
      if (candidate.stale) return { ok: false, error: 'candidate is stale; generate a current model' }
      const context = await currentContext(runsRoot, repoRoot, runId)
      if (candidate.source_input_sha256 !== context.inputSha ||
          candidate.source_recognition_sha256 !== context.recognitionSha ||
          candidate.mode !== context.mode ||
          selectionDigest(candidate.selected_subject_ids ?? []) !== selectionDigest(context.selection) ||
          (candidate.prompt_sha256 && candidate.prompt_sha256 !== context.manifest.prompt.text_sha256)) {
        return { ok: false, error: 'candidate does not belong to the current confirmed input; regenerate it' }
      }
      const views = candidate.views
      if (views?.model_sha256 !== modelSha || !views?.files ||
          !VIEW_ORDER.every(name => views.files.some(entry => entry.view === name))) {
        return { ok: false, error: 'no complete view set for this model; call i2p_render_views first. Locking without looking is exactly what this gate prevents.' }
      }
      for (const entry of views.files) {
        const abs = await resolveRunArtifact(runsRoot, repoRoot, runId, entry.file)
        const sha = await sha256File(abs).catch(() => null)
        if (!sha || sha !== entry.sha256) {
          return { ok: false, error: 'view ' + entry.view + ' no longer matches its digest; re-render the views' }
        }
      }

      const at = nowIso()
      const previous = manifest.model
      const lock = {
        variant,
        mode: candidate.mode ?? null,
        file: candidate.file,
        model_file: candidate.file,
        sha256: modelSha,
        model_sha256: modelSha,
        bytes: candidate.bytes ?? null,
        model_bytes: candidate.bytes ?? null,
        task_id: candidate.task_id ?? null,
        source_input_sha256: candidate.source_input_sha256 ?? null,
        source_recognition_sha256: candidate.source_recognition_sha256 ?? null,
        selected_subject_ids: candidate.selected_subject_ids ?? null,
        prompt_sha256: manifest.prompt?.text_sha256 ?? null,
        locked_at: at,
        quality_status: 'USER_ACCEPTED',
        acceptance: { user_answer: userAnswer, recorded_at: at },
        views: { sheet: views.sheet ?? null, files: views.files, rendered_at: views.rendered_at ?? null },
        checks: {
          model_sha256_verified: true,
          views_verified: views.files.length,
          locked_by_user_words: true,
          print_readiness: 'not evaluated',
          quality_score: 'not measured',
        },
      }
      const latest = await loadManifest(runsRoot, runId)
      latest.model = lock
      if (previous?.sha256 && previous.sha256 !== modelSha) {
        for (const kind of ['web', 'print', 'engineering']) {
          if (latest.deliverables?.[kind]) Object.assign(latest.deliverables[kind], { stale: true, stale_reason: 'locked model changed', stale_at: at })
        }
        const historyPath = path.join(runDirOf(runsRoot, runId), 'models', 'lock-history.json')
        const history = await readJson(historyPath).catch(() => [])
        history.push(previous)
        await writeJson(historyPath, history)
      }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        variant,
        file: lock.file,
        sha256: modelSha,
        bytes: lock.bytes,
        views: views.files.length,
        acceptance: userAnswer,
        replaced: Boolean(previous?.sha256 && previous.sha256 !== modelSha),
        locked_at: at,
      }
    },
  })
}
