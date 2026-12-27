// Keep product versions separate from the local calculation format.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const root=fileURLToPath(new URL('../',import.meta.url))
const {values:{set}}=parseArgs({options:{set:{type:'string'}}})
const read=file=>fs.readFile(file,'utf8')
const version=(await read(path.join(root,'VERSION'))).trim()
const {calculations}=JSON.parse(await read(path.join(root,'RELEASE.json')))
if(calculations.format!=='i2p-local-evidence/1' || calculations.mode!=='local')throw Error('Invalid evidence contract')
function parts(value) {
  if(!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/.test(value))throw Error('Invalid release version')
  const [base,tag]=value.split('-')
  const [channel='stable',number='0']=tag?.split('.')??[]
  return [...base.split('.').map(BigInt),['alpha','beta','rc','stable'].indexOf(channel),BigInt(number)]
}
const before=parts(version), after=parts(set??version)
if(set!==undefined){
  const index=before.findIndex((n,i)=>n!==after[i])
  if(index<0||before[index]>after[index])throw Error('Version must increase')
}
const changes=new Map()
async function plan(name,pattern,old=version,next=set) {
  const file=path.resolve(root,name)
  const original=await read(file)
  const text=changes.get(file)?.text??original
  const match=pattern.exec(text)
  if(!match||match[2]!==old)throw Error(name+' does not match '+old)
  changes.set(file,{original,text:text.replace(pattern,(_,prefix)=>prefix+(next??old))})
}
await plan('VERSION',/^()(\S+)/)
for(const file of ['package.json','RELEASE.json','plugin.json','.claude-plugin/plugin.json','qwen-extension.json','.codex-plugin/plugin.json',
  'platforms/dsh/package.json'])await plan(file,/("version":\s*")([^"]+)/)
const channel=v=>v.split('-')[1]?.split('.')[0]??'stable'
await plan('RELEASE.json',/("channel":\s*")([^"]+)/,channel(version),channel(set??version))
await plan('skills/image2product/scripts/runtime.mjs',/(export const pluginVersion=')([^']+)/)
await plan('package-lock.json',/("version":\s*")([^"]+)/)
await plan('package-lock.json',/(""\s*:\s*\{[^}]*?"version":\s*")([^"]+)/)
if(set){
  const written=[]
  try{
    for(const [file,{text}] of changes){
      written.push(file)
      await fs.writeFile(file,text)
    }
  }catch(error){
    for(const file of written.reverse())await fs.writeFile(file,changes.get(file).original)
    throw error
  }
}
console.log(JSON.stringify({version:set??version,checked:changes.size,calculations}))
