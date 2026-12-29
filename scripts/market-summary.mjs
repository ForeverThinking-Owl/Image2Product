// Read-only aggregation of the current attempt. Never import the builder here.
import fs from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {channels,displayName,icon,avatar} from './brand.mjs'
import {entries,structure} from '../tests/market-zip.mjs'

const systems={Windows:'win32',Linux:'linux',macOS:'darwin'}
const targets=Object.keys(channels)
const checks=targets.length*Object.keys(systems).length
const sha=b=>createHash('sha256').update(b).digest('hex')
const read=(dir,file)=>fs.readFileSync(join(dir,file))
const json=(dir,file)=>JSON.parse(read(dir,file))
const digest=/^[0-9a-f]{64}$/
const reports=['release-manifest.json','installation-tests.json','SHA256SUMS']

export function record(dir,out,context){
  fs.mkdirSync(out,{recursive:true})
  const hashes={}
  for(const file of fs.existsSync(dir)?fs.readdirSync(dir):[]){
    if(file!==avatar&&!reports.includes(file)&&!file.endsWith('.log')&&!file.endsWith('.md')&&
        !(context.os==='Linux'&&file.endsWith('.zip')&&context.status==='success'))continue
    fs.copyFileSync(join(dir,file),join(out,file))
    if(reports.includes(file))hashes[file]=sha(read(out,file))
  }
  fs.writeFileSync(join(out,'job.json'),JSON.stringify({...context,hashes},null,2)+'\n')
}

function checkZip(bytes,p,m){
  assert(bytes.length===p.bytes&&sha(bytes)===p.sha256,'ZIP size or SHA-256')
  const files=entries(bytes)
  structure(files,p.target)
  const get=file=>files.get((p.target==='skillhub'?'':'imagine2product/')+file)
  const inside=JSON.parse(get('scripts/manifest.json'))
  assert(inside.target===p.target&&inside.version===m.version&&inside.core===m.core,'ZIP manifest')
  assert(inside.entry===m.entry&&sha(get('scripts/i2p.mjs'))===m.entry&&sha(get('SKILL.md'))===inside.skill,'ZIP entry')
}

function indexed(rows,label){
  assert(Array.isArray(rows),label+' missing array')
  const map=new Map()
  for(const item of rows){
    assert(targets.includes(item.target),label+' unknown target')
    assert(!map.has(item.target),label+' duplicate '+item.target)
    map.set(item.target,item)
  }
  for(const t of targets)assert(map.has(t),label+' missing '+t)
  return map
}

