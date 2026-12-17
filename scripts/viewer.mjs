// Build only the browser assets required for an offline review page.
import {readFile, writeFile} from 'node:fs/promises'
import {basename, join} from 'node:path'
import {createHash} from 'node:crypto'
import {desktop} from './client-files.mjs'

export async function viewerResource() {
  const assets = {}
  for (const file of ['build/three.core.js','build/three.module.js','examples/jsm/loaders/GLTFLoader.js',
                      'examples/jsm/controls/OrbitControls.js','examples/jsm/utils/BufferGeometryUtils.js',
                      'examples/jsm/utils/SkeletonUtils.js']) {
    assets[basename(file)] = await readFile(new URL('../node_modules/three/'+file, import.meta.url),'base64')
  }
  const text = async name => (await readFile(new URL(name,import.meta.url),'utf8')).replaceAll('\r\n','\n')
  const viewer = JSON.stringify({assets,script:await text('studio.js'),style:await text('studio.css')})
  if (createHash('sha256').update(viewer).digest('hex') !== desktop.resources['viewer.json'])
    throw Error('Unexpected Three.js or studio assets')
  return target => writeFile(join(target,'viewer.json'),viewer,{flag:'wx'})
}
