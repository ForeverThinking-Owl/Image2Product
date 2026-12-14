// Assemble an offline installer from the two verified build trees. Never fetch or publish.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {verifyCore} from 'image2project-core/integrity'

const dist=fileURLToPath(new URL('../dist/',import.meta.url))
const version=(await fs.readFile(new URL('../VERSION',import.meta.url),'utf8')).trim()
const lock=JSON.parse(await fs.readFile(new URL('../skills/image2project/scripts/core.lock.json',import.meta.url)))
const files={},blobs={}
async function collect(dir,relative){
  for (const item of await fs.readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,item.name),name=relative+'/'+item.name
    if(item.isDirectory())await collect(file,name)
    else if(item.isFile()){
      const bytes=await fs.readFile(file)
      const id=createHash('sha256').update(bytes).digest('hex')
      files[name]=id
      blobs[id]=bytes.toString('base64')
    }else throw Error('Unexpected package entry')
  }
}
for (const name of ['image2project-plugin','dsh-image2project']){
  const folder=path.join(dist,name)
  await verifyCore(lock,name==='image2project-plugin'?path.join(folder,'skills/image2project/runtime'):folder)
  if(JSON.parse(await fs.readFile(path.join(folder,'package.json'))).version!==version)throw Error('Rebuild the packages')
  await collect(folder,name)
}
const payload=JSON.stringify({version,files,blobs})
const installer=await fs.readFile(new URL('./install-local.mjs',import.meta.url),'utf8')
await fs.writeFile(path.join(dist,'Image2Project-G44.mjs'),installer.replace('/*BUNDLE*/null',()=>payload))
