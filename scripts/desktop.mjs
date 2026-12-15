// Assemble an offline installer from the two verified build trees. Never fetch or publish.
import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {clientDigest} from '../skills/image2project/scripts/client-digest.mjs'
import {installation} from '../skills/image2project/scripts/local.mjs'
import {clientFiles} from './client-files.mjs'

export const installerName='Image2Project-G44.mjs'
export async function desktopSource(dist) {
  const version=(await fs.readFile(new URL('../VERSION',import.meta.url),'utf8')).trim()
  const lock=JSON.parse(await fs.readFile(new URL('../skills/image2project/scripts/core.lock.json',import.meta.url)))
  const files={},blobs={}
  for (const name of ['image2project-plugin','dsh-image2project']){
    const folder=path.join(dist,name)
    const entries=await clientFiles(folder,lock)
    if(JSON.parse(await fs.readFile(path.join(folder,'package.json'))).version!==version)throw Error('Rebuild the packages')
    for (const entry of entries) {
      const bytes=await fs.readFile(path.join(folder,entry))
      const id=createHash('sha256').update(bytes).digest('hex')
      files[name+'/'+entry]=id
      blobs[id]=bytes.toString('base64')
    }
  }
  const client=await clientDigest(path.join(dist,'image2project-plugin/skills/image2project/scripts'))
  const payload=JSON.stringify({version,files,blobs,client})
  const installer=await fs.readFile(new URL('./install-local.mjs',import.meta.url),'utf8')
  const hosts=await fs.readFile(new URL('./agent-install.mjs',import.meta.url),'utf8')
  const connector=await fs.readFile(new URL('./connect.py',import.meta.url),'utf8')
  return installer.replace('/*INSTALLATION*/null',()=>installation.toString())
    .replace('/*HOSTS*/',()=>hosts.replace('/*CONNECT*/null',()=>JSON.stringify(connector)))
    .replace('/*BUNDLE*/null',()=>payload)
}
