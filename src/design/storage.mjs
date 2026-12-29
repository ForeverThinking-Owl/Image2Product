import { homedir } from 'node:os'
import { join, isAbsolute, resolve, parse } from 'node:path'
import { mkdir, lstat, readdir, readFile, writeFile } from 'node:fs/promises'

// The V2 layout is unchanged. Keep existing stores readable in place.
const current='Imagine2Product'
const previous='Image2Product'
const metadata=name=>'.'+name.toLowerCase()
const marker=name=>metadata(name)+'-v2'
const signature=name=>name+'/2\n'

export function localPaths(env) {
  const home=env.I2P_HOME || join(homedir(),current)
  const runs=env.I2P_RUNS_ROOT || join(home,'Projects-v2')
  if (![home,runs].every(p=>isAbsolute(p)&&resolve(p)!==parse(resolve(p)).root)) throw Error('ABSOLUTE_STORAGE_PATH_REQUIRED')
  return {home,runs:resolve(runs)}
}

export async function checkStore(root) {
  for (const name of [current,previous]) {
    const file=join(root,marker(name))
    const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
    if (!info) continue
    const expected=signature(name)
    if (!info.isFile() || info.nlink!==1 || info.size!==expected.length ||
        (await readFile(file,'utf8'))!==expected) throw Error('INVALID_PROJECT_STORE')
    return metadata(name)
  }
  throw Error('INVALID_PROJECT_STORE')
}

export async function prepareWorkspace({runs}) {
  await mkdir(runs,{recursive:true,mode:0o700})
  if (!(await lstat(runs)).isDirectory()) throw Error('INVALID_PROJECT_STORE')
  if (!(await readdir(runs)).length) {
    try { await writeFile(join(runs,marker(current)),signature(current),{flag:'wx',mode:0o600}) }
    catch(e){ if(e.code!=='EEXIST')throw e }
  }
  await checkStore(runs)
}
