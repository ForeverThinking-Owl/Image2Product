/**
 * Prompt Card: the review copy of the constraint prompt.
 *
 * The card exists so a human can read and keep the full prompt. It is not a
 * picture of the object, it is not a reconstruction input, and it never claims
 * to be one — the footer says so on the card itself.
 */
import path from 'node:path'
import { MODE_LABEL } from './prompt.js'

export const CARD_RENDERER_VERSION = 'card.py/1.1.0'

export const CARD_BRAND = 'Image2Project V1.0 / PROMPT CARD'
export const CARD_TITLE = 'Reconstruction constraint card'
export const CARD_FOOTER = [
  'Review copy - not reconstruction input or a 3D render',
]

/** Where the PNG and its sidecar live for one prompt version. */
export function cardPaths(runDir, mode, version) {
  const stem = 'prompt-card-' + String(mode).toLowerCase() + '-' + version
  const dir = path.join(runDir, 'prompt_card')
  return { png: path.join(dir, stem + '.png'), json: path.join(dir, stem + '.json') }
}

/**
 * Sections to lay out. Prefer the recorded blocks; fall back to parsing the
 * prompt text so a hand-edited prompt still renders.
 */
export function blocksFromPrompt(meta, text) {
  if (meta && Array.isArray(meta.blocks) && meta.blocks.length > 0) {
    return meta.blocks
      .filter((block) => block && typeof block === 'object')
      .map((block) => ({
        heading: String(block.heading ?? ''),
        lines: (block.lines ?? []).map((line) => String(line)).filter((line) => line),
      }))
      .filter((block) => block.heading || block.lines.length > 0)
  }
  const paragraphs = String(text ?? '')
    .split('\n\n')
    .map((part) => part.trim())
    .filter((part) => part)
  const blocks = []
  paragraphs.forEach((paragraph, index) => {
    const lines = paragraph.split('\n')
    const heading = lines[0]
    const body = lines.slice(1)
    // The first paragraph is the prompt title; the card header already shows it.
    if (index === 0 && body.length === 0) return
    blocks.push({ heading, lines: body })
  })
  return blocks
}

export function buildCardSpec({ runId, mode, version, promptSha, blocks, font }) {
  return {
    mode,
    font: font ?? undefined,
    brand: CARD_BRAND,
    title: CARD_TITLE,
    badge: mode + ' · ' + (MODE_LABEL[mode] ?? '') + ' · ' + version,
    meta_line: 'RUN ' + runId + '   |   PROMPT SHA256 ' + String(promptSha).slice(0, 16) + '   |   PROMPT ' + version,
    blocks,
    footer: [
      CARD_FOOTER[0],
      'prompt ' + String(promptSha).slice(0, 20) + '   |   renderer ' + CARD_RENDERER_VERSION,
    ],
  }
}
