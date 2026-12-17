// The build consumes a closed set of resources. Never import code from a prior install.
import {createHash} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {desktop} from './client-files.mjs'

async function packageSource() {
  // Transitional bootstrap for developers with the old exact dependency installed.
  const {root,verifyCore}=await import('image2project-core/integrity')
  const verified=new Set(await verifyCore(desktop.core))
  const {reviewRuntime}=await import(pathToFileURL(path.join(root,'src/industrial/product/studio.js')))
  const viewer=Buffer.from(JSON.stringify(await reviewRuntime()))
  return async name=>{
    if(name==='kernel/viewer.json')return viewer
    const source=name==='catalog.json'?'i2p_math/knowledge/catalog.json':name.replace(/^kernel\//,'')
    const relative='engine/domain/src/'+source
    if(!verified.has(relative))throw Error('Unverified compatibility input: '+name)
    return fs.readFile(path.join(root,relative))
  }
}

export async function compatibilityResources(source=process.env.I2P_COMPAT_SCRIPTS){
  if(source && !path.isAbsolute(source))throw Error('I2P_COMPAT_SCRIPTS must be an absolute directory')
  const read=source?async name=>{
    const file=path.join(source,name)
    if(!(await fs.lstat(file)).isFile())throw Error('Invalid compatibility input: '+name)
    return fs.readFile(file)
  }:await packageSource()
  const files=new Map()
  const inputs=Object.entries(desktop.files).map(([name,pin])=>['kernel/'+name,pin])
  for(const [name,pin] of [...inputs,...Object.entries(desktop.resources)]){
    if(!/^[a-zA-Z0-9_/-]+\.(py|json)$/.test(name))throw Error('Invalid compatibility path')
    const bytes=await read(name)
    if(createHash('sha256').update(bytes).digest('hex')!==pin)throw Error('Compatibility digest mismatch: '+name)
    files.set(name,bytes)
  }
  return async target=>{
    for(const [name,data] of files){
      const file=path.join(target,name)
      await fs.mkdir(path.dirname(file),{recursive:true})
      await fs.writeFile(file,data,{flag:'wx'})
    }
  }
}
