import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const TEXT = (value) => [{ type: 'text', text: value }]
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const CARD_SCRIPT = path.join(HERE, '..', 'engine', 'card.py')
export const SHEET_SCRIPT = path.join(HERE, '..', 'engine', 'sheet.py')
export const DRAWING_SCRIPT = path.join(HERE, '..', 'engine', 'drawing.py')
export const MASK_SCRIPT = path.join(HERE, '..', 'engine', 'mask.py')
export const CROP_SCRIPT = path.join(HERE, '..', 'engine', 'crop.py')
export const PATTERN_SCRIPT = path.join(HERE, '..', 'engine', 'pattern.py')
export const SHEET_PDF_SCRIPT = path.join(HERE, '..', 'engine', 'sheetpdf.py')
export const ASSEMBLY_SCRIPT = path.join(HERE, '..', 'engine', 'assembly.py')
export const VIEWER_ASSET_DIR = path.join(HERE, '..', 'assets', 'three')
export function summarize(lines) {
  return lines.filter((line) => line !== undefined && line !== null && line !== '').join('\n')
}
export function checkedVariant(value) {
  const variant = String(value || 'A')
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(variant)) throw new Error('invalid model variant')
  return variant
}
