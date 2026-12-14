import fs from 'node:fs/promises'
import path from 'node:path'
import { readJson, resolveRunArtifact, sha256File } from '../paths.js'
import { loadManifest } from '../manifest.js'
import { TEXT } from './shared.js'

export function registerStatus({register, resolveEnv}) {
  // ---------------------------------------------------------------- status
  register({
    name: 'i2p_status',
    description: 'Truthful run status derived from files and hashes (never from a stored "done" flag), or a list of recent runs. Use it before claiming any stage is finished.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        run_id: { type: 'string', description: 'Omit to list recent runs.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.listed
        ? value.runs.map((r) => r.run_id + ' | ' + (r.title ?? '-') + ' | ' + r.stage + ' | ' + (r.updated_at ?? '-')).join('\n')
        : value.stages.map((s) => '[' + s.status + '] ' + s.stage + ': ' + s.detail).join('\n') + '\n\nnext: ' + value.next_action),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)

      if (!args.run_id) {
        const entries = await fs.readdir(runsRoot, { withFileTypes: true }).catch(() => [])
        const runs = []
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue
          const manifest = await readJson(path.join(runsRoot, entry.name, 'manifest.json')).catch(() => null)
          if (!manifest) continue
          const stage = manifest.model?.sha256 ? 'model-locked'
            : manifest.prompt?.text_file ? 'prompt'
              : manifest.recognition?.file ? 'recognition'
                : 'intake'
          runs.push({ run_id: entry.name, title: manifest.title ?? null, updated_at: manifest.updated_at ?? null, stage })
        }
        runs.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        return { listed: true, ok: true, runs_root: runsRoot, runs: runs.slice(0, 30) }
      }

      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      const stages = []
      const push = (stage, status, detail) => stages.push({ stage, status, detail })

      // input
      if (!manifest.input?.archived_path) push('input', 'missing', 'no archived photo')
      else {
        const abs = path.isAbsolute(manifest.input.archived_path) ? manifest.input.archived_path : path.resolve(repoRoot, manifest.input.archived_path)
        const digest = await sha256File(abs).catch(() => null)
        push('input', digest === manifest.input.sha256 ? 'ok' : 'stale', (digest === manifest.input.sha256 ? 'photo verified ' : 'photo hash mismatch ') + manifest.input.sha256.slice(0, 12))
      }

      // recognition
      if (!manifest.recognition?.file) push('recognition', 'missing', 'no recognition record')
      else {
        const abs = path.isAbsolute(manifest.recognition.file) ? manifest.recognition.file : path.resolve(repoRoot, manifest.recognition.file)
        const digest = await sha256File(abs).catch(() => null)
        const review = manifest.recognition.review_status
        push('recognition', digest !== manifest.recognition.sha256 ? 'stale' : review === 'approved' ? 'ok' : 'pending',
          'v' + manifest.recognition.version + ' | ' + review + ' | ' + (digest === manifest.recognition.sha256 ? 'hash ok' : 'hash mismatch'))
      }

      // confirm
      if (manifest.object_selection?.subject_ids && manifest.mode_choice?.mode) {
        push('confirm', 'ok', 'subjects ' + manifest.object_selection.subject_ids.join(', ') + ' | ' + manifest.mode_choice.mode)
      } else {
        push('confirm', 'pending', 'subject/mode not confirmed by the user')
      }

      // prompt
      if (!manifest.prompt?.text_file) push('prompt', 'missing', 'no constraint prompt yet')
      else {
        const abs = path.isAbsolute(manifest.prompt.text_file) ? manifest.prompt.text_file : path.resolve(repoRoot, manifest.prompt.text_file)
        const digest = await sha256File(abs).catch(() => null)
        push('prompt', digest === manifest.prompt.text_sha256 && !manifest.prompt.stale ? 'ok' : 'stale',
          manifest.prompt.version + ' | ' + manifest.prompt.chars + ' chars | ' + (digest === manifest.prompt.text_sha256 ? 'hash ok' : 'hash mismatch'))
      }

      async function verifies(file, sha) {
        if (!file || !sha) return false
        try { return await sha256File(await resolveRunArtifact(runsRoot, repoRoot, runId, file)) === sha }
        catch { return false }
      }
      const card = manifest.prompt_card
      if (!card?.card_file) push('prompt_card', 'missing', 'not rendered')
      else push('prompt_card', await verifies(card.card_file, card.card_sha256) && card.prompt_sha256 === manifest.prompt?.text_sha256 ? 'ok' : 'stale', card.card_file)

      // model
      const candidate = Object.values(manifest.models ?? {}).find(m => m?.sha256 && !m.stale)
      if (!manifest.model?.file) {
        if (candidate?.sha256) {
          const viewCount = candidate.views?.files?.length ?? 0
          push('model', 'pending', 'candidate downloaded (' + String(candidate.sha256).slice(0, 12) + '), '
            + (viewCount >= 6 ? viewCount + ' views rendered' : viewCount === 0 ? 'no views rendered yet' : viewCount + ' of 6 views')
            + ', not locked')
        } else {
          push('model', 'missing', 'no locked model')
        }
      } else {
        const abs = path.isAbsolute(manifest.model.file) ? manifest.model.file : path.resolve(repoRoot, manifest.model.file)
        const digest = await sha256File(abs).catch(() => null)
        push('model', digest === manifest.model.sha256 && !manifest.model.stale ? 'ok' : 'stale',
          'variant ' + (manifest.model.variant ?? '?') + ' | ' + (digest === manifest.model.sha256 ? 'hash ok' : 'hash mismatch') + ' | quality ' + (manifest.model.quality_status ?? 'unknown'))
      }

      // deliverables: print and engineering join this list when they exist
      const describe = {
        web: (record) => (record.model_inline ? 'single file, opens offline' : 'model.glb beside it, needs a server'),
        print: (record) => (record.watertight ? 'closed shell' : 'open shell') + ' · ' + (record.target_mm ?? '?') + ' mm',
        engineering: (record) => (record.width_mm ?? '?') + ' × ' + (record.depth_mm ?? '?') + ' × ' + (record.height_mm ?? '?') + ' mm',
      }
      const describePattern = (record) => (record.cuttable ? 'cuttable' : 'NOT cuttable')
        + ' · ' + (record.pieces ?? '?') + ' pieces · ' + (record.pages ?? '?') + ' pages'
      const describeAll = { ...describe, pattern: describePattern }
      for (const kind of ['web', 'print', 'engineering', 'pattern']) {
        const record = manifest.deliverables?.[kind]
        if (!record) { push(kind, 'missing', 'not generated'); continue }
        if (record.stale) { push(kind, 'stale', record.stale_reason ?? 'the declared size changed'); continue }
        const files = kind === 'engineering' ? [[record.png, record.png_sha256], [record.pdf, record.pdf_sha256]]
          : kind === 'pattern' ? [[record.pdf, record.pdf_sha256], [record.assembly, record.assembly_sha256], [record.report, record.report_sha256]]
          : [[record.file, record.sha256]]
        const valid = (await Promise.all(files.map(([file, sha]) => verifies(file, sha)))).every(Boolean)
        const externalModelValid = kind !== 'web' || record.model_inline !== false ||
          (await verifies(path.join(path.dirname(record.file), 'model.glb'), record.model_sha256))
        const modelMatches = kind === 'pattern' || (!!manifest.model?.sha256 && !manifest.model.stale && record.model_sha256 === manifest.model.sha256)
        if (!valid || !modelMatches || !externalModelValid) { push(kind, 'stale', 'artifact hash or source model does not match'); continue }
        push(kind, kind === 'pattern' && !record.cuttable ? 'pending' : 'ok', describeAll[kind]?.(record) ?? (record.status ?? 'generated'))
      }

      const firstGap = stages.find((s) => s.status !== 'ok')
      const nextAction = !firstGap ? 'all recorded stages verify; deliver or review remaining quality gates'
        : firstGap.stage === 'input' ? 'call i2p_create_project'
          : firstGap.stage === 'recognition' ? 'call i2p_save_recognition, then confirm with the user'
            : firstGap.stage === 'confirm' ? 'call i2p_confirm with the user\'s choice'
              : firstGap.stage === 'prompt' ? 'call i2p_build_prompt'
                : firstGap.stage === 'prompt_card' ? 'render the prompt card'
                  : firstGap.stage === 'model' ? (candidate?.sha256
                    ? 'review the downloaded candidate, then lock it'
                    : 'generate with Tripo, check the model, then lock it')
                    : firstGap.stage === 'web' ? 'build the web deliverable with i2p_web_deliverable'
                      : 'regenerate the stale deliverable'

      return {
        listed: false,
        ok: firstGap === undefined,
        run_id: runId,
        declared_size: manifest.size ?? null,
        stages,
        next_action: nextAction,
      }
    },
  }, {readOnly:true})
}
