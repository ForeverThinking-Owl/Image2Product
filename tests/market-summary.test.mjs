import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {zip} from '../src/delivery/machine.mjs'
import {record,summarize} from '../scripts/market-summary.mjs'

const digest=b=>createHash('sha256').update(b).digest('hex')
const ctx={commit:'a'.repeat(40),run:'123',attempt:'2',success:true,browser:'success'}
const targets=['workbuddy','skillhub','qoder']
const dir=(root,os)=>join(root,'internal-123-2-'+os)
function fixture(t,edit){
  const root=fs.mkdtempSync(join(tmpdir(),'i2p-report-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  for(const [os,platform] of Object.entries({Windows:'win32',Linux:'linux',macOS:'darwin'})){
    const input=join(root,'raw-'+os)
    fs.mkdirSync(input)
    const meta={...ctx,os,platform,arch:os==='macOS'?'arm64':'x64',job:'verify',status:'success'}
    const entry=Buffer.from('entry'),skill=Buffer.from('skill')
    const m={version:'2.3.4',commit:ctx.commit,dirty:false,core:digest('core'),entry:digest(entry),packages:[]}
    const tests=[]
    for(const target of targets){
      const prefix=target==='skillhub'?'':'imagine2product/'
      const info={target,version:m.version,core:m.core,entry:m.entry,skill:digest(skill)}
      const bytes=zip({[prefix+'SKILL.md']:skill,[prefix+'scripts/i2p.mjs']:entry,
        [prefix+'scripts/manifest.json']:Buffer.from(JSON.stringify(info)),
        [prefix+'scripts/LICENSE.txt']:entry,[prefix+'scripts/THIRD-PARTY.txt']:entry})
      const file=target+'-'+m.version+'.zip',sha256=digest(bytes)
      fs.writeFileSync(join(input,file),bytes)
      m.packages.push({target,file,sha256,bytes:bytes.length})
      tests.push({target,version:m.version,core_sha256:m.core,platform,arch:meta.arch,sha256,status:'PASS',
        lighting:{browser:'NOT_RUN'},disconnect:{browser:'NOT_RUN'}})
    }
    if(os==='Linux')edit?.(m,tests,meta)
    fs.writeFileSync(join(input,'installation.log'),'diagnostic')
    fs.writeFileSync(join(input,'installation-tests.json'),JSON.stringify(tests))
    fs.writeFileSync(join(input,'release-manifest.json'),JSON.stringify(m))
    fs.writeFileSync(join(input,'SHA256SUMS'),m.packages.map(p=>p.sha256+'  '+p.file+'\n').join(''))
    record(input,dir(root,os),meta)
  }
  return root
}

test('9/9 preserves three single archives, NOT_RUN and no client claims',t=>{
  const root=fixture(t)
  const result=summarize(root,{...ctx,repository:'owner/test-repo',browserSums:digest(fs.readFileSync(join(dir(root,'Linux'),'SHA256SUMS')))})
  assert.deepEqual(result.errors,[])
  assert.deepEqual(Object.keys(result.files),targets)
  assert.match(result.markdown,/9\/9/)
  for(const name of ['WorkBuddy','腾讯 SkillHub','Qoder'])assert(result.markdown.includes('|'+name+'|'))
  assert(result.markdown.startsWith('## 妙造 · Imagine2Product · '))
  assert(result.markdown.includes('https://github.com/owner/test-repo/raw/'+ctx.commit+'/src/workspace/assets/imagine2product.png'))
  assert.equal(result.markdown.match(/UI 未实测/g).length,9)
  assert.equal(result.markdown.match(/未实测\|未实测\|未实测/g).length,3)
  for(const target of targets){
    const name=target+'-2.3.4.zip'
    for(const os of ['Windows','macOS'])assert(!fs.existsSync(join(dir(root,os),name)))
    assert.equal(result.files[target],target+'-2.3.4-aaaaaaaaaa-123-2.zip')
    assert.deepEqual(fs.readFileSync(join(root,'candidates',result.files[target])),fs.readFileSync(join(dir(root,'Linux'),name)))
  }
})
const cases=[
  ['额外系统报告',null,root=>fs.mkdirSync(dir(root,'duplicate'))],
  ['missing job',null,root=>fs.renameSync(dir(root,'Windows'),join(root,'old'))],
  ['duplicate',(_,r)=>r.push(r[0])],
  ['missing qoder',(_,r)=>r.pop()],
  ['manifest commit',m=>m.commit='b'.repeat(40)],
  ['run / attempt',(_,r,j)=>j.run='122'],
  ['attempt',(_,r,j)=>j.attempt='1'],
  ['platform or arch',(_,r)=>r[0].arch='wrong'],
  ['SHA-256 mismatch',(m,r)=>m.packages[0].sha256=r[0].sha256=digest('different')],
  ['core mismatch',m=>m.core=digest('different')],
  ['version mismatch',m=>m.version='2.3.5'],
  ['status FAIL',(_,r)=>r[1].status='FAIL'],
  ['verify failure',(_,r,j)=>j.status='failure'],
  ['checksum',null,root=>fs.appendFileSync(join(dir(root,'Windows'),'installation-tests.json'),' ')],
  ['ZIP size',null,root=>fs.appendFileSync(join(dir(root,'Linux'),'qoder-2.3.4.zip'),' ')]
]
for(const [label,edit,tamper] of cases)test('block '+label+' and retain diagnostics',t=>{
  const root=fixture(t,edit)
  const browserSums=digest(fs.readFileSync(join(dir(root,'Linux'),'SHA256SUMS')))
  tamper?.(root)
  const result=summarize(root,{...ctx,browserSums})
  assert(result.errors.some(e=>e.includes(label)),result.markdown)
  assert.match(result.markdown,/重跑整组/)
  assert.deepEqual(result.files,{})
  assert(!fs.existsSync(join(root,'candidates')))
  assert(fs.existsSync(join(dir(root,'Linux'),'installation.log')))
  if(label==='verify failure')assert(!fs.existsSync(join(dir(root,'Linux'),'qoder-2.3.4.zip')))
})

test('browser failure keeps diagnostics and blocks every candidate',t=>{
  const root=fixture(t)
  const result=summarize(root,{...ctx,browser:'failure'})
  assert.match(result.errors.join(' '),/browser/)
  assert.deepEqual(result.files,{})
  assert(!fs.existsSync(join(root,'candidates')))
  assert(fs.existsSync(join(dir(root,'Linux'),'installation.log')))
})

test('browser and matrix must have identical packages',t=>{
  const root=fixture(t)
  for(const browserSums of [undefined,digest('another attempt')]){
    const result=summarize(root,{...ctx,browserSums})
    assert.match(result.errors.join(' '),/browser · SHA256SUMS mismatch/)
    assert.deepEqual(result.files,{})
    assert(!fs.existsSync(join(root,'candidates')))
  }
})
