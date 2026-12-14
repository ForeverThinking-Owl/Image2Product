// A standalone distribution always uses its own Core. Source installs use the pinned package.
import {readFile, lstat} from 'node:fs/promises'
const lock = JSON.parse(await readFile(new URL('./core.lock.json',import.meta.url),'utf8'))
async function loadCore() {
  const bundled = await lstat(new URL('../runtime/',import.meta.url)).catch(e=>{
    if (e.code !== 'ENOENT') throw e
    return null
  })
  const entry = file=>new URL('../runtime/src/'+file+'.js',import.meta.url)
  const {verifyCore} = await import(bundled ? entry('integrity') : 'image2project-core/integrity')
  await verifyCore(lock)
  const core = await import(bundled ? entry('service') : 'image2project-core')
  if (core.protocol !== lock.protocol) throw Error('Unsupported Core protocol')
  return core
}

let pending
export async function createRuntime(options) {
  const core = await (pending ??= loadCore())
  const runtime = await core.createRuntime(options)
  if (runtime.version !== lock.version) throw Error('Incompatible Core version')
  return runtime
}

export function pluginEnv(env=process.env) {
  return {...env,I2P_PROJECT_ONLY:env.I2P_PROJECT_ONLY==='0'?'0':'1',I2P_PROJECT_GUIDED:'1'}
}
