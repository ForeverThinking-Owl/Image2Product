import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {build,output} from '../scripts/markets.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const report=[]
function writeSelfTest(r){
  const passed=r.status==='PASS'
  const lines=[
    '# Image2Product · '+r.target+' 技能自测报告（待补客户端证据）',
    '## 1. 基本信息',
    '技能 image2product · '+r.version+' · '+r.tested_at+' · ZIP SHA-256 '+r.sha256,
    '## 2. 环境与前置条件',
    r.platform+' '+r.arch+' · Node.js '+r.node+' · 独立临时目录与 npm 缓存。允许在隔离夹具安装锁定依赖、使用本机端口，无用户账号或生产授权。',
    '## 3. 本地脚本实测',
    '运行 npm run check:markets，逐包解压后从包内 scripts/i2p.mjs 执行。结果 '+r.status+'，耗时 '+r.duration_ms+' ms。详见 installation-tests.json。',
    ...(passed?[
      '正向一 · install full 首装后禁用 npm 联网并切换至空下载缓存，重启复用成功。diagnose --verify 实测 STEP 体积 '+r.verify[0]+' mm³（预期 1000），PDF 为 '+r.verify[1]+'。',
      '正向二 · 创建 10 mm 立方体并打开工作区，同一选区请求发送两次，收件箱仅一条。事件流确认 '+r.sync.status+'，颜色 '+r.sync.cmf+'，网格未变化。测试版本 '+r.test_revision+' 的 STEP、GLB、PDF 分别为 '+[r.step,r.glb,r.pdf].map(f=>f.bytes).join('、')+' 字节。GLB 颜色与粗糙度读回一致。',
      '异常 · 缺少安装许可、未知工具、资源缺失、正文或版本被改动均被阻止，stderr 返回 JSON，退出码 1。换行转换、BOM 和等值字段重排通过。'
    ]:['失败记录见 installation-tests.json，未完成项不作通过判定。']),
    '## 4. 客户端对话与结论',
    '未由上述脚本验证。需记录客户端版本、账号权限与日期，附每次完整输入、调用和输出的脱敏截图。',
    '待测 ① “根据参考图创建可编辑的三维模型，列出估算值。” 应自动发现技能、读取资源、生成可见草稿。',
    '待测 ② “把选中部件改成蓝色。” 应保留几何并同步外观。未选中时应先澄清。',
    '待测 ③ “请把照片背景裁掉。” 应避免启动建模。核对实际结果后再签署自测声明。'
  ]
  fs.writeFileSync(join(output,r.target+'-self-test.md'),lines.join('\n\n')+'\n')
}
const manifest=build()
assert.deepEqual(build(),manifest)
for(const pkg of manifest.packages){
  const run=fs.mkdtempSync(join(tmpdir(),'i2p test 独立-'+pkg.target+'-'))
  const env={...process.env,I2P_HOME:join(run,'home'),I2P_MARKET_CACHE:join(run,'cache'),I2P_RUNS_ROOT:join(run,'designs'),
    npm_config_cache:join(run,'npm'),npm_config_offline:'false',I2P_OFFLINE:'1',NODE_PATH:''}
  const result={tested_at:new Date().toISOString(),target:pkg.target,version:manifest.version,sha256:pkg.sha256,core_sha256:manifest.core,
    cache_run:hash(run).slice(0,16),platform:process.platform,arch:process.arch,node:process.version}
  const started=Date.now()
  report.push(result)
  let server
  try{
    assert(!fs.existsSync(env.I2P_MARKET_CACHE)&&!fs.existsSync(env.npm_config_cache))
    result.empty_caches=true
    assert.equal(pkg.prefix,pkg.target==='skillhub'?'':'image2product/')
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
      if(pkg.target==='skillhub')assert.deepEqual(fs.readFileSync(join(output,'skillhub/image2product',name)),archive.subarray(n,n+size))
      fs.writeFileSync(path,archive.subarray(n,n+size),{flag:'wx',mode:0o444})
      n+=size
    }
    assert.equal(skills,1)
    assert.equal(archive.readUInt32LE(n),0x02014b50)
    function cli(args,input={},expected=0,environment=env){
      const p=spawnSync(process.execPath,[entry,...args],{env:environment,cwd:run,input:JSON.stringify(input),encoding:'utf8',timeout:200000,windowsHide:true})
      assert.equal(p.status,expected,(p.stderr||p.stdout||String(p.error)).slice(-320))
      if(expected!==0){
        assert.equal(p.stdout,'')
        const err=JSON.parse(p.stderr)
        assert.equal(err.ok,false);assert.equal(typeof err.error,'string')
        return err
      }
      return JSON.parse(p.stdout)
    }
    const skill=join(dir,pkg.prefix,'SKILL.md'),original=fs.readFileSync(skill,'utf8')
    assert(original.startsWith('---\n'+pkg.header+'\n---\n'))
    assert(!original.includes('../../README.md')&&!original.includes('node src/cli.mjs'))
    if(pkg.target==='skillhub')assert.match(original,/^slug: image2product$/m)
    assert.equal(cli(['version']).core,manifest.core)
    const replace=(path,content)=>{
      fs.chmodSync(path,0o644);fs.writeFileSync(path,content);fs.chmodSync(path,0o444)
    }
    const reordered=pkg.header.split('\n').reverse().join('\n').replace('name: image2product','name: "image2product"')
    replace(skill,'\ufeff'+original.replace(pkg.header,reordered).replaceAll('\n','\r\n'))
    assert.equal(cli(['version']).version,manifest.version)
    const folded=original.replace('Build editable','Build\n  editable').replace('tags: [cad, design, prototyping]','tags:\n- cad\n- design\n- prototyping')
    replace(skill,folded)
    assert.equal(cli(['version']).core,manifest.core)
    for(const [input,code] of [[folded.replace('editable','altered'),'SKILL_METADATA_CHANGED'],
      [original.replace('version: '+manifest.version,'version: 0.0.1'),'SKILL_METADATA_CHANGED'],
      [original.replace('name: image2product','name: image2product\nname: shadow'),'INVALID_SKILL_FIELD'],
      [original+'\nChanged instructions','CHECKSUM_FAILED']]){
      replace(skill,input);assert(cli(['version'],{},1).error.startsWith(code))
    }
    replace(skill,original)
    const asset=join(dirname(entry),'runtime/src/workspace/assets/ibl-brdf.f32')
    const data=fs.readFileSync(asset)
    fs.renameSync(asset,asset+'.missing')
    assert.match(cli(['version'],{},1).error,/INVALID_RESOURCE/)
    fs.renameSync(asset+'.missing',asset)
    replace(asset,Buffer.concat([data,Buffer.from('X')]))
    assert.match(cli(['version'],{},1).error,/CHECKSUM_FAILED/)
    replace(asset,data)
    const src=join(dirname(entry),'runtime/src/cli.mjs')
    const originalSource=fs.readFileSync(src,'utf8')
    replace(src,originalSource.replaceAll('\n','\r\n'))
    assert.equal(cli(['version']).core,manifest.core)
    replace(src,originalSource+'// changed\n')
    assert.match(cli(['version'],{},1).error,/CHECKSUM_FAILED/)
    replace(src,originalSource)
    result.integrity={yaml_wrapping:'PASS',changed_text:'BLOCKED',crlf_bom_reordered_header:'PASS',crlf_script:'PASS',changed_version:'BLOCKED',duplicate_key:'BLOCKED',
      altered_body:'BLOCKED',missing_resource:'BLOCKED',binary_tamper:'BLOCKED',code_tamper:'BLOCKED'}
    for(const folder of fs.readdirSync(dir,{recursive:true}).reverse().map(f=>join(dir,f)).concat(dir))
      if(fs.statSync(folder).isDirectory())fs.chmodSync(folder,0o555)
    assert.equal(cli(['diagnose']).target,pkg.target)
    assert.equal(cli(['install','core'],{},1).error,'EXPLICIT_INSTALL_PERMISSION_REQUIRED')
    if(pkg===manifest.packages[0]){
      const cold={...env,I2P_MARKET_CACHE:join(run,'empty-runtime'),npm_config_cache:join(run,'empty-npm-cache'),npm_config_offline:'true'}
      const denied=spawnSync(process.execPath,[entry,'install','core','--allow-install'],{env:cold,cwd:run,encoding:'utf8',windowsHide:true})
      assert.equal(denied.status,1)
      assert.equal(denied.stdout,'')
      assert.match(JSON.parse(denied.stderr).error,/LOCKED_INSTALL_FAILED/)
      const probe={...env,I2P_MARKET_CACHE:join(run,'probe-runtime'),npm_config_cache:join(run,'probe-npm')}
      result.emptyOffline='blocked'
      const concurrent=()=>new Promise((ok,fail)=>{
        const c=spawn(process.execPath,[entry,'install','core','--allow-install'],{env:probe,cwd:run,windowsHide:true})
        c.on('exit',s=>s?fail(Error('Concurrent setup '+s)):ok())
      })
      await Promise.all([concurrent(),concurrent()])
      result.core=cli(['diagnose','--verify'],{},0,probe).pdf.status
      assert.equal(result.core,'UNAVAILABLE')
    }
    assert(!fs.existsSync(env.I2P_MARKET_CACHE)&&!fs.existsSync(env.npm_config_cache))
    const install=cli(['install','full','--allow-install'])
    assert.equal(install.reused,false)
    result.cold_install=install.installed
    env.npm_config_offline='true'
    env.npm_config_cache=join(run,'offline-empty')
    assert.equal(cli(['install','full','--allow-install']).reused,true)
    result.offline_restart='PASS'
    assert.match(cli(['call','unknown_command'],{},1).error,/UNKNOWN|NOT_FOUND|UNSUPPORTED/i)
    result.error_channel='stderr JSON, exit 1'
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
    // Synchronous CLI subprocesses can outlive the server's idle HTTP socket.
    const post=async(name,args={})=>{
      const res=await fetch(new URL(name,url),{method:'POST',headers:{connection:'close',origin:url.origin,'content-type':'application/json'},body:JSON.stringify({...target,...args})})
      const obj=await res.json()
      assert(obj.ok,obj.error||name)
      return obj
    }
    const state=await post('state')
    const stream=await fetch(new URL('events?'+state.subscription,url),{headers:{origin:url.origin},signal:AbortSignal.timeout(60000)})
    assert.equal(stream.status,200)
    async function* eventLines(){
      let pending=''
      for await(const chunk of stream.body.pipeThrough(new TextDecoderStream())){
        const rows=(pending+chunk).split('\n')
        pending=rows.pop()
        yield* rows
      }
    }
    const linesIn=eventLines()
    async function nextChange(){
      for(;;){
        const {done,value}=await linesIn.next()
        assert(!done)
        if(value.startsWith('data: ')){
          const event=JSON.parse(value.slice(6))
          assert.equal(event.project_id,project_id)
          if(event.type==='changed')return event
        }
      }
    }
    const initial=await nextChange()
    const request_id=randomUUID(),owner=randomUUID()
    const ctx={...target,scope:'part',part_id:'A',revision:0,revision_sha256:'',draft_seq:state.draft_seq,draft_digest:state.draft_digest}
    const message={request_id,message:'Change selected finish',selection_context:ctx}
    await post('chat',message);await post('chat',message)
    assert((await nextChange()).seq>initial.seq)
    const inbox=call('get_product_state',{project_id,detail_level:'inbox'})
    assert.equal(inbox.items.length,1);assert.deepEqual(inbox.items[0].selection_context,ctx)
    const receipt={project_id,request_id,owner}
    for(const status of ['RECEIVED','PROCESSING'])assert(call('workspace_receipt',{...receipt,status}).ok)
    const edit=call('update_parameter',{...target,request_id,request_owner:owner,
      expected_revision:0,expected_revision_sha256:'',expected_draft_digest:state.draft_digest,expected_draft_seq:state.draft_seq,
      local_op:{op:'set_appearance',target:{part_id:'A'},cmf:{color_hex:'#327BA5',roughness:.35,metalness:0}}})
    assert(edit.ok&&edit.appearance_only)
    assert(call('workspace_receipt',{...receipt,status:'DONE'}).ok)
    let observed
    do{
      await nextChange()
      observed=await post('state')
    }while(observed.state.workspace_messages[0]?.status!=='DONE')
    await linesIn.return()
    assert.equal(observed.mesh_key,state.mesh_key)
    assert.equal(observed.draft_seq,state.draft_seq+1)
    const material=observed.state.cmf_by_part.A
    assert.equal(material.color_hex,'#327BA5');assert.equal(material.roughness,.35)
    assert.equal(material.material_id,state.state.cmf_by_part.A.material_id)
    result.sync={request_id,status:'DONE',duplicate_count:inbox.items.length-1,sse:true,cmf:material.color_hex,mesh_preserved:true}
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
        const pbr=doc.materials[doc.meshes[0].primitives[0].material].pbrMetallicRoughness
        assert.equal(pbr.roughnessFactor,.35)
        assert.equal(pbr.metallicFactor,0)
        const expected=[50,123,165].map(c=>((c/255+.055)/1.055)**2.4)
        expected.forEach((v,i)=>assert(Math.abs(v-pbr.baseColorFactor[i])<1e-7))
        result.glb.color_verified=true
      }else assert(bytes.toString('ascii',0,12).startsWith(ext==='pdf'?'%PDF':'ISO-10303'))
    }
    assert.equal(server.exitCode,null)
    if(pkg===manifest.packages.at(-1)){
      const cache=join(env.I2P_MARKET_CACHE,manifest.core+'-'+process.platform+'-'+process.arch+'-'+process.versions.modules)
      const active=JSON.parse(fs.readFileSync(join(cache,'full.json'))).name
      fs.appendFileSync(join(cache,active,'node_modules/replicad-opencascadejs/package.json'),' ')
      assert.match(cli(['diagnose'],{},1).error,/CACHE_DAMAGED/)
      result.corruption='blocked'
    }
    result.status='PASS'
  }catch(e){
    result.status='FAIL';result.error=[e.message,e.cause?.code,e.stack?.match(/check-markets\.mjs:\d+/)?.[0]].filter(Boolean).join(' ').replaceAll(run,'<temp>').replace(/http:\S+/g,'<url>').slice(0,350)
    process.exitCode=1
  }finally{
    if(server&&server.exitCode===null)server.kill()
    result.duration_ms=Date.now()-started
    console.log(JSON.stringify(result))
    fs.writeFileSync(join(output,'installation-tests.json'),JSON.stringify(report,null,2)+'\n')
    writeSelfTest(result)
    for(const p of fs.readdirSync(run,{recursive:true}))if(p.startsWith(pkg.target))fs.chmodSync(join(run,p),0o700)
    fs.rmSync(run,{recursive:true,force:true,maxRetries:5,retryDelay:200})
  }
}
