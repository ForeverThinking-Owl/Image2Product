#!/usr/bin/env node
import {readFile,realpath,mkdir,symlink,lstat,unlink} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {createRequire} from 'node:module'

const root=fileURLToPath(new URL('../../', import.meta.url))
const read=path=>readFile(join(root,path),'utf8')
const require=createRequire(import.meta.url)
const print=value=>process.stdout.write(JSON.stringify(value)+'\n')

async function linkSkill(dir,remove){
  if (!dir) throw Error('HOST_SKILLS_DIRECTORY_REQUIRED')
  const target=join(resolve(dir),'image2product')
  const source=await realpath(join(root,'skills','image2product'))
  const entry=await lstat(target).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(entry){
    if(!entry.isSymbolicLink() || await realpath(target)!==source) throw Error('EXISTING_SKILL_PROTECTED')
    if(remove) await unlink(target)
  } else if(!remove) {
    await mkdir(resolve(dir),{recursive:true})
    await symlink(source,target,process.platform==='win32'?'junction':'dir')
  }
  return {ok:true,source,target,linked:!remove}
}

async function main([action,name,data]){
  const pkg=JSON.parse(await read('package.json'))
  const version=(await read('VERSION')).trim()
  if(version!==pkg.version) throw Error('VERSION_MISMATCH')
  if(['version','--version','-v'].includes(action)) return print({version})
  if(Number(process.versions.node.split('.')[0])<24) throw Error('NODE_24_REQUIRED')
  if(action==='link-skill'||action==='unlink-skill') return print(await linkSkill(name,action==='unlink-skill'))
  if(action==='diagnose'){
    const available=key=>{try{require.resolve(key);return true}catch{return false}}
    return print({version,node:process.version,occt:available('replicad-opencascadejs'),
      optional:Object.fromEntries(Object.keys(pkg.optionalDependencies).map(k=>[k,available(k)]))})
  }
  const {createSession,serveAiNativeMcp,buildMcpToolDefinitions}=await import('./mcp-server.mjs')
  if(action==='mcp') return serveAiNativeMcp()
  if(action==='tools') return print(buildMcpToolDefinitions())
  if(action!=='call'||!name) throw Error('Expected version | diagnose | tools | call TOOL [JSON] | mcp | link-skill DIR | unlink-skill DIR')
  let json=data ?? ''
  if(data===undefined && !process.stdin.isTTY){
    process.stdin.setEncoding('utf8')
    for await(const chunk of process.stdin) json+=chunk
  }
  const session=await createSession()
  let keepAlive=false
  try{
    const result=await session.call(name,JSON.parse(json.trim()||'{}'))
    print(result)
    if(result?.ok===false)process.exitCode=1
    keepAlive=name==='open_living_workspace' && result.ok
  }finally{
    if(!keepAlive)await session.close()
  }
}

main(process.argv.slice(2)).catch(error=>{
  print({ok:false,error:error.message})
  process.exitCode=1
})
