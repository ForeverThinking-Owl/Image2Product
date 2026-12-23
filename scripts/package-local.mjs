// Create and verify private archives only. This command cannot upload or sign.
import {zipSync,unzipSync} from 'fflate'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const [, ,mode,verify]=process.argv
assert(['all','channels','installer'].includes(mode)&&(!verify||verify==='--verify'))
const build=JSON.parse(execFileSync(process.execPath,['scripts/build.mjs','--verify'],{windowsHide:true,encoding:'utf8'}))
const meta=JSON.parse(readFileSync('dist/BUILD.json'))
const out=join('build','private',process.platform+'-'+process.arch,build.manifest_sha256)
if(!verify)mkdirSync(out,{recursive:true})
const sha=x=>createHash('sha256').update(x).digest('hex')
const groups=new Map()
for(const [file,id] of Object.entries(meta.files)){
  const group=file.includes('/')?file.split('/')[0]:'installer'
  if(mode==='channels'&&group==='installer'||mode==='installer'&&group!=='installer')continue
  if(!groups.has(group))groups.set(group,{})
  groups.get(group)[file]=id
}
assert(groups.size)
for(const [name,entries] of groups){
  const path=join(out,name+'.zip')
  if(!verify&&!existsSync(path)){
    const data={}
    for(const file of Object.keys(entries))data[file]=[readFileSync(join('dist',file)),{mtime:new Date(2000,0,1),level:1}]
    writeFileSync(path,zipSync(data),{flag:'wx'})
  }
  const bytes=readFileSync(path),content=unzipSync(bytes)
  assert.deepEqual(Object.keys(content).sort(),Object.keys(entries).sort())
  for(const [key,b] of Object.entries(content))assert.equal(sha(b),entries[key],key)
  console.log(JSON.stringify({name,version:meta.version,sha256:sha(bytes),bytes:bytes.length,files:Object.keys(entries).length}))
}
