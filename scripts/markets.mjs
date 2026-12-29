import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve,dirname,join,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {channels,displayName,slogan,icon,avatar} from './brand.mjs'
import {packageProfiles,plan,numbers,decode,safeName,checkTree,isBinary} from './market-entry.mjs'
import {zip} from '../src/delivery/machine.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
process.chdir(root)
export const output=resolve(process.argv[2]||process.env.I2P_MARKET_OUTPUT||'../i2p-candidates')
const read=name=>fs.readFileSync(name)
const source=name=>isBinary(name)?read(name):Buffer.from(read(name).toString('utf8').replaceAll('\r\n','\n'))
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const sha=b=>createHash('sha256').update(b).digest('hex')
const json=o=>JSON.stringify(o,null,2)+'\n'
const sorted=o=>Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]))
const {version,license}=JSON.parse(read('package.json'))
const skillhubLicense=license==='SEE LICENSE IN LICENSE'?'SEE LICENSE IN scripts/LICENSE.txt':license
const description='Build editable 3D prototypes from images or briefs. Inspect geometry, revise parts and export verified design files. Requires Node.js 24+ and authorized npm setup.'
const zh='从照片或描述建立可编辑三维原型，检查几何并修改零件。需本地 Node.js 24+ 和经授权的首次 npm 安装。'
const overview='用 AI Agent 创建可编辑的三维原型。在浏览器里点选零件，直接在对话里改尺寸、位置或颜色。需本地 Node.js 24+ 和经授权的首次 npm 安装。'
const base='name: imagine2product\ndescription: '+description+'\nversion: '+version
const metadata={
  workbuddy:base+'\ndisplay_name: '+displayName.zh+'\ndisplay_name_en: '+displayName.en+'\ndescription_zh: '+slogan.zh+overview+'\ndescription_en: '+slogan.en+' '+description+'\nauthor: ForeverThinking-Owl',
  skillhub:base+'\nslug: imagine2product\ndisplayName: '+displayName.zh+'\nsummary: '+slogan.zh+overview+'\ntags: [cad, design, prototyping]\nlicense: '+skillhubLicense+'\nhomepage: https://github.com/ForeverThinking-Owl/Imagine2Product',
  qoder:base.replace(description,zh+' 用于实物设计与模型修改，不用于普通图片编辑。 '+description)
}
export function installedBody(markdown){
  const sections=markdown.split('## Design and evidence')
  if(sections.length!==2)throw Error('SKILL_SECTION_REQUIRED')
  const [intro,design]=sections
  const headings=[...intro.matchAll(/^# .+$/gm)]
  const connect=intro.indexOf('## Connect through available capabilities')
  const setup=intro.indexOf('## Load from source')
  const runner=intro.indexOf('When using a local runner, run `node src/cli.mjs tools')
  if(headings.length!==1||connect<=headings[0].index||setup<=connect||runner<=setup)
    throw Error('SKILL_SECTION_REQUIRED')
  // Keep the shared introduction regardless of its source title. Ship the approved display name.
  return '# '+displayName.zh+intro.slice(headings[0].index+headings[0][0].length,setup)+
    '## Local skill\n\nResolve SKILL to the absolute directory of this installed SKILL.md. Verify scripts/i2p.mjs and scripts/manifest.json are present here. If missing, stop and request reimport of the complete archive. Never search parent directories for scripts. Check for duplicate skills and verify this entry with Node 24+ using node "SKILL/scripts/i2p.mjs" diagnose. Only with explicit permission run node "SKILL/scripts/i2p.mjs" install core --allow-install (or full for PDF). Requires npm, private writable cache, network on first installation unless cached, and permission for local execution and a loopback browser port. No installs during design jobs. Report setup errors to the user.\n\n'+
    intro.slice(runner).replaceAll('src/cli.mjs','"SKILL/scripts/i2p.mjs"')+
    '## Design and evidence'+design.replace('from the checkout','via this installed entry')
}
const body=installedBody(String(source('skills/imagine2product/SKILL.md')))
const lock=JSON.parse(read('package-lock.json'))
const notices=Object.entries(lock.packages).filter(([k])=>k).map(([k,v])=>[k,v.version,v.license||'See installed package license'].join(' ')).join('\n')
const tracked=new Set(git('ls-files','-z','--','src').split('\0'))
const files={'THIRD-PARTY.txt':Buffer.from(notices+'\n')}
for(const path of ['LICENSE','package.json','package-lock.json',...fs.readdirSync('src',{recursive:true}).map(p=>'src/'+p.replaceAll('\\','/')).sort()]){
  safeName(path)
  const st=fs.lstatSync(path)
  if(st.isSymbolicLink())throw Error('LINK '+path)
  if(st.isDirectory()||path.startsWith('src/agent/dsh/'))continue
  if(path.startsWith('src/')&&!tracked.has(path))throw Error('UNTRACKED_RUNTIME_RESOURCE '+path)
  files[path]=source(path)
}
const required=[icon,'src/cli.mjs','src/workspace/living-workspace.html','src/workspace/workspace-webgl2.js',
  'src/workspace/living-workspace.js','src/workspace/assets/ibl-manifest.json','src/workspace/assets/ibl-brdf.f32',
  ...['catalog','methods','knowledge','materials','workspace-search','tool_examples'].map(n=>'src/engineering/data/'+n+'.json')]
const ibl=JSON.parse(files['src/workspace/assets/ibl-manifest.json'])
for(const name of [ibl.brdf_file,...ibl.envs.flatMap(e=>[e.irr_file,e.pref_file])])required.push('src/workspace/assets/'+name)
for(const key of Object.keys(files).filter(k=>k.endsWith('.mjs')||k.endsWith('.js'))){
  for(const m of String(files[key]).matchAll(/(?:from\s*|import\(\s*|new URL\(\s*)['"](\.\.?\/[^'"]+\.(?:json|js|mjs|html|f32|png))['"]/g)){
    const path=resolve(dirname(key),m[1]).slice(root.length).replaceAll('\\','/')
    required.push(path)
  }
}
for(const path of required)if(!Object.hasOwn(files,path))throw Error('Missing runtime resource '+path)
const inputs=sorted(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha(v)])))
const core=sha(JSON.stringify(inputs))
const entry=source('scripts/market-entry.mjs')
const result={version,commit:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain'),core,lock:inputs['package-lock.json'],inputs,
  builder:sha(read('scripts/markets.mjs')),skill_source:sha(read('skills/imagine2product/SKILL.md')),entry:sha(entry),packages:[]}
function write(name,bytes){
  const path=join(output,safeName(name))
  for(let p=path;;p=dirname(p)){
    if(fs.existsSync(p)&&fs.lstatSync(p).isSymbolicLink())throw Error('LINK '+p)
    if(p===output)break
    if(p===dirname(p))throw Error('Invalid output')
  }
  fs.mkdirSync(dirname(path),{recursive:true})
  if((fs.realpathSync(path.includes(sep)?dirname(path):output)+sep).startsWith(root))throw Error('External output required')
  if(fs.existsSync(path)){
    if(!read(path).equals(Buffer.from(bytes)))throw Error('Use a fresh output directory')
  }else fs.writeFileSync(path,bytes,{flag:'wx'})
}
export function build({portable=false}={}){
  result.packages=[]
  if((output+sep).startsWith(root))throw Error('External output required')
  let parent=output
  while(!fs.existsSync(parent))parent=dirname(parent)
  if((fs.realpathSync(parent)+sep).startsWith(root))throw Error('External output required')
  if(!portable){
    write(avatar,files[icon])
    write('qoder-icon.svg',source('docs/assets/imagine2product.svg'))
  }
  for(const [target,header] of Object.entries(portable?{portable:base}:metadata)){
    const skill=Buffer.from('---\n'+header+'\n---\n\n'+body)
    const {layout,prefix}=packageProfiles[target],resources=plan(target,Object.keys(inputs))
    const bundle={'SKILL.md':skill,'scripts/i2p.mjs':entry}
    for(const [name,record] of Object.entries(resources)){
      const raw=files[name],numeric=record.codec==='f32le-json'
      const published=numeric?numbers(raw):raw
      if(numeric&&!decode(published,raw.length).equals(raw))throw Error('FLOAT_ROUNDTRIP '+name)
      record.bytes=raw.length
      record.sha256=sha(published)
      bundle[record.path]=published
    }
    bundle['scripts/manifest.json']=Buffer.from(json({target,version,layout,core,header,files:inputs,resources,entry:sha(entry),skill:sha(skill)}))
    const archive=zip(sorted(Object.fromEntries(Object.entries(bundle).map(([k,v])=>[prefix+k,v]))))
    const file=(portable?'imagine2product-portable':target)+'-'+version+'.zip'
    if(target==='qoder'&&archive.length>20000000)throw Error('QODER_SIZE')
    write(file,archive)
    if(target==='skillhub')for(const [name,data] of Object.entries(bundle))write('skillhub/imagine2product/'+name,data)
    if(target==='skillhub')checkTree(join(output,'skillhub/imagine2product'),Object.keys(bundle))
    result.packages.push({target,file,prefix,layout,header,sha256:sha(archive),bytes:archive.length,validation:'BUILT_ONLY',publication:'NOT_SUBMITTED'})
    if(portable)continue
    const listing=target==='qoder'?`
## 上架信息

类型为技能（Skill），显示名称为 ${displayName.zh}，标识为 imagine2product。建议分类为设计工具，标签为 CAD、原型、三维设计。

用法示例

- 根据这张参考图做可编辑的三维原型，把估算尺寸标出来。
- 请只调整我选中零件的表面颜色，保留尺寸和材质。

宿主负责读图与推理。脚本在本机保存设计与版本，首次安装从 npm 获取锁定依赖。请按宿主隐私设置处理敏感图片。缺少安装许可时停止操作。提交前补齐 qoder-self-test.md 中的真实对话证据。
`:''
    write(target+'.md','# '+displayName.zh+' '+version+' · '+channels[target]+'\n\n**'+slogan.zh+'**\n\n*'+slogan.en+'*\n\n'+overview+'\n\n'+description+
      '\n\n市场头像 · Listing icon · ['+avatar+']('+avatar+')'+
      '\n\n首次安装需允许脚本执行、联网下载依赖、写入私有缓存和使用本机回环端口。完整模式支持评审 PDF。\n\nAllow local execution, initial dependency download, private cache writes and a loopback port. Choose full for review PDF.\n\n本次更新 · 工作区请求可核对接收与答复状态。仅在确认尚未发送且收到可信空闲通知后，才会复核并尝试恢复一次。仅有工具连接时请手动续接。结果不明时先核对原请求。升级后请检查 imagine2product 技能路径。设计文件只供评审，不授权生产。\n\nWhat changed · Check receipt and reply status for workspace requests. Only a proven unsent request can resume once after a trusted idle event and fresh checks. Tools-only sessions need manual continuation. Reconcile uncertain delivery first. Check the imagine2product skill path after upgrading. Review only. No production authorization.\n'+listing)
  }
  write(portable?'portable-manifest.json':'release-manifest.json',json(result))
  write(portable?'PORTABLE-SHA256SUMS':'SHA256SUMS',result.packages.map(p=>p.sha256+'  '+p.file+'\n').join(''))
  return structuredClone(result)
}
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url))console.log(json(build().packages))
