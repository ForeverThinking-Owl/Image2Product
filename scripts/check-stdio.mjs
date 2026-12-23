import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {mkdtemp,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const home=await mkdtemp(join(tmpdir(),'i2p-stdio-'))
const cli=fileURLToPath(new URL('../dist/image2product-plugin/skills/image2product/scripts/image2product.mjs',import.meta.url))
const child=spawn(process.execPath,['--permission','--allow-worker','--allow-fs-read=*','--allow-fs-write='+home,'--no-warnings',cli,'mcp'],{
  windowsHide:true,stdio:['pipe','pipe','inherit'],cwd:home,
  env:{SystemRoot:process.env.SystemRoot,PATH:'',HOME:home,USERPROFILE:home,I2P_HOME:home,I2P_OFFLINE:'1',
    I2P_LOCAL_WEB:'0',I2P_PYTHON:'no-interpreter-available',I2P_CAD_PYTHON:'no-interpreter-available'}
})
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
const timeout=setTimeout(()=>child.kill(),30000)
async function rpc(id,method,params={}){
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
  if(!id)return
  const {value}=await lines.next()
  assert.ok(value,'MCP process closed')
  const reply=JSON.parse(value)
  assert.equal(reply.id,id)
  assert.ok(!reply.error,JSON.stringify(reply.error))
  return reply.result
}
try{
  const init=await rpc(1,'initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'local-check',version:'1'},capabilities:{}})
  await rpc(undefined,'notifications/initialized')
  const tools=(await rpc(2,'tools/list')).tools.map(t=>t.name)
  const call=async(id,name,args)=>JSON.parse((await rpc(id,'tools/call',{name,arguments:args})).content[0].text)
  const catalog=await call(3,'i2p_discover',{})
  assert.equal(catalog.count,36)
  const result=await call(4,'i2p_compute',{method:'geometry.centered_row',inputs:{count:3,pitch_mm:30,span_mm:100}})
  assert.deepEqual(result.receipt.result.positions_mm,[20,50,80])
  const start={brief:'Synthetic board',request_id:'start'}
  const project=await call(5,'i2p_project_start',start)
  assert.equal(project.ok,true,project.error)
  const repeat=await call(6,'i2p_project_start',start)
  assert.equal(repeat.project_id,project.project_id)
  const conflict=await call(7,'i2p_project_start',{...start,brief:'Changed request'})
  assert.equal(conflict.error,'REQUEST_ID_CONFLICT')
  const resume=await call(8,'i2p_project_continue',{project_id:project.project_id,reply:'history'})
  assert.deepEqual(resume.history,[])
  const env=await call(9,'i2p_project_continue',{project_id:'environment'})
  assert.equal(env.ok,true)
  assert.equal(env.calculation.native_methods.length+env.calculation.pending_native.length,36)
  const help=await call(10,'i2p_project_continue',{project_id:'environment',reply:'input rebuild'})
  assert(help.schema.properties.protected)
  const created=await readdir(home,{recursive:true})
  assert.ok(!created.some(f=>/\.html$|\.step$|\.pdf$/i.test(f)))
  console.log(JSON.stringify({host:'Node stdio',version:init.serverInfo.version,tools,methods:catalog.count,
    native:env.calculation.native_methods.length,revision:resume.revision,idempotency:true,childProcessPermission:false,workspaceCreated:false,receipt:result.receipt}))
}finally{
  clearTimeout(timeout)
  child.stdin.end()
  child.kill()
}
