import fs from 'node:fs/promises'
import path from 'node:path'
import { currentContext } from '../guard.js'
import { nowIso, runDirOf, sha256File, toStoredPath, writeJson } from '../paths.js'
import { loadManifest, saveManifest } from '../manifest.js'
import { resolvePython, runEngine } from '../engine.js'
import { TEXT, CARD_SCRIPT, MASK_SCRIPT, summarize } from './shared.js'

export function registerRelief({register, resolveEnv, config, blenderExecute}) {
  // ------------------------------------------------------ fallback modelling
  register({
    name: 'i2p_fallback_model',
    description: 'Build a model without Tripo when Tripo is unavailable: cut the subject out of the photo, extrude its silhouette into a closed relief with Blender, and store it where Tripo would put a model. It reproduces the outline you can see and invents nothing behind it. Say that plainly when you hand it over.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        thickness: { type: 'number', description: 'Relief depth as a fraction of the longest side (default 0.22).' },
        segments: { type: 'number', description: 'Grid resolution of the extrusion (default 320, max 640).' },
        tolerance: { type: 'number', description: 'Background colour tolerance for the cut-out (default 26).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'fallback model -> ' + value.file,
          value.triangles + ' triangles | ' + value.bytes + ' bytes | watertight: ' + (value.watertight ? 'yes' : 'no'),
          'cut-out confidence ' + value.border_confidence + ' | subject ' + Math.round(value.subject_ratio * 100) + '% of the photo',
          '',
          value.note,
        ])
        : 'fallback not built: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      if (manifest.model?.file) {
        return { ok: false, error: 'this run already has a locked model; unlock or start a new run before replacing it' }
      }
      const context = await currentContext(runsRoot, repoRoot, runId)
      const photo = context.original
      const boxes = (context.recognition.subjects ?? []).filter(s => context.selection.includes(s.id) && Array.isArray(s.bbox_normalized)).map(s => s.bbox_normalized)
      if (!boxes.length && context.scope.requires_target_crop) {
        return { ok: false, error: 'The selected subject needs its own bounding box; amend recognition and confirm again.' }
      }
      const bounds = boxes.length
        ? boxes.reduce((a,b) => [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])],[1,1,0,0])
        : context.recognition.subject_scope?.bbox_normalized
      const thickness = Math.min(Math.max(Number(args.thickness || 0.22), 0.05), 0.6)
      const segments = Math.trunc(Math.min(Math.max(Number(args.segments || 320), 96), 640))
      const tolerance = Math.min(Math.max(Number(args.tolerance || 26), 4), 90)

      const runDir = runDirOf(runsRoot, runId)
      const workDir = path.join(runDir, 'models', 'A')
      await fs.mkdir(workDir, { recursive: true })
      const maskPath = path.join(workDir, 'fallback-mask.png')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) return { ok: false, error: 'the cut-out needs Python 3 with Pillow; install it or set pythonPath' }
      const mask = await runEngine(python.python, MASK_SCRIPT, {
        args: ['--photo', photo, '--out', maskPath],
        input: { bbox: Array.isArray(bounds) ? bounds : undefined, tolerance, max_side: segments },
        timeoutMs: 120000,
        signal: exec.signal,
      })
      if (mask.border_confidence < 0.6) {
        return {
          ok: false,
          error: 'the subject touches the photo border (cut-out confidence ' + mask.border_confidence
            + '); a relief from this outline would be a guess. Use a photo with a clean margin, or use Tripo.',
        }
      }

      const glbPath = path.join(workDir, 'fallback-relief.glb')
      const colour = (mask.average_colour || [200, 200, 200]).map(v=>Math.round(v))
      const maskSha = await sha256File(maskPath)
      const relief = await blenderExecute('silhouette_relief',runDir,maskPath,maskSha,glbPath,{thickness,segments,colour},exec.signal)

      const modelSha = await sha256File(glbPath)
      const at = nowIso()
      const record = {
        variant: 'A',
        mode: manifest.mode_choice?.mode ?? null,
        file: toStoredPath(repoRoot, glbPath),
        sha256: modelSha,
        bytes: relief.bytes,
        task_id: null,
        provenance: 'fallback:silhouette-relief',
        method: 'silhouette-relief',
        source_input_sha256: manifest.input?.sha256 ?? null,
        source_recognition_sha256: context.recognitionSha,
        prompt_sha256: manifest.prompt.text_sha256,
        selected_subject_ids: context.selection,
        thickness,
        segments,
        mask: { file: toStoredPath(repoRoot, maskPath), sha256: maskSha, border_confidence: mask.border_confidence, subject_ratio: mask.subject_ratio },
        mesh: { triangles: relief.triangles, vertices: relief.vertices, watertight: relief.watertight },
        created_at: at,
        checked_at: null,
        views: null,
        note: 'Relief fallback reproduces visible silhouette only; back and interior are not modeled. Not equivalent to Tripo.',
      }
      await writeJson(path.join(workDir, 'fallback.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.models = { ...(latest.models ?? {}), A: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        file: record.file,
        sha256: modelSha,
        bytes: relief.bytes,
        triangles: relief.triangles,
        watertight: relief.watertight,
        border_confidence: mask.border_confidence,
        subject_ratio: mask.subject_ratio,
        provenance: record.provenance,
        note: 'Silhouette relief uses proportional thickness and no modeled back. Render views, obtain user review, then lock.',
      }
    },
  })
}
