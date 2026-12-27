import { homedir } from 'node:os'
import { join, isAbsolute, resolve, parse } from 'node:path'
import { mkdir, lstat, readdir, readFile, writeFile } from 'node:fs/promises'

const marker='.image2product-v2'
const signature='Image2Product/2\n'

export function localPaths(env) {
  const home=env.I2P_HOME || join(homedir(),'Image2Product')
  const runs=env.I2P_RUNS_ROOT || join(home,'Projects-v2')
  if (![home,runs].every(p=>isAbsolute(p)&&resolve(p)!==parse(resolve(p)).root)) throw Error('ABSOLUTE_STORAGE_PATH_REQUIRED')
  return {home,runs:resolve(runs)}
}

export async function checkStore(root) {
  const file=join(root,marker)
  const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
  if (!info?.isFile() || info.nlink!==1 || info.size!==signature.length ||
      (await readFile(file,'utf8'))!==signature) throw Error('INVALID_PROJECT_STORE')
}

export async function prepareWorkspace({runs}) {
  await mkdir(runs,{recursive:true,mode:0o700})
  if (!(await lstat(runs)).isDirectory()) throw Error('INVALID_PROJECT_STORE')
  if (!(await readdir(runs)).length) {
    try { await writeFile(join(runs,marker),signature,{flag:'wx',mode:0o600}) }
    catch(e){ if(e.code!=='EEXIST')throw e }
  }
  await checkStore(runs)
}
