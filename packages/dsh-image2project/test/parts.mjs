/**
 * The parts plan is the durable artefact, so its validator is worth testing
 * on its own: no Blender, no files, no network.
 * Run: node test/parts.mjs
 */
import { normalizeParts, validateParts } from '../src/parts.js'

let failures = 0
const check = (label, condition, extra) => {
  if (!condition) {
    failures += 1
    console.log('FAIL ' + label + (extra ? ' :: ' + extra : ''))
  } else {
    console.log('ok   ' + label)
  }
}

const base = {
  materials: { fur: { color: '#b8aed3', roughness: 0.9 }, pad: { color: '#e0a8b0' } },
  parts: [
    { name: 'head', primitive: 'ellipsoid', position: [0, 0, 0.5], size: [0.2, 0.2, 0.2], material: 'fur' },
    { name: 'ear', primitive: 'curve', material: 'fur', width: 0.05, points: [{ at: [0, 0, 0.6], radius: 1 }, { at: [0, 0, 0.9], radius: 0.3 }] },
  ],
}

check('a good plan validates', validateParts(base).length === 0, validateParts(base).join(' | '))
check('a duplicate name is refused', validateParts({ ...base, parts: [base.parts[0], base.parts[0]] }).some((e) => e.includes('duplicate')))
check('an unknown primitive is refused', validateParts({ ...base, parts: [{ ...base.parts[0], primitive: 'cone' }] }).some((e) => e.includes('primitive')))
check('a missing material is refused', validateParts({ ...base, parts: [{ ...base.parts[0], material: 'nope' }] }).some((e) => e.includes('material')))
check('a bad colour is refused', validateParts({ ...base, materials: { fur: { color: 'purple' } } }).some((e) => e.includes('color')))
check('a zero size is refused', validateParts({ ...base, parts: [{ ...base.parts[0], size: [0, 1, 1] }] }).some((e) => e.includes('size')))
check('a curve with one point is refused', validateParts({ ...base, parts: [{ ...base.parts[1], points: [{ at: [0, 0, 0] }] }] }).some((e) => e.includes('points')))
check('an unsafe name is refused', validateParts({ ...base, parts: [{ ...base.parts[0], name: 'Head Part' }] }).some((e) => e.includes('name')))
check('an empty plan is refused', validateParts({ ...base, parts: [] }).some((e) => e.includes('non-empty')))

const normalized = normalizeParts(base)
check('defaults are filled', normalized.parts[0].rotation.length === 3 && normalized.parts[1].flatten === 1)
check('surface defaults to skin', normalized.parts[0].surface === 'skin')
check('texture defaults to flat', normalized.texture === 'flat')
check('roughness defaults', normalized.materials.pad.roughness === 0.9)

console.log('\n' + (failures === 0 ? 'ALL PARTS CHECKS PASSED' : failures + ' PARTS CHECK FAILURE(S)'))
process.exit(failures === 0 ? 0 : 1)
