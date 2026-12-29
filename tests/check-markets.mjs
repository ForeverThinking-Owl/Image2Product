import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {build,output,installedBody} from '../scripts/markets.mjs'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {entries,structure} from './market-zip.mjs'
import {zip} from '../src/delivery/machine.mjs'
import {channels,displayName,slogan,icon,avatar} from '../scripts/brand.mjs'
import {safeName,plan,checkTree,decode,numbers,isBinary} from '../scripts/market-entry.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const report=[]
const preflight=process.env.I2P_MARKET_PREFLIGHT==='1'
const hook=new URL('./market-faults.mjs',import.meta.url).href
function writeSelfTest(r){
  const passed=r.status==='PASS'
  const lines=[
    '# '+displayName.zh+' · '+channels[r.target]+' 技能自测报告（待补客户端证据）',
    '## 1. 基本信息',
    '技能 imagine2product · '+r.version+' · '+r.tested_at+' · ZIP SHA-256 '+r.sha256,
    '## 2. 环境与前置条件',
    r.platform+' '+r.arch+' · Node.js '+r.node+' · 独立临时目录与 npm 缓存。允许在隔离夹具安装锁定依赖、使用本机端口，无用户账号或生产授权。',
    '## 3. 本地脚本实测',
    '运行 npm run check:markets，逐包解压后从包内 scripts/i2p.mjs 执行。结果 '+r.status+'，耗时 '+r.duration_ms+' ms。详见 installation-tests.json。',
    ...(passed?[
      '按 '+r.archive.layout+' 校验 ZIP 中央目录、CRC、许可和发布映射，还原 '+r.restored+' 项资源。验证 '+r.lighting.assets.length+' 项光照资源，浏览器 '+r.lighting.browser+'。',
      '正向一 · install full 首装后禁用 npm 联网并切换至空下载缓存，重启复用成功。diagnose --verify 实测 STEP 体积 '+r.verify[0]+' mm³（预期 1000），PDF 为 '+r.verify[1]+'。',
      '正向二 · 创建 10 mm 立方体并打开工作区，同一选区请求发送两次，收件箱仅一条。事件流确认 '+r.sync.status+'，颜色 '+r.sync.cmf+'，网格未变化。断开全部订阅后再次改色为 #327BA5，重连核对最新状态。浏览器恢复 '+r.disconnect.browser+'。测试版本 '+r.test_revision+' 的 STEP、GLB、PDF 分别为 '+[r.step,r.glb,r.pdf].map(f=>f.bytes).join('、')+' 字节。GLB 颜色与粗糙度读回一致。',
      '异常 · 许可、映射、光照值、依赖或技能正文损坏均被阻止。缺少安装许可、未知工具、资源缺失、正文或版本被改动均被阻止，stderr 返回 JSON，退出码 1。换行转换、BOM 和等值字段重排通过。'
    ]:['失败记录见 installation-tests.json，未完成项不作通过判定。']),
    '## 4. 客户端对话与结论',
    '未由上述脚本验证。需记录客户端版本、账号权限与日期，附每次完整输入、调用和输出的脱敏截图。',
    '待测 A · 请创建一个边长为 10 毫米的实体立方体，打开可编辑的三维工作区，仅保留为草稿。',
    '待测 B · 选中部件后输入“只把选中的部件改成 #327BA5，保持尺寸、形状与材质不变，先不要确认版本。”',
    '待测 C · 清空选区后输入“只改我选中的部件，没有选区时请提醒我，不要改动模型。”',
    '每轮请记录测试时间、实际宿主及版本、模型、技能加载路径与摘要、实际输入、实际输出、资源和脚本调用、脱敏截图、异常场景及结论。确认命中本包后验证尺寸、选择范围、同页同步及空选区无写入。',
    ...['A','B','C'].map(id=>id+' · 时间 ____ 宿主及模型 ____ 实际输入 ____ 实际输出 ____ 异常 ____ 截图 ____ 结果 ____')
  ]
  fs.writeFileSync(join(output,r.target+'-self-test.md'),lines.join('\n\n')+'\n')
}
const {zh,en}=slogan
function copyCheck(file,head){
  const text=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')
  for(const phrase of [zh,en])assert.equal(text.split(phrase).length,2,file)
  assert(text.startsWith(head),file)
}
const timeout=720000 // Lock, npm version, ci and child diagnostics have separate deadlines.
for(const invalid of ['../x','a/./b','/b','a//b','a\\b','C:/x','a:b','a\x01b','NUL.txt','a.'])assert.throws(()=>safeName(invalid))
for(const pair of [['x','X'],['a/b','a--b']])assert.throws(()=>plan('workbuddy',pair.map(p=>'src/design/'+p+'.js')),/DUPLICATE/)
const floats=Buffer.alloc(12)
;[-0,1.5,Math.fround(1e-40)].forEach((v,i)=>floats.writeFloatLE(v,i*4))
assert.deepEqual(decode(numbers(floats),floats.length),floats)
for(const bad of ['[0,0]','[1e200]','[null]','[0]'.repeat(100)])assert.throws(()=>decode(Buffer.from(bad),4))
assert.throws(()=>entries(zip({'A':Buffer.from('x'),'a':Buffer.from('y')})),/DUPLICATE/)
assert.throws(()=>entries(zip({'../A':Buffer.from('x')})),/PATH/)
function extract(pkg,dir){
  const archive=fs.readFileSync(join(output,pkg.file))
  assert.equal(hash(archive),pkg.sha256)
  const contents=entries(archive)
  structure(contents,pkg.target)
  const index=archive.readUInt32LE(archive.length-6)
  for(const offset of [30,index+46,index+10,index+42,archive.length-1,30+archive.readUInt16LE(26)]){
    const bad=Buffer.from(archive);bad[offset]^=1
    assert.throws(()=>entries(bad))
  }
  const root=join(dir,pkg.prefix)
  const relative=[...contents.keys()].map(name=>name.slice(pkg.prefix.length))
  const get=name=>contents.get(pkg.prefix+name)
  const m=JSON.parse(get('scripts/manifest.json'))
  assert.equal(m.version,manifest.version)
  assert.equal(m.target,pkg.target);assert.equal(m.header,pkg.header)
  assert.equal(m.layout,pkg.layout);assert.equal(m.core,manifest.core)
  assert.deepEqual(m.files,manifest.inputs)
  assert.equal(hash(get('SKILL.md')),m.skill)
  assert.equal(hash(get('scripts/i2p.mjs')),manifest.entry)
  const paths=plan(pkg.target,Object.keys(m.files))
  assert.deepEqual(relative.sort(),['SKILL.md','scripts/i2p.mjs','scripts/manifest.json',...Object.values(paths).map(v=>v.path)].sort())
  for(const [name,{path,codec}] of Object.entries(paths)){
    const data=get(path),bytes=m.resources[name].bytes
    assert.deepEqual(m.resources[name],{path,codec,bytes,sha256:hash(data)})
    const raw=codec==='raw'?data:decode(data,bytes)
    assert.equal(raw.length,bytes);assert.equal(hash(raw),m.files[name])
  }
  if(pkg.target==='skillhub'){
    const imported=join(output,'skillhub/imagine2product')
    checkTree(imported,relative)
    for(const name of relative)assert.deepEqual(fs.readFileSync(join(imported,name)),get(name))
  }
  for(const [name,bytes] of contents){
    const file=join(dir,name)
    fs.mkdirSync(dirname(file),{recursive:true})
    fs.writeFileSync(file,bytes,{flag:'wx',mode:0o444})
  }
  return {root,m,entry:join(root,'scripts/i2p.mjs')}
}
const shared=fs.readFileSync('skills/imagine2product/SKILL.md','utf8').replaceAll('\r\n','\n')
const renamed=shared.replace(/^# .+$/m,'# Test title')
assert.notEqual(renamed,shared)
const detached=installedBody(renamed)
assert(detached.includes('Use this Skill when'))
assert(detached.includes('## Connect through available capabilities'))
assert(detached.includes('inspect_product_capabilities'))
assert.throws(()=>installedBody(shared.replace('## Connect through available capabilities','')),/SKILL_SECTION_REQUIRED/)
const manifest=build()
assert.deepEqual(build(),manifest)
const logo=fs.readFileSync(icon)
assert.deepEqual(fs.readFileSync(join(output,avatar)),logo)
assert.equal(fs.readFileSync(join(output,'qoder-icon.svg'),'utf8'),fs.readFileSync('docs/assets/imagine2product.svg','utf8').replaceAll('\r\n','\n'))
for(const pkg of manifest.packages){
  const run=fs.mkdtempSync(join(tmpdir(),'i2p test 独立-'+pkg.target+'-'))
  const env={...process.env,I2P_HOME:join(run,'home'),I2P_MARKET_CACHE:join(run,'cache'),I2P_RUNS_ROOT:join(run,'designs'),
    npm_config_cache:join(run,'npm'),npm_config_offline:'false',I2P_OFFLINE:'1',NODE_PATH:''}
  const result={tested_at:new Date().toISOString(),target:pkg.target,version:manifest.version,sha256:pkg.sha256,core_sha256:manifest.core,
    cache_run:hash(run).slice(0,16),platform:process.platform,arch:process.arch,node:process.version}
  const started=Date.now()
  report.push(result)
  let server,browser,page
  const errors=[]
  try{
    assert(!fs.existsSync(env.I2P_MARKET_CACHE)&&!fs.existsSync(env.npm_config_cache))
    result.empty_caches=true
    assert.equal(pkg.prefix,pkg.target==='skillhub'?'':'imagine2product/')
    const dir=join(run,pkg.target)
    const {root,entry,m}=extract(pkg,dir)
    const listing=join(output,pkg.target+'.md')
    copyCheck(listing,'# '+displayName.zh+' '+manifest.version+' · '+channels[pkg.target]+'\n\n**'+zh+'**\n\n*'+en+'*')
    const text=fs.readFileSync(listing,'utf8')
    assert(text.includes(']('+avatar+')'))
    assert(text.includes('手动续接')&&text.includes('manual continuation'))
    assert(text.includes('可信空闲通知')&&text.includes('trusted idle event'))
    assert.equal(m.files[icon],hash(logo))
    if(pkg.target==='workbuddy'){
      assert(m.header.includes('\ndisplay_name: '+displayName.zh+'\ndisplay_name_en: '+displayName.en+'\n'))
      assert(m.header.includes('\ndescription_zh: '+zh)&&m.header.includes('\ndescription_en: '+en))
    }
    if(pkg.target==='skillhub')assert(m.header.includes('\ndisplayName: '+displayName.zh+'\nsummary: '+zh))
    if(pkg.target==='qoder')assert(!m.header.includes(zh)&&!m.header.includes(en))
    result.archive={layout:m.layout,resources:Object.keys(m.files).length,crc:true,slogan:true}
    const mapped=name=>join(root,m.resources[name].path)
    function cli(args,input={},expected=0,environment=env,launcher=entry){
      const p=spawnSync(process.execPath,[launcher,...args],{env:environment,cwd:run,input:JSON.stringify(input),encoding:'utf8',timeout,windowsHide:true})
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
    assert.equal(original,'---\n'+pkg.header+'\n---\n\n'+detached)
    assert(original.includes('# '+displayName.zh+'\n\n**'+zh+'**\n\n*'+en+'*'))
    assert(!original.includes('../../README.md')&&!original.includes('node src/cli.mjs'))
    if(pkg.target==='workbuddy'){
      const header=original.split('\n---\n',1)[0]
      assert.match(header,/^name: imagine2product$/m)
      assert(header.includes('\ndisplay_name: '+displayName.zh+'\ndisplay_name_en: '+displayName.en+'\n'))
    }
    if(pkg.target==='skillhub')assert.match(original,/^slug: imagine2product$/m)
    assert.equal(cli(['version']).core,manifest.core)
    const replace=(path,content)=>{
      fs.chmodSync(path,0o644);fs.writeFileSync(path,content);fs.chmodSync(path,0o444)
    }
    const reordered=pkg.header.split('\n').reverse().join('\n').replace('name: imagine2product','name: "imagine2product"')
    replace(skill,'\ufeff'+original.replace(pkg.header,reordered).replaceAll('\n','\r\n'))
    assert.equal(cli(['version']).version,manifest.version)
    const folded=original.replace('Build editable','Build\n  editable').replace('tags: [cad, design, prototyping]','tags:\n- cad\n- design\n- prototyping')
    replace(skill,folded)
    assert.equal(cli(['version']).core,manifest.core)
    for(const [input,code] of [[folded.replace('editable','altered'),'SKILL_METADATA_CHANGED'],
      [original.replace('version: '+manifest.version,'version: 0.0.1'),'SKILL_METADATA_CHANGED'],
      [original.replace('name: imagine2product','name: imagine2product\nname: shadow'),'INVALID_SKILL_FIELD'],
      [original+'\nChanged instructions','CHECKSUM_FAILED']]){
      replace(skill,input);assert(cli(['version'],{},1).error.startsWith(code))
    }
    replace(skill,original)
    const meta=join(root,'scripts/manifest.json'),rawMeta=fs.readFileSync(meta)
    for(const change of [{target:pkg.target==='workbuddy'?'skillhub':'workbuddy'},{layout:'unknown'},{version:'0.0.1'},
      ...[{path:'../LICENSE'},{path:m.resources['package.json'].path},{codec:'unknown'},{bytes:0},{sha256:'0'.repeat(64)}]
        .map(p=>({resources:{...m.resources,LICENSE:{...m.resources.LICENSE,...p}}}))]){
      replace(meta,JSON.stringify({...m,...change}))
      cli(['version'],{},1)
    }
    replace(meta,rawMeta)
    const junction=join(root,'unexpected-link')
    fs.symlinkSync(run,junction,'junction')
    assert.match(cli(['version'],{},1).error,/UNEXPECTED_RESOURCE/)
    fs.unlinkSync(junction)
    const extra=join(root,'stale.txt')
    fs.writeFileSync(extra,'fixture')
    assert.match(cli(['version'],{},1).error,/UNEXPECTED_RESOURCE/)
    fs.unlinkSync(extra)
    for(const path of [mapped('LICENSE'),mapped('THIRD-PARTY.txt'),mapped(icon),entry]){
      const original=fs.readFileSync(path)
      replace(path,Buffer.concat([original,Buffer.from('\n// changed')]))
      assert.match(cli(['version'],{},1).error,/CHECKSUM_FAILED/)
      replace(path,original)
    }
    const asset=mapped('src/workspace/assets/ibl-brdf.f32')
    const data=fs.readFileSync(asset)
    fs.renameSync(asset,asset+'.missing')
    assert.match(cli(['version'],{},1).error,/INVALID_RESOURCE|UNEXPECTED_RESOURCE/)
    fs.renameSync(asset+'.missing',asset)
    const damaged=Buffer.from(data)
    if(m.layout==='flat-v1')damaged[1]=data[1]===49?50:49
    else damaged[0]^=1
    replace(asset,damaged)
    assert.match(cli(['version'],{},1).error,/CHECKSUM_FAILED/)
    replace(asset,data)
    const src=mapped('src/cli.mjs')
    const originalSource=fs.readFileSync(src,'utf8')
    replace(src,originalSource.replaceAll('\n','\r\n'))
    assert.equal(cli(['version']).core,manifest.core)
    replace(src,originalSource+'// changed\n')
    assert.match(cli(['version'],{},1).error,/CHECKSUM_FAILED/)
    replace(src,originalSource)
    result.integrity={mapping:'BLOCKED',license:'BLOCKED',target:'BLOCKED',yaml_wrapping:'PASS',changed_text:'BLOCKED',crlf_bom_reordered_header:'PASS',crlf_script:'PASS',changed_version:'BLOCKED',duplicate_key:'BLOCKED',
      altered_body:'BLOCKED',missing_resource:'BLOCKED',binary_tamper:'BLOCKED',code_tamper:'BLOCKED'}
    for(const name of ['_meta.json','.DS_Store','_skillhub_meta.json','unknown.mjs']){
      const allowed=name==='.DS_Store'||(name==='_meta.json'&&pkg.target==='skillhub')
      const file=join(root,name)
      fs.writeFileSync(file,'{}',{flag:'wx'})
      assert.throws(()=>checkTree(root,['SKILL.md','scripts/i2p.mjs','scripts/manifest.json',...Object.values(m.resources).map(r=>r.path)]),/UNEXPECTED_RESOURCE/)
      for(const command of ['version','diagnose']){
        const res=cli([command],{},allowed?0:1)
        if(allowed)assert.equal(res.target,pkg.target)
        else assert.match(res.error,/UNEXPECTED_RESOURCE/)
      }
      fs.unlinkSync(file)
      fs.mkdirSync(file)
      assert.match(cli(['diagnose'],{},1).error,/UNEXPECTED_RESOURCE/)
      fs.rmdirSync(file)
      fs.symlinkSync(run,file,'junction')
      assert.match(cli(['diagnose'],{},1).error,/UNEXPECTED_RESOURCE/)
      fs.unlinkSync(file)
      const nested=join(root,'scripts',name)
      fs.writeFileSync(nested,'{}',{flag:'wx'})
      assert.match(cli(['diagnose'],{},1).error,/UNEXPECTED_RESOURCE/)
      fs.unlinkSync(nested)
    }
    // Leave permitted sidecars in place throughout the read-only installation.
    fs.writeFileSync(join(root,'.DS_Store'),'ignored',{mode:0o000})
    if(pkg.target==='skillhub')fs.writeFileSync(join(root,'_meta.json'),'{}',{mode:0o000})
    result.sidecars='PASS'
    for(const folder of fs.readdirSync(dir,{recursive:true}).reverse().map(f=>join(dir,f)).concat(dir))
      if(fs.statSync(folder).isDirectory())fs.chmodSync(folder,0o555)
    assert.equal(cli(['diagnose']).target,pkg.target)
    assert.equal(cli(['install','core'],{},1).error,'EXPLICIT_INSTALL_PERMISSION_REQUIRED')
    assert.equal(cli(['tools'],{},1).error,'INSTALL_REQUIRED_WITH_PERMISSION')
    for(const k of ['I2P_HOME','I2P_MARKET_CACHE','I2P_RUNS_ROOT','npm_config_cache'])assert(!fs.existsSync(env[k]),k)
    if(preflight){
      result.preflight='PASS';result.status='NOT_RUN';result.phase='installation requires permission'
      continue
    }
    const key=manifest.core+'-'+process.platform+'-'+process.arch+'-'+process.versions.modules
    const probe={...env,I2P_MARKET_CACHE:join(run,'probe-runtime'),npm_config_cache:join(run,'probe-npm')}
    const offline={...probe,npm_config_offline:'true'}
    const corePointer=join(probe.I2P_MARKET_CACHE,key,'core.json')
    const fullPointer=join(probe.I2P_MARKET_CACHE,key,'full.json')
    result.phase='offline cold install'
    const inventory=dir=>fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>!n.startsWith('install.sqlite')).sort():[]
    const coreDir=dirname(corePointer)
    fs.mkdirSync(join(coreDir,'stage-unrelated'),{recursive:true})
    for(let i=0;i<2;i++){
      assert.match(cli(['install','core','--allow-install'],{},1,offline).error,/LOCKED_INSTALL_FAILED/)
      assert.deepEqual(inventory(coreDir),['stage-unrelated'])
    }
    assert(!fs.existsSync(corePointer))
    result.emptyOffline='blocked'
    result.phase='concurrent core recovery'
    const concurrent=()=>new Promise((ok,fail)=>{
      const c=spawn(process.execPath,[entry,'install','core','--allow-install'],{env:probe,cwd:run,windowsHide:true,timeout})
      let out='',err=''
      c.stdout.on('data',s=>out+=s);c.stderr.on('data',s=>err+=s)
      c.on('error',fail)
      c.on('close',(s,signal)=>{
        try{assert.equal(s,0,signal||err.slice(-200));ok(JSON.parse(out).reused)}catch(e){fail(e)}
      })
    })
    const completed=await Promise.allSettled([concurrent(),concurrent()])
    for(const c of completed)if(c.status==='rejected')throw c.reason
    assert.deepEqual(completed.map(c=>c.value).sort(),[false,true])
    const pointer=fs.readFileSync(corePointer)
    const saved=inventory(coreDir)
    const faults={missing:'MISSING_MODULE',diagnosis:'RUNTIME_VERIFICATION_FAILED',pointer:'POINTER_SWITCH_FAILED'}
    for(const [fault,reason] of Object.entries(faults)){
      // Reuse only this target's npm cache. Each failure gets an empty runtime.
      const base=join(run,'fault-'+fault)
      const child=spawnSync(process.execPath,['--import',hook,entry,'install','core','--allow-install'],
        {env:{...offline,I2P_INSTALL_FAULT:fault,I2P_MARKET_CACHE:base},cwd:run,timeout,encoding:'utf8',windowsHide:true})
      assert.equal(child.status,1,child.stderr)
      assert.equal(child.stdout,'')
      const err=JSON.parse(child.stderr)
      assert(err.error.startsWith(reason),fault+' '+err.error)
      assert(!err.cleanup_errors)
      assert.deepEqual(inventory(join(base,key)),[])
    }
    result.rollback=['offline twice',...Object.keys(faults),'failed full with active core']
    const missing={...offline,npm_config_cache:join(run,'missing-full')}
    cli(['install','full','--allow-install'],{},1,missing)
    assert(!fs.existsSync(fullPointer))
    assert.deepEqual(inventory(coreDir),saved)
    assert.deepEqual(fs.readFileSync(corePointer),pointer)
    result.core=cli(['diagnose','--verify'],{},0,offline).pdf.status
    assert.equal(result.core,'UNAVAILABLE')
    result.concurrent_recovery=true
    result.phase='independent full installation'
    assert(!fs.existsSync(env.I2P_MARKET_CACHE)&&!fs.existsSync(env.npm_config_cache))
    const install=cli(['install','full','--allow-install'])
    assert.equal(install.reused,false)
    result.cold_install=install.installed
    env.npm_config_offline='true'
    env.npm_config_cache=join(run,'offline-empty')
    assert.equal(cli(['install','full','--allow-install']).reused,true)
    result.phase='restore and offline reuse'
    const cache=join(env.I2P_MARKET_CACHE,key)
    const active=JSON.parse(fs.readFileSync(join(cache,'full.json'))).name
    const stage=join(cache,active)
    for(const name of ['.DS_Store','_meta.json'])assert(!fs.existsSync(join(stage,name)))
    for(const [name,sha] of Object.entries(manifest.inputs)){
      const bytes=fs.readFileSync(join(stage,name))
      assert.equal(hash(bytes),sha,name)
      if(name!=='THIRD-PARTY.txt'){
        const original=fs.readFileSync(name)
        assert.deepEqual(bytes,isBinary(name)?original:Buffer.from(original.toString('utf8').replaceAll('\r\n','\n')))
      }
    }
    result.restored=Object.keys(manifest.inputs).length
    const peer=manifest.packages[(manifest.packages.indexOf(pkg)+1)%manifest.packages.length]
    const other=extract(peer,join(run,'peer'))
    const reuse=cli(['install','full','--allow-install'],{},0,env,other.entry)
    assert.equal(reuse.target,peer.target);assert(reuse.reused)
    result.same_core_reused=peer.target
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
    server=spawn(process.execPath,['--import',hook,entry,'call','open_living_workspace'],{env,cwd:run,windowsHide:true,timeout,stdio:['pipe','pipe','pipe','ipc']})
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
    result.phase='workspace resources'
    const fetchAsset=async name=>{
      const response=await fetch(new URL('assets/'+name,url),{signal:AbortSignal.timeout(15000)})
      assert.equal(response.status,200,name)
      if(name==='imagine2product.png')assert.equal(response.headers.get('content-type'),'image/png')
      const bytes=Buffer.from(await response.arrayBuffer())
      assert.equal(hash(bytes),m.files['src/workspace/assets/'+name])
      return bytes
    }
    assert.deepEqual(await fetchAsset('imagine2product.png'),logo)
    const ibl=JSON.parse(await fetchAsset('ibl-manifest.json'))
    const lights=[ibl.brdf_file,...ibl.envs.flatMap(e=>[e.irr_file,e.pref_file])]
    assert.equal(new Set(lights).size,7);assert.equal(ibl.envs.length,3)
    for(const name of lights)await fetchAsset(name)
    result.lighting={assets:lights,environments:ibl.envs.map(e=>e.key),browser:'NOT_RUN'}
    if(process.env.I2P_MARKET_BROWSER){
      const {chromium}=createRequire(import.meta.url)('playwright')
      browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
      page=await browser.newPage({viewport:{width:1280,height:720},locale:'zh-CN'})
      page.on('console',msg=>{if(msg.text().includes('Studio IBL fallback active'))errors.push(msg.text())})
      page.on('pageerror',e=>errors.push(e.message))
      const fetched=new Set()
      page.on('response',r=>{if(r.ok())fetched.add(new URL(r.url()).pathname.split('/').pop())})
      await page.goto(url.href)
      assert.equal(await page.locator('.brand').getAttribute('title'),zh)
      assert.equal(await page.locator('.brand span').textContent(),displayName.zh)
      assert(await page.locator('.brand img').evaluate(img=>img.naturalWidth===512&&img.src===document.querySelector('link[rel=icon]').href))
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta()?.candidate_id==='probe')
      for(const name of lights)if(!fetched.has(name))await page.waitForResponse(r=>r.url().endsWith('/'+name)&&r.ok(),{timeout:10000})
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A)
      await page.evaluate(()=>window.reviewMarker=true)
      const shots=[]
      for(const item of ibl.envs){
        await page.evaluate(i=>window.__I2P_WORKSPACE__.setEnv(i),item.index)
        const bytes=await page.screenshot({path:join(output,pkg.target+'-env-'+item.index+'.png')})
        shots.push(hash(bytes))
      }
      assert.equal(new Set(shots).size,3)
      assert.deepEqual(errors,[])
      result.lighting.browser=browser.version()
      await page.evaluate(()=>window.__I2P_WORKSPACE__.selectPart(0))
      await page.locator('.mat > details > summary').click()
      const trial=page.locator('.mat input[type=color]')
      const originalColor=await trial.inputValue()
      await trial.fill('#a24022')
      assert.equal(await trial.inputValue(),'#a24022')
      await page.screenshot({path:join(output,pkg.target+'-trial.png')})
      await trial.press('Escape')
      await page.waitForFunction(value=>document.querySelector('.mat input[type=color]')?.value===value,originalColor)
      const afterCancel=await post('state')
      assert.equal(afterCancel.draft_digest,state.draft_digest)
      assert.equal(afterCancel.draft_seq,state.draft_seq)
      result.trial_cancelled=true
    }
    result.phase='workspace synchronization'
    async function subscribe(){
      const stream=await fetch(new URL('events?'+state.subscription,url),{headers:{origin:url.origin},signal:AbortSignal.timeout(90000)})
      assert.equal(stream.status,200)
      return eventLines(stream)
    }
    async function* eventLines(stream){
      // An installation can cross a heartbeat while its CLI process starts.
      // Validate the named event separately from versioned update messages.
      let pending=''
      for await(const chunk of stream.body.pipeThrough(new TextDecoderStream())){
        const frames=(pending+chunk).split('\n\n')
        pending=frames.pop()
        for(const frame of frames){
          const lines=frame.split('\n')
          const type=lines.find(line=>line.startsWith('event: '))?.slice(7)
          const event=JSON.parse(lines.find(line=>line.startsWith('data: ')).slice(6))
          if(type==='live'){
            assert.deepEqual(event,{})
            continue
          }
          assert.equal(type,undefined)
          assert.equal(event.project_id,project_id)
          yield event
        }
      }
    }
    const linesIn=await subscribe()
    const first=(await linesIn.next()).value
    assert(first.epoch&&Number.isInteger(first.seq))
    assert.equal(first.type,'resync')
    result.first_seq=first.seq
    let last=first
    async function nextChange(){
      const {value:event,done}=await linesIn.next()
      assert(!done&&event.type==='changed'&&event.epoch===first.epoch&&event.seq>last.seq)
      last=event
      return event
    }
    // An existing browser subscriber may already have a current stamp.
    const initial=first.stamp?first:await nextChange()
    assert.equal(initial.stamp,(await post('stamp')).stamp)
    async function change(snapshot,color_hex,beforeEdit){
      const request_id=randomUUID(),owner=randomUUID()
      const {draft_seq,draft_digest}=snapshot
      const ctx={...target,scope:'part',part_id:'A',revision:0,revision_sha256:'',draft_seq,draft_digest}
      const message={request_id,message:'Change selected finish',selection_context:ctx}
      await post('chat',message);await post('chat',message)
      if(beforeEdit)await beforeEdit()
      const inbox=call('get_product_state',{project_id,detail_level:'inbox'})
      assert.equal(inbox.items.length,1);assert.deepEqual(inbox.items[0].selection_context,ctx)
      const receipt={project_id,request_id,owner}
      for(const status of ['RECEIVED','PROCESSING'])assert(call('workspace_receipt',{...receipt,status}).ok)
      const edit=call('update_parameter',{...target,request_id,request_owner:owner,
        expected_revision:0,expected_revision_sha256:'',expected_draft_digest:draft_digest,expected_draft_seq:draft_seq,
        local_op:{op:'set_appearance',target:{part_id:'A'},cmf:{color_hex,roughness:.35,metalness:0}}})
      assert(edit.ok&&edit.appearance_only)
      assert(call('workspace_receipt',{...receipt,status:'DONE'}).ok)
      return {request_id,ctx,duplicates:inbox.items.length-1}
    }
    const {request_id,duplicates}=await change(state,'#4D8868',async()=>{
      const added=await nextChange()
      assert(added.seq>initial.seq&&added.stamp!==initial.stamp)
    })
    let observed
    for(;;){
      const event=await nextChange()
      if(event.stamp!==(await post('stamp')).stamp)continue
      observed=await post('state')
      if(observed.state.workspace_messages[0]?.status==='DONE'&&event.stamp===(await post('stamp')).stamp)break
    }
    const reconnect=await subscribe()
    const replay=(await reconnect.next()).value
    assert.equal(replay.type,'resync')
    for(const key of ['epoch','seq','stamp'])assert.equal(replay[key],last[key])
    await reconnect.return()
    if(page){
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A.color_hex==='#4D8868')
      assert(await page.evaluate(()=>window.reviewMarker))
      await page.screenshot({path:join(output,pkg.target+'-appearance.png')})
      assert.deepEqual(errors,[])
      result.live_update='PASS'
    }
    assert.equal(observed.mesh_key,state.mesh_key)
    assert.equal(observed.draft_seq,state.draft_seq+1)
    const material=observed.state.cmf_by_part.A
    assert.equal(material.color_hex,'#4D8868');assert.equal(material.roughness,.35)
    assert.equal(material.material_id,state.state.cmf_by_part.A.material_id)
    result.sync={request_id,status:'DONE',duplicate_count:duplicates,sse:true,epoch:last.epoch,seq:last.seq,stamp:last.stamp,reconnect:true,cmf:material.color_hex,mesh_preserved:true}
    async function network(command){
      const ack=once(server,'message',{signal:AbortSignal.timeout(10000)})
      server.send(command)
      const [reply]=await ack
      assert.equal(reply.command,command)
      assert.equal(reply.remaining,0)
      return reply.count
    }
    result.phase='disconnected edit'
    const closed=await network('disconnect')
    assert(closed>=(page?2:1))
    await assert.rejects(linesIn.next(),e=>e.cause?.code==='UND_ERR_SOCKET'||e.cause?.code==='ECONNRESET'||e.message==='terminated')
    const blockReads=route=>route.abort()
    if(page)await page.route(/\/(stamp|state)$/,blockReads)
    const pending=await change(observed,'#327BA5')
    if(page)assert.equal(await page.evaluate(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A.color_hex),'#4D8868')
    if(page){
      await page.unroute(/\/(stamp|state)$/,blockReads)
      await page.evaluate(()=>window.dispatchEvent(new Event('online')))
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A.color_hex==='#327BA5',null,{timeout:5000})
    }
    await network('resume')
    const recovered=await subscribe()
    const hello=(await recovered.next()).value
    assert(hello.type==='resync'&&hello.epoch&&hello.epoch!==last.epoch)
    const latest=hello.stamp?hello:(await recovered.next()).value
    assert(latest.epoch===hello.epoch&&latest.seq>0&&latest.stamp!==last.stamp)
    assert.equal(latest.stamp,(await post('stamp')).stamp)
    const currentDraft=await post('state')
    assert.equal(latest.stamp,(await post('stamp')).stamp)
    assert.equal(currentDraft.draft_seq,observed.draft_seq+1)
    assert.notEqual(currentDraft.draft_digest,observed.draft_digest)
    assert.equal(currentDraft.mesh_key,observed.mesh_key)
    assert.equal(currentDraft.state.cmf_by_part.A.color_hex,'#327BA5')
    const messages=currentDraft.state.workspace_messages.filter(m=>m.request_id===pending.request_id)
    assert.equal(messages.length,1);assert.equal(messages[0].status,'DONE')
    assert.deepEqual(messages[0].selection_context,pending.ctx)
    if(page){
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A.color_hex==='#327BA5',null,{timeout:30000})
      assert(await page.evaluate(()=>window.reviewMarker))
      assert.match(await page.locator('#selChip').textContent(),/A/)
      await page.screenshot({path:join(output,pkg.target+'-recovery.png')})
      assert.deepEqual(errors,[])
    }
    await recovered.return()
    result.disconnect={closed,request_id:pending.request_id,epoch:latest.epoch,seq:latest.seq,stamp:latest.stamp,previous_seq:observed.draft_seq,draft_seq:currentDraft.draft_seq,mesh_preserved:true,messages:messages.length,browser:page?'PASS':'NOT_RUN'}
    const mesh=await post('mesh',{live_draft:true})
    assert(mesh.meshes.A)
    const guard={expected_revision:mesh.revision,expected_revision_sha256:mesh.revision_sha256,expected_draft_seq:mesh.draft_seq,expected_draft_digest:mesh.draft_digest}
    const {decision_id,preview_sha256}=await post('preview-draft',guard)
    // This server is spawned solely for the empty test store created above.
    const {commit}=await post('commit-draft',{...guard,decision_id,preview_sha256,confirmed:true})
    const pin=result.test_revision=commit.revision_sha256
    result.phase='pinned downloads'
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
      }else if(ext==='step'){
        assert(bytes.toString('ascii',0,12).startsWith('ISO-10303'))
        const {inspectSolids}=await import(pathToFileURL(join(stage,'src/engineering/solid.mjs')))
        const checked=await inspectSolids({parts:{A:{id:'A',size_mm:[10,10,10],origin_mm:[0,0,0]}},readback:bytes})
        result.step.volume_mm3=checked.report[0].read_mm3
        assert(Math.abs(result.step.volume_mm3-1000)<.001)
      }else{
        assert(bytes.toString('ascii',0,12).startsWith('%PDF'))
        const {PDFDocument}=createRequire(join(stage,'package.json'))('pdf-lib')
        result.pdf.pages=(await PDFDocument.load(bytes)).getPageCount()
        assert(result.pdf.pages>0)
      }
    }
    assert.equal(server.exitCode,null)
    result.phase='dependency integrity'
    {
      fs.appendFileSync(join(cache,active,'node_modules/replicad-opencascadejs/package.json'),' ')
      assert.match(cli(['diagnose'],{},1).error,/CACHE_DAMAGED/)
      fs.writeFileSync(fullPointer,JSON.stringify({name:'invalid'}))
      assert.match(cli(['diagnose'],{},1,offline).error,/INVALID_CACHE_POINTER/)
      const recovered=cli(['diagnose'],{},0,{...offline,I2P_RUNTIME_MODE:'core'})
      assert.equal(recovered.mode,'core')
      assert(!recovered.formats.includes('pdf'))
      result.corruption='blocked'
    }
    if(process.env.I2P_MARKET_BROWSER){assert.equal(result.disconnect.browser,'PASS');assert.equal(result.live_update,'PASS')}
    result.phase='complete'
    result.status='PASS'
  }catch(e){
    result.status='FAIL';result.error=[e.message,e.cause?.code,e.stack?.match(/check-markets\.mjs:\d+/)?.[0]].filter(Boolean).join(' ').replaceAll(run,'<temp>').replace(/http:\S+/g,'<url>').slice(0,350)
    process.exitCode=1
  }finally{
    await browser?.close()
    if(server&&server.exitCode===null&&server.signalCode===null){
      const stopped=new Promise(resolve=>server.once('exit',resolve))
      server.kill();await stopped
    }
    result.duration_ms=Date.now()-started
    console.log(JSON.stringify(result))
    fs.writeFileSync(join(output,preflight?'archive-preflight.json':'installation-tests.json'),JSON.stringify(report,null,2)+'\n')
    if(!preflight)writeSelfTest(result)
    for(const p of fs.readdirSync(run,{recursive:true}))if(p.startsWith(pkg.target))fs.chmodSync(join(run,p),0o700)
    fs.rmSync(run,{recursive:true,force:true,maxRetries:5,retryDelay:200})
  }
}
