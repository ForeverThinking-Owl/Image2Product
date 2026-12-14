import path from 'node:path'
import { buildPrompt, artifactVersion } from '../prompt.js'
import { currentContext, selectionDigest } from '../guard.js'
import { runDirOf, toStoredPath, writeJson, writeTextFile } from '../paths.js'
import { invalidateForPrompt, loadManifest, saveManifest } from '../manifest.js'
import { TEXT, summarize } from './shared.js'

export function registerPrompts({register, resolveEnv}) {
  // ---------------------------------------------------------- build prompt
  register({
    name: 'i2p_build_prompt',
    description: 'Generate the reviewable reconstruction-constraint prompt from the approved recognition record and the confirmed subject/mode choice. Deterministic: identical inputs reproduce the same text and sha256, and an unchanged prompt keeps its version.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        mode: { type: 'string', enum: ['STRUCTURE', 'TEXTURE'], description: 'Optional; must match the confirmed mode.' },
        version: { type: 'string', description: 'Requested artifact version like v3. Defaults to v3.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'prompt ' + value.version + ' -> ' + value.file,
          'sha256 ' + value.sha256 + ' | ' + value.chars + ' chars | category ' + value.category + ' | mode ' + value.mode,
          '',
          value.text,
        ])
        : 'prompt not generated:\n  - ' + value.errors.join('\n  - ')),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const context = await currentContext(runsRoot, repoRoot, runId, { requirePrompt: false })
      const mode = args.mode ? String(args.mode) : context.mode
      if (mode !== context.mode) {
        throw new Error('mode ' + mode + ' differs from the confirmed mode ' + context.mode + '; call i2p_confirm first')
      }

      const recognition = {
        ...context.recognition,
        _source_file: toStoredPath(repoRoot, context.recognitionPath),
        _source_sha256: context.recognitionSha,
      }
      const built = buildPrompt(recognition, mode, context.selection)
      if (built.meta.requires_recognition_update) {
        return { ok: false, errors: built.meta.warnings, hint: 'some observations are not bound to the selected subject; amend the recognition record and confirm again.' }
      }
      built.meta.source_input_sha256 = context.inputSha
      built.meta.selection_sha256 = selectionDigest(context.selection)

      const promptDir = path.join(runDirOf(runsRoot, runId), 'prompt')
      const chosen = await artifactVersion(promptDir, mode, args.version ?? 'v3', built.meta)
      if (!chosen.reused) {
        await writeTextFile(chosen.textPath, built.text)
        built.meta.text_file = toStoredPath(repoRoot, chosen.textPath)
        built.meta.artifact_version = chosen.version
        await writeJson(chosen.jsonPath, built.meta)
      }

      const manifest = await loadManifest(runsRoot, runId)
      const previous = manifest.prompt
      manifest.prompt = {
        mode,
        version: chosen.version,
        text_file: toStoredPath(repoRoot, chosen.textPath),
        text_sha256: built.meta.text_sha256,
        json_file: toStoredPath(repoRoot, chosen.jsonPath),
        source_recognition_file: toStoredPath(repoRoot, context.recognitionPath),
        source_recognition_sha256: context.recognitionSha,
        chars: built.meta.text_chars,
        category: built.meta.category,
        selected_subject_ids: built.meta.selected_subject_ids,
        source_input_sha256: built.meta.source_input_sha256,
        selection_sha256: built.meta.selection_sha256,
        requires_recognition_update: false,
        constraint_delivery: built.meta.constraint_delivery,
      }
      if (JSON.stringify(previous) !== JSON.stringify(manifest.prompt)) invalidateForPrompt(manifest)
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        mode,
        version: chosen.version,
        file: manifest.prompt.text_file,
        json_file: manifest.prompt.json_file,
        sha256: built.meta.text_sha256,
        chars: built.meta.text_chars,
        category: built.meta.category,
        title: built.meta.title,
        reused: chosen.reused,
        text: built.text,
      }
    },
  })
}
