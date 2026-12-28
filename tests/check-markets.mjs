import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {build,output} from '../scripts/markets.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const run=fs.mkdtempSync(join(tmpdir(),'i2p test 独立-'))
const env={...process.env,I2P_HOME:join(run,'home'),I2P_MARKET_CACHE:join(run,'cache'),I2P_RUNS_ROOT:join(run,'designs'),I2P_OFFLINE:'1',NODE_PATH:''}
const report=[]
const manifest=build()
assert.deepEqual(build(),manifest)
for(const pkg of manifest.packages){
  const result={target:pkg.target,sha256:pkg.sha256}
  report.push(result)
  let server
  try{
    const archive=fs.readFileSync(join(output,pkg.file))
    assert.equal(hash(archive),pkg.sha256)
    const dir=join(run,pkg.target),entry=join(dir,pkg.prefix,'scripts/i2p.mjs')
    let n=0,skills=0
    while(archive.readUInt32LE(n)===0x04034b50){
      const nameSize=archive.readUInt16LE(n+26),size=archive.readUInt32LE(n+18)
      const name=archive.toString('utf8',n+30,n+30+nameSize)
      assert.match(name,/^[a-zA-Z0-9_./-]+$/)
      assert(!name.startsWith('/')&&!name.includes('..')&&name.startsWith(pkg.prefix))
      if(name.endsWith('SKILL.md'))skills++
      const path=join(dir,name)
      fs.mkdirSync(dirname(path),{recursive:true})
      n+=30+nameSize
      fs.writeFileSync(path,archive.subarray(n,n+size),{flag:'wx',mode:0o444})
      n+=size
    }
    assert.equal(skills,1)
    assert.equal(archive.readUInt32LE(n),0x02014b50)
    for(const folder of fs.readdirSync(dir,{recursive:true}).reverse().map(f=>join(dir,f)).concat(dir))
      if(fs.statSync(folder).isDirectory())fs.chmodSync(folder,0o555)
    function cli(args,input={},expected=0){
      const p=spawnSync(process.execPath,[entry,...args],{env,cwd:run,input:JSON.stringify(input),encoding:'utf8',timeout:200000,windowsHide:true})
      assert.equal(p.status,expected,(p.stderr||p.stdout||String(p.error)).slice(-320))
      return JSON.parse(p.stdout)
    }
    assert.equal(cli(['version']).core,manifest.core)
    assert.equal(cli(['diagnose']).target,pkg.target)
    assert.equal(cli(['install','core'],{},1).error,'EXPLICIT_INSTALL_PERMISSION_REQUIRED')
    if(pkg===manifest.packages[0]){
      const cold={...env,npm_config_cache:join(run,'empty-npm-cache'),npm_config_offline:'true'}
      const denied=spawnSync(process.execPath,[entry,'install','core','--allow-install'],{env:cold,cwd:run,encoding:'utf8',windowsHide:true})
      assert.equal(denied.status,1)
      assert.match(denied.stdout,/LOCKED_INSTALL_FAILED/)
      result.emptyOffline='blocked'
      const concurrent=()=>new Promise((ok,fail)=>{
        const c=spawn(process.execPath,[entry,'install','core','--allow-install'],{env,cwd:run,windowsHide:true})
        c.on('exit',s=>s?fail(Error('Concurrent setup '+s)):ok())
      })
      await Promise.all([concurrent(),concurrent()])
      result.core=cli(['diagnose','--verify']).pdf.status
      assert.equal(result.core,'UNAVAILABLE')
    }
    cli(['install','full','--allow-install'])
    env.npm_config_offline='true'
    const d=cli(['diagnose','--verify'])
    assert(d.skill&&d.occt&&d.pdf==='LIBRARY_READBACK_PASS')
    assert(Math.abs(d.step.volume_mm3-1000)<.001)
    result.verify=[d.step.volume_mm3,d.pdf]
    assert(cli(['tools']).length>0)
    const call=(tool,data)=>cli(['call',tool],data)
    assert(call('inspect_product_capabilities',{}).ok)
    const {project_id}=call('start_product',{brief:'Isolated export fixture'})
    const target={project_id,candidate_id:'probe'}
    call('create_candidate',{...target,request_id:randomUUID(),label:'A',parameters:{parts_spec:[{id:'A',shape:'box',size_mm:[10,10,10]}]}})
    call('construct_geometry',{...target,request_id:randomUUID()})
    server=spawn(process.execPath,[entry,'call','open_living_workspace'],{env,cwd:run,windowsHide:true})
    const lines=createInterface({input:server.stdout})
    server.stdin.end(JSON.stringify({project_id}))
    const line=(await lines[Symbol.asyncIterator]().next()).value
    const url=new URL(JSON.parse(line).workspace_url)
    const post=async(name,args={})=>{
      const res=await fetch(new URL(name,url),{method:'POST',headers:{origin:url.origin,'content-type':'application/json'},body:JSON.stringify({...target,...args})})
      const obj=await res.json()
      assert(obj.ok,obj.error||name)
      return obj
    }
    const mesh=await post('mesh',{live_draft:true})
    assert(mesh.meshes.A)
    const guard={expected_revision:mesh.revision,expected_revision_sha256:mesh.revision_sha256,expected_draft_seq:mesh.draft_seq,expected_draft_digest:mesh.draft_digest}
    const {decision_id,preview_sha256}=await post('preview-draft',guard)
    // This server is spawned solely for the empty test store created above.
    const {commit}=await post('commit-draft',{...guard,decision_id,preview_sha256,confirmed:true})
    const pin=result.test_revision=commit.revision_sha256
    for(const ext of ['step','glb','pdf']){
      const response=await fetch(new URL('download/'+project_id+'/'+ext+'?revision='+pin,url))
      assert.equal(response.status,200,ext)
      const bytes=Buffer.from(await response.arrayBuffer())
      result[ext]={bytes:bytes.length,hash:hash(bytes)}
      if(ext==='glb'){
        assert.equal(bytes.readUInt32LE(8),bytes.length)
        const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
        assert(doc.meshes[0].primitives.length)
      }else assert(bytes.toString('ascii',0,12).startsWith(ext==='pdf'?'%PDF':'ISO-10303'))
    }
    assert.equal(server.exitCode,null)
    if(pkg===manifest.packages.at(-1)){
      const cache=join(env.I2P_MARKET_CACHE,manifest.core+'-'+process.platform+'-'+process.arch+'-'+process.versions.modules)
      const active=JSON.parse(fs.readFileSync(join(cache,'full.json'))).name
      fs.appendFileSync(join(cache,active,'node_modules/replicad-opencascadejs/package.json'),' ')
      assert.match(cli(['diagnose'],{},1).error,/CACHE_DAMAGED/)
      const asset=join(dirname(entry),'runtime/src/workspace/assets/ibl-brdf.f32')
      fs.chmodSync(asset,0o644);fs.appendFileSync(asset,'X')
      assert.match(cli(['version'],{},1).error,/CHECKSUM_FAILED/)
      result.corruption='blocked'
    }
    result.status='PASS'
  }catch(e){
    result.status='FAIL';result.error=e.message.replaceAll(run,'<temp>').replace(/http:\S+/g,'<url>').slice(0,350)
    process.exitCode=1
  }finally{server?.kill();console.log(JSON.stringify(result))}
}
fs.writeFileSync(join(output,'installation-tests.json'),JSON.stringify(report,null,2)+'\n')
for(const p of fs.readdirSync(run,{recursive:true}))if(p.split(/[\\/]/)[0]===p||manifest.packages.some(m=>p.startsWith(m.target)))fs.chmodSync(join(run,p),0o700)
fs.rmSync(run,{recursive:true,force:true,maxRetries:5,retryDelay:200})
