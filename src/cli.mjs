#!/usr/bin/env node
import {tmpdir} from 'node:os'
import {readFile,realpath,mkdir,symlink,lstat,unlink,mkdtemp,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {occt,optional,formats} from './delivery/availability.mjs'
import {access,constants} from 'node:fs/promises'

const root=fileURLToPath(new URL('../', import.meta.url))
const read=path=>readFile(join(root,path),'utf8')
const print=value=>process.stdout.write(JSON.stringify(value)+'\n')

async function linkSkill(dir,remove){
  if (!dir) throw Error('HOST_SKILLS_DIRECTORY_REQUIRED')
  const target=join(resolve(dir),'imagine2product')
  const source=await realpath(join(root,'skills','imagine2product'))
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

export async function runCli([action,name,data],market){
  const report=value=>{
    if(market&&(value?.ok===false||process.exitCode)){
      process.stderr.write(JSON.stringify({...value,ok:false})+'\n')
      process.exitCode=1
    }else print(value)
  }
  const pkg=JSON.parse(await read('package.json'))
  const {version}=pkg
  if(['version','--version','-v'].includes(action)) return print({version})
  if(Number(process.versions.node.split('.')[0])<24) throw Error('NODE_24_REQUIRED')
  // Print a launch descriptor for any stdio client without mutating its configuration.
  if(action==='host')return (await import('./host/stdio.mjs')).hostCommand(name,data,version)
  if(action==='mcp-config')return print({command:process.execPath,args:[market?.entry??fileURLToPath(import.meta.url),'mcp']})
  if(action==='link-skill'||action==='unlink-skill') return print(await linkSkill(name,action==='unlink-skill'))
  if(action==='diagnose'){
    const result={version,node:process.version,entry:fileURLToPath(import.meta.url),
      source:market?.target==='portable'?'portable':market?'market':'source',mode:!occt?'missing':formats.includes('pdf')?'full':'core',
      formats,cache:market?'verified':'not_applicable',
      permissions:{entry_read:true,temporary_write:await access(tmpdir(),constants.W_OK).then(()=>true,()=>false),loopback:'NOT_TESTED',project_write:'NOT_TESTED'},
      skill:await read('skills/imagine2product/SKILL.md').then(s=>s.includes('name: imagine2product'),()=>false),
      occt,optional,tools:'NOT_TESTED',step:'NOT_TESTED',pdf:'NOT_TESTED'}
    if (name==='--verify') {
      const dir=await mkdtemp(join(tmpdir(),'i2p-verify-'))
      let session
      try {
        const {createSession}=await import('./agent/session.mjs')
        session=await createSession({env:{...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'Workspace','Projects'),I2P_OFFLINE:'1'}})
        const caps=await session.call('inspect_product_capabilities',{})
        if (!caps.ok) throw Error(caps.error)
        result.tools=session.list().length
        const {project_id}=await session.call('start_product',{brief:'Isolated CAD readback check'})
        const target={project_id,candidate_id:'probe'}
        await session.call('create_candidate',{...target,label:'Probe',request_id:'probe-create',
          parameters:{parts_spec:[{id:'solid',shape:'box',size_mm:[10,10,10]}]}})
        const built=await session.call('construct_geometry',{...target,request_id:'probe-build'})
        const check=await session.call('run_geometry_check',target)
        if (!check.ok || Math.abs(check.solids[0].volume_mm3-1000)>0.001) throw Error('STEP_READBACK_FAILED')
        result.step={status:check.status,sha256:check.step_sha256,volume_mm3:check.solids[0].volume_mm3,glb:built.geometry.glb_sha256}
      } catch (error) {
        result.error=error.message
        result.step='FAILED'
        process.exitCode=1
      } finally {
        await session?.close()
        await rm(dir,{recursive:true,force:true})
      }
      try {
        if (!Object.values(optional).every(Boolean)) throw Error('OPTIONAL_DEPENDENCIES_MISSING')
        const {PDFDocument}=await import('pdf-lib')
        const doc=await PDFDocument.create()
        doc.addPage()
        const {createCanvas}=await import('@napi-rs/canvas')
        createCanvas(1,1)
        await import('@pdf-lib/fontkit')
        const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
        const task=getDocument({data:await doc.save(),useSystemFonts:false})
        const pdf=await task.promise
        result.pdf=pdf.numPages===1?'LIBRARY_READBACK_PASS':'FAILED'
        await task.destroy()
      } catch(error) { result.pdf={status:'UNAVAILABLE',reason:error.message} }
    }
    return report({...result,...market})
  }
  const {createSession,buildMcpToolDefinitions}=await import('./agent/session.mjs')
  if(action==='mcp') return (await import('./agent/mcp.mjs')).serveAiNativeMcp()
  if(action==='tools') return print(buildMcpToolDefinitions())
  if(action!=='call'||!name) throw Error('Expected version | diagnose | tools | call TOOL [JSON] | host doctor/status/connect | mcp | mcp-config | link-skill DIR | unlink-skill DIR')
  let json=data ?? ''
  if(data===undefined && !process.stdin.isTTY){
    process.stdin.setEncoding('utf8')
    for await(const chunk of process.stdin) json+=chunk
  }
  const session=await createSession()
  let keepAlive=false
  try{
    const result=await session.call(name,JSON.parse(json.trim()||'{}'))
    report(result)
    if(result?.ok===false)process.exitCode=1
    keepAlive=name==='open_living_workspace' && result.ok
  }finally{
    if(!keepAlive)await session.close()
  }
}

if(process.argv[1]&&await realpath(process.argv[1])===fileURLToPath(import.meta.url))runCli(process.argv.slice(2)).catch(error=>{
  print({ok:false,error:error.message})
  process.exitCode=1
})
