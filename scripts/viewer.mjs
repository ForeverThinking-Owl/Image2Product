// Build only the browser assets required for an offline review page.
import {readFile, writeFile} from 'node:fs/promises'
import {basename, join} from 'node:path'
import {createHash} from 'node:crypto'
import {desktop} from './client-files.mjs'

export async function viewerResource() {
  const assets = {}
  for (const file of ['build/three.core.js','build/three.module.js','examples/jsm/controls/OrbitControls.js']) {
    assets[basename(file)] = await readFile(new URL('../node_modules/three/'+file, import.meta.url),'base64')
  }
  const viewer = JSON.stringify({assets})
  if (createHash('sha256').update(viewer).digest('hex') !== desktop.resources['viewer.json'])
    throw Error('Unexpected Three.js assets')
  return target => writeFile(join(target,'viewer.json'),viewer,{flag:'wx'})
}
