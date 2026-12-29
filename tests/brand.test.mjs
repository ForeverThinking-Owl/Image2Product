import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {channels,displayName,slogan,icon} from '../scripts/brand.mjs'
import {plan} from '../scripts/market-entry.mjs'

const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n')
const json=file=>JSON.parse(read(file))

test('public copy uses the approved name and bilingual taglines',()=>{
  assert.deepEqual(displayName,{zh:'妙造 · Imagine2Product',en:'Imagine2Product'})
  assert.deepEqual(slogan,{zh:'从一句话、一张图开始，创造你的产品。',en:'From words or images to your own product.'})
  const readme=read('README.md'),skill=read('skills/imagine2product/SKILL.md')
  assert(readme.includes('<img src="'+icon+'"'))
  assert(readme.includes('<h1 align="center">'+displayName.zh+'</h1>'))
  assert(readme.includes('<strong>'+slogan.zh+'</strong><br>\n  <em>'+slogan.en+'</em>'))
  assert.match(skill,/^name: imagine2product$/m)
  assert(skill.includes('# '+displayName.zh+'\n\n**'+slogan.zh+'**\n\n*'+slogan.en+'*'))
  for(const file of [readme,skill,read('src/workspace/living-workspace.js')]){
    for(const phrase of Object.values(slogan))assert.equal(file.split(phrase).length,2,phrase)
  }
})

test('host descriptions and icons agree with lowercase machine identifiers',()=>{
  const plugin=json('plugin.json'),codex=json('.codex-plugin/plugin.json'),claude=json('.claude-plugin/plugin.json')
  const {description}=json('package.json')
  assert(description.startsWith(slogan.en+' '))
  for(const manifest of [plugin,codex,claude]){
    assert.equal(manifest.name,'imagine2product')
    assert.equal(manifest.description,description)
  }
  assert.equal(json('src/agent/dsh/package.json').description,description)
  const ui=codex.interface
  assert.deepEqual(plugin.extensions['com.openai'].interface,ui)
  assert(ui.longDescription.startsWith(slogan.zh+'\n'+slogan.en))
  assert.equal(ui.brandColor,'#163F37')
  for(const name of [ui.displayName,claude.displayName])assert.equal(name,displayName.zh)
  for(const path of [ui.composerIcon,ui.logo,claude.icon])assert.equal(path,'./'+icon)
})

test('all channels deliver only the approved 512px RGB icon as a binary resource',()=>{
  const png=readFileSync(icon)
  assert(png.length<500000)
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20),png[24],png[25]],[512,512,8,2])
  for(const channel of Object.keys(channels)){
    assert.equal(plan(channel,[icon])[icon].codec,'raw')
    assert.throws(()=>plan(channel,['src/workspace/assets/other.png']),/INVALID_SOURCE/)
  }
})

test('MCP advertises the local icon and title only on compatible protocol versions',t=>{
  const home=mkdtempSync(join(tmpdir(),'i2p-brand-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const {description,version}=json('package.json')
  for(const protocolVersion of ['2024-11-05','2025-03-26','2025-06-18','2025-11-25']){
    const input=JSON.stringify({jsonrpc:'2.0',method:'initialize',id:1,params:{protocolVersion}})+'\n'
    const {result}=JSON.parse(execFileSync(process.execPath,['src/cli.mjs','mcp'],{
      input,encoding:'utf8',env:{...process.env,I2P_HOME:home,I2P_RUNS_ROOT:join(home,'data'),I2P_OFFLINE:'1'}
    }))
    const info=result.serverInfo
    assert.equal(info.name,'imagine2product-ai-native')
    assert.equal(info.version,version)
    assert.equal(info.title,protocolVersion==='2024-11-05'||protocolVersion==='2025-03-26'?undefined:displayName.zh)
    if(protocolVersion==='2025-11-25'){
      assert.equal(info.description,description)
      assert(info.icons[0].src==='data:image/png;base64,'+readFileSync(icon).toString('base64'))
    }else assert.equal(info.icons,undefined)
  }
})

test('V2 stores keep their original marker and project directory across the rename',async t=>{
  const {prepareWorkspace}=await import('../src/design/storage.mjs')
  const {startProject,readHead}=await import('../src/design/store.mjs')
  for(const name of ['Imagine2Product','Image2Product']){
    const runs=mkdtempSync(join(tmpdir(),'i2p-store-'))
    t.after(()=>rmSync(runs,{recursive:true,force:true}))
    const meta='.'+name.toLowerCase(), marker=join(runs,meta+'-v2')
    if(name!=='Imagine2Product')writeFileSync(marker,name+'/2\n')
    await prepareWorkspace({runs})
    const {project_id}=await startProject(runs,{brief:'Storage fixture'})
    assert.equal((await readHead(runs,project_id)).base,join(runs,project_id,meta))
    assert.equal(read(marker),name+'/2\n')
    writeFileSync(join(runs,'.imagine2product-v2'),'invalid')
    await assert.rejects(prepareWorkspace({runs}),/INVALID_PROJECT_STORE/)
  }
})
