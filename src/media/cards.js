import fs from 'node:fs/promises'
import path from 'node:path'
import { currentContext } from '../guard.js'
import { nowIso, readJson, resolveRunArtifact, runDirOf, sha256File, toStoredPath, writeJson } from '../paths.js'
import { loadManifest, saveManifest } from '../manifest.js'
import { blocksFromPrompt, buildCardSpec, cardPaths, CARD_RENDERER_VERSION } from '../card.js'
import { resolvePython, runEngine } from '../engine.js'
import { TEXT, CARD_SCRIPT, summarize } from './shared.js'

export function registerCards({register, resolveEnv, config}) {
  // ----------------------------------------------------------- prompt card
  register({
    name: 'i2p_prompt_card',
    description: 'Render the current constraint prompt as a reviewable Prompt Card PNG (a text card, not a picture of the object). Renders the full prompt text with pixel-accurate wrapping, records text and card sha256, and is deterministic: the same prompt always produces the same PNG bytes. Call read_image on the returned path to show it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        font: { type: 'string', description: 'Optional absolute path to a CJK .ttf/.ttc; defaults to the system font the engine finds.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'prompt card -> ' + value.card_file,
          value.width + 'x' + value.height + ' px | ' + value.bytes + ' bytes | body font ' + value.body_font_px + 'px | ' + value.font,
          'prompt sha256 ' + value.prompt_sha256,
          'card   sha256 ' + value.card_sha256,
          '',
          'call read_image on card_file to show it to the user',
        ])
        : 'prompt card not rendered: ' + value.error),
    },
    timeoutMs: 120000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const context = await currentContext(runsRoot, repoRoot, runId)
      const manifest = context.manifest
      const mode = context.mode
      const version = String(manifest.prompt.version ?? 'v1')
      if (!/^v[0-9]+$/.test(version)) throw new Error('invalid prompt version: ' + version)
      const runDir = runDirOf(runsRoot, runId)

      let promptMeta = null
      if (manifest.prompt.json_file) {
        const metaAbs = path.isAbsolute(manifest.prompt.json_file)
          ? manifest.prompt.json_file
          : path.resolve(repoRoot, manifest.prompt.json_file)
        promptMeta = await readJson(metaAbs).catch(() => null)
      }
      const promptAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, manifest.prompt.text_file)
      const promptText = await fs.readFile(promptAbs, 'utf8')
      const blocks = blocksFromPrompt(promptMeta, promptText)
      if (blocks.length === 0) throw new Error('the current prompt has no sections to lay out')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) {
        return {
          ok: false,
          error: 'no Python with Pillow + a CJK font was found. Install Pillow or set pythonPath. Tried: ' + python.failures.join(' | '),
        }
      }

      const paths = cardPaths(runDir, mode, version)
      const spec = buildCardSpec({
        runId,
        mode,
        version,
        promptSha: manifest.prompt.text_sha256,
        blocks,
        font: typeof args.font === 'string' && args.font.trim() ? args.font.trim() : undefined,
      })
      const rendered = await runEngine(python.python, CARD_SCRIPT, {
        args: ['--out', paths.png],
        input: spec,
        timeoutMs: 90000,
        signal: exec.signal,
      })
      const cardSha = await sha256File(paths.png)
      const cardFile = toStoredPath(repoRoot, paths.png)
      const record = {
        mode,
        version,
        prompt_file: manifest.prompt.text_file,
        prompt_sha256: manifest.prompt.text_sha256,
        card_file: cardFile,
        card_sha256: cardSha,
        card_width: rendered.width,
        card_height: rendered.height,
        card_bytes: rendered.bytes,
        body_font_px: rendered.body_font_px,
        font: rendered.font,
        renderer_version: CARD_RENDERER_VERSION,
        rendered_at: nowIso(),
        note: 'Text-only review card with pixel-width wrapping and no omitted characters; not reconstruction input.',
      }
      await writeJson(paths.json, { run_id: runId, ...record })

      const latest = await loadManifest(runsRoot, runId)
      latest.prompt_card = record
      latest.prompt_card_candidates = { ...(latest.prompt_card_candidates ?? {}), [mode]: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        mode,
        version,
        card_file: cardFile,
        card_sha256: cardSha,
        prompt_sha256: record.prompt_sha256,
        width: rendered.width,
        height: rendered.height,
        bytes: rendered.bytes,
        body_font_px: rendered.body_font_px,
        font: path.basename(rendered.font),
        renderer_version: CARD_RENDERER_VERSION,
      }
    },
  })
}