export function summarize(root,{commit,run,attempt,success,browser,browserSums,repository='ForeverThinking-Owl/Imagine2Product'}){
  const errors=[],cells={},archives={},hashes={},candidates={}
  const prefix='internal-'+run+'-'+attempt+'-'
  let baseline
  const unexpected=fs.existsSync(root)?fs.readdirSync(root).filter(name=>name.startsWith(prefix)&&!Object.hasOwn(systems,name.slice(prefix.length))):[]
  if(unexpected.length)errors.push('本次运行存在额外系统报告')
  if(browser!=='success')errors.push('browser · '+(browser??'missing'))
  if(!success)errors.push('verify 或下载未成功')
  if(!/^[a-f0-9]{40}$/.test(commit)||!/^\d+$/.test(run)||!/^\d+$/.test(attempt))errors.push('运行标识无效')
  const fail=(label,e)=>errors.push(label+' · '+String(e.message).split('\n')[0].replace(/[<>|]/g,' ').slice(0,220))
  for(const [os,platform] of Object.entries(systems)){
    const dir=join(root,prefix+os)
    cells[os]={}
    try{
      assert(fs.existsSync(join(dir,'job.json')),'missing job.json')
      const meta=json(dir,'job.json')
      assert(meta.os===os&&meta.job==='verify'&&meta.platform===platform&&meta.arch,'job or platform')
      assert(meta.run===run&&meta.attempt===attempt&&meta.commit===commit,'run / attempt / commit')
      if(meta.status!=='success'){
        errors.push(os+' · verify '+meta.status)
        if(fs.existsSync(join(dir,reports[1]))){
          const failed=json(dir,reports[1])
          for(const test of failed)if(test.status!=='PASS')fail(os+' / '+test.target,new Error(test.status+' · '+test.phase))
        }
        continue
      }
      for(const f of reports)assert(sha(read(dir,f))===meta.hashes[f],f+' checksum')
      if(platform==='linux'&&browser==='success'&&browserSums!==meta.hashes.SHA256SUMS)
        errors.push('browser · SHA256SUMS mismatch')
      const m=json(dir,reports[0])
      assert(m.commit===commit&&m.dirty===false,'manifest commit or dirty')
      assert(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(m.version)&&digest.test(m.core)&&digest.test(m.entry),'version, core or entry')
      baseline??=m
      for(const key of ['version','core','entry'])assert(m[key]===baseline[key],key+' mismatch')
      const packages=indexed(m.packages,'manifest')
      const tests=indexed(json(dir,reports[1]),'tests')
      const sums=m.packages.map(p=>p.sha256+'  '+p.file+'\n').join('')
      assert(read(dir,reports[2]).toString()===sums,'SHA256SUMS mismatch')
      for(const t of targets){
        try{
          const p=packages.get(t),r=tests.get(t)
          assert(p.file===t+'-'+m.version+'.zip'&&digest.test(p.sha256),'file or hash')
          assert(r.platform===platform&&r.arch===meta.arch,'platform or arch')
          assert(r.status==='PASS','status '+r.status)
          assert(r.version===m.version&&r.core_sha256===m.core&&r.sha256===p.sha256,'test version, core or SHA-256')
          hashes[t]??=p.sha256
          assert(hashes[t]===p.sha256,'cross-system SHA-256 mismatch')
          if(platform==='linux'){
            const bytes=read(dir,p.file)
            checkZip(bytes,p,m)
            archives[t]=bytes
          }
          const ui=/^\d+\./.test(r.lighting?.browser)&&r.disconnect?.browser==='PASS'
          cells[os][t]=ui?'PASS · UI PASS':'PASS · UI 未实测'
        }catch(e){fail(os+' / '+t,e)}
      }
    }catch(e){fail(os,e)}
  }
  if(!errors.length){
    const out=join(root,'candidates')
    try{
      fs.mkdirSync(out)
      for(const t of targets){
        const file=[t,baseline.version,commit.slice(0,10),run,attempt].join('-')+'.zip'
        fs.writeFileSync(join(out,file),archives[t],{flag:'wx'})
        assert(sha(read(out,file))===hashes[t],file+' copy mismatch')
        candidates[t]=file
      }
    }catch(e){fail('复制候选包',e)}
  }
  const rows=['## '+displayName.zh+' · '+(errors.length?'未通过，停止输出':'分发包验证 '+checks+'/'+checks),
    '','分发渠道与操作系统的组合仅用于验证包。宿主运行与主动接单需另行验收。','',commit+' · run '+run+' · attempt '+attempt,'',
    '|渠道|Windows|Ubuntu|macOS|宿主及版本|真实触发与建模|市场解析或审核|候选 ZIP 与 SHA-256|',
    '|---|---|---|---|---|---|---|---|']
  for(const t of targets){
    const link=errors.length?'不输出':candidates[t]+'<br>'+hashes[t]
    rows.push('|'+[channels[t],...Object.keys(systems).map(os=>cells[os][t]??'失败或缺项'),'未实测','未实测','未实测',link].join('|')+'|')
  }
  if(!errors.length)rows.push('','[三平台统一头像 · 512 × 512 PNG](https://github.com/'+repository+'/raw/'+commit+'/'+icon+')')
  rows.push('','仅验证独立技能包。客户端使用和平台审核需单独取证。')
  if(errors.length)rows.push('','请检查 internal 诊断归档并重跑整组任务。','',...errors.map(e=>'- '+e))
  return {errors,markdown:rows.join('\n')+'\n',files:errors.length?{}:candidates}
}

if(import.meta.main){
  const [mode,root,out]=process.argv.slice(2)
  const e=process.env
  const ctx={run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT,commit:e.GITHUB_SHA}
  if(mode==='record'){
    record(root,out,{...ctx,job:e.GITHUB_JOB,os:e.RUNNER_OS,platform:process.platform,arch:process.arch,node:process.version,status:e.JOB_STATUS})
  }else{
    assert.equal(mode,'summarize')
    const result=summarize(root,{...ctx,repository:e.GITHUB_REPOSITORY,success:e.VERIFIED==='true',browser:e.BROWSER_RESULT,browserSums:e.BROWSER_SUMS})
    console.log(result.markdown)
    if(e.GITHUB_STEP_SUMMARY)fs.appendFileSync(e.GITHUB_STEP_SUMMARY,result.markdown)
    if(result.errors.length)process.exitCode=1
    else if(e.GITHUB_OUTPUT)for(const [t,file] of Object.entries(result.files))
      fs.appendFileSync(e.GITHUB_OUTPUT,t+'='+join(root,'candidates',file)+'\n')
  }
}
