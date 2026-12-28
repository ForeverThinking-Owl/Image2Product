import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve,dirname,join,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {zip} from '../src/delivery/machine.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
process.chdir(root)
export const output=resolve(process.argv[2]||process.env.I2P_MARKET_OUTPUT||'../i2p-candidates')
const read=name=>fs.readFileSync(name)
const source=name=>name.endsWith('.f32')?read(name):Buffer.from(read(name).toString('utf8').replaceAll('\r\n','\n'))
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const sha=b=>createHash('sha256').update(b).digest('hex')
const json=o=>JSON.stringify(o,null,2)+'\n'
const sorted=o=>Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]))
const {version,license}=JSON.parse(read('package.json'))
const description='Build editable 3D prototypes from images or briefs. Inspect geometry, revise parts and export verified design files. Requires Node.js 24+ and authorized npm setup.'
const zh='从照片或描述建立可编辑三维原型，检查几何并修改零件。需本地 Node.js 24+ 和经授权的首次 npm 安装。'
const base='name: image2product\ndescription: '+description+'\nversion: '+version
const metadata={
  workbuddy:base+'\ndisplay_name: Image2Product 图片转三维产品原型\ndisplay_name_en: Image2Product — Editable 3D Prototypes\ndescription_zh: '+zh+'\ndescription_en: '+description+'\nauthor: ForeverThinking-Owl',
  skillhub:base+'\nslug: image2product\ndisplayName: Image2Product\nsummary: '+zh+'\ntags: [cad, design, prototyping]\nlicense: '+license+'\nhomepage: https://github.com/ForeverThinking-Owl/Image2Product',
  qoder:base.replace(description,zh+' 用于实物设计与模型修改，不用于普通图片编辑。 '+description)
}
const instructions=String(source('skills/image2product/SKILL.md')).split('## Design and evidence')
if(instructions.length!==2)throw Error('SKILL_SECTION_REQUIRED')
const start=instructions[0].slice(instructions[0].indexOf('# Image2Product'),instructions[0].indexOf('## Load from source'))+
'## Local skill\n\nResolve SKILL to the absolute directory of this installed SKILL.md. Verify scripts/i2p.mjs and scripts/manifest.json are present here. If missing, stop and request reimport of the complete archive. Never search parent directories for scripts. Check for duplicate skills and verify this entry with Node 24+ using node "SKILL/scripts/i2p.mjs" diagnose. Only with explicit permission run node "SKILL/scripts/i2p.mjs" install core --allow-install (or full for PDF). Requires npm, private writable cache, network on first installation unless cached, and permission for local execution and a loopback browser port. No installs during design jobs. Report setup errors to the user.\n\n'+
instructions[0].slice(instructions[0].indexOf('Run '+String.fromCharCode(96)+'node src/cli.mjs tools')).replaceAll('src/cli.mjs','"SKILL/scripts/i2p.mjs"')
const lock=JSON.parse(read('package-lock.json'))
const notices=Object.entries(lock.packages).filter(([k])=>k).map(([k,v])=>[k,v.version,v.license||'See installed package license'].join(' ')).join('\n')
const files={'THIRD-PARTY.txt':Buffer.from(notices+'\n')}
for(const path of ['LICENSE','package.json','package-lock.json',...fs.readdirSync('src',{recursive:true}).map(p=>'src/'+p.replaceAll('\\','/')).sort()]){
  const st=fs.lstatSync(path)
  if(st.isSymbolicLink())throw Error('LINK '+path)
  if(st.isDirectory()||path.startsWith('src/agent/dsh/'))continue
  if(!/^(LICENSE|package(-lock)?\.json|src\/(cli\.mjs|(agent|engineering|design|delivery|workspace)\/[\w./-]+\.(mjs|html|js|f32|json)))$/.test(path)||path.includes('/.'))throw Error('Unexpected resource '+path)
  files[path]=source(path)
}
const required=['src/cli.mjs','src/workspace/living-workspace.html','src/workspace/workspace-webgl2.js',
  'src/workspace/living-workspace.js','src/workspace/assets/ibl-manifest.json','src/workspace/assets/ibl-brdf.f32',
  ...['catalog','methods','knowledge','materials','workspace-search','tool_examples'].map(n=>'src/engineering/data/'+n+'.json')]
const ibl=JSON.parse(files['src/workspace/assets/ibl-manifest.json'])
for(const name of [ibl.brdf_file,...ibl.envs.flatMap(e=>[e.irr_file,e.pref_file])])required.push('src/workspace/assets/'+name)
for(const key of Object.keys(files).filter(k=>k.endsWith('.mjs')||k.endsWith('.js'))){
  for(const m of String(files[key]).matchAll(/(?:from\s*|import\(\s*|new URL\(\s*)['"](\.\.?\/[^'"]+\.(?:json|js|mjs|html|f32))['"]/g)){
    const path=resolve(dirname(key),m[1]).slice(root.length).replaceAll('\\','/')
    required.push(path)
  }
}
for(const path of required)if(!Object.hasOwn(files,path))throw Error('Missing runtime resource '+path)
const inputs=sorted(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha(v)])))
const core=sha(JSON.stringify(inputs))
const entry=source('scripts/market-entry.mjs')
const result={version,commit:git('rev-parse','HEAD'),dirty:!!git('status','--porcelain'),core,lock:inputs['package-lock.json'],inputs,
  builder:sha(read('scripts/markets.mjs')),skill_source:sha(read('skills/image2product/SKILL.md')),entry:sha(entry),packages:[]}
function write(name,bytes){
  const path=join(output,name)
  fs.mkdirSync(dirname(path),{recursive:true})
  if((fs.realpathSync(path.includes(sep)?dirname(path):output)+sep).startsWith(root))throw Error('External output required')
  if(fs.existsSync(path)){
    if(!read(path).equals(Buffer.from(bytes)))throw Error('Use a fresh output directory')
  }else fs.writeFileSync(path,bytes,{flag:'wx'})
}
export function build(){
  result.packages=[]
  if((output+sep).startsWith(root))throw Error('External output required')
  const logo=String(files['src/workspace/living-workspace.html']).match(/class="brand">\s*(<svg[^]*?<\/svg>)/)[1]
  write('qoder-icon.svg',logo.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" fill="#163F37" '))
  for(const [target,header] of Object.entries(metadata)){
    const skill=Buffer.from('---\n'+header+'\n---\n\n'+start+'## Design and evidence'+instructions[1].replace('from the checkout','via this installed entry'))
    const bundle={'SKILL.md':skill,'scripts/i2p.mjs':entry,'scripts/manifest.json':Buffer.from(json({target,version,core,header,files:inputs,entry:sha(entry),skill:sha(skill)}))}
    for(const [name,data] of Object.entries(files))bundle['scripts/runtime/'+name]=data
    const prefix=target==='skillhub'?'':'image2product/'
    const archive=zip(sorted(Object.fromEntries(Object.entries(bundle).map(([k,v])=>[prefix+k,v]))))
    const file=target+'-'+version+'.zip'
    if(target==='qoder'&&archive.length>20000000)throw Error('QODER_SIZE')
    write(file,archive)
    if(target==='skillhub')for(const [name,data] of Object.entries(bundle))write('skillhub/image2product/'+name,data)
    result.packages.push({target,file,prefix,header,sha256:sha(archive),bytes:archive.length,validation:'BUILT_ONLY',publication:'NOT_SUBMITTED'})
    const listing=target==='qoder'?`
## 上架信息

类型为技能（Skill），显示名称为 Image2Product，标识为 image2product。建议分类为设计工具，标签为 CAD、原型、三维设计。图标使用 qoder-icon.svg。

用法示例

- 根据这张参考图做可编辑的三维原型，把估算尺寸标出来。
- 请只调整我选中零件的表面颜色，保留尺寸和材质。

宿主负责读图与推理。脚本在本机保存设计与版本，首次安装从 npm 获取锁定依赖。请按宿主隐私设置处理敏感图片。缺少安装许可时停止操作。提交前补齐 qoder-self-test.md 中的真实对话证据。
`:''
    write(target+'.md','# Image2Product '+version+' · '+target+'\n\n'+zh+'\n\n'+description+
      '\n\n首次安装需允许脚本执行、联网下载依赖、写入私有缓存和使用本机回环端口。完整模式支持评审 PDF。\n\nAllow local execution, initial dependency download, private cache writes and a loopback port. Choose full for review PDF.\n\n更新内容包括独立入口、草稿同步、选区消息及外观编辑。只供评审，不授权生产。\n\nChanges include standalone setup, live draft synchronization, scoped requests and appearance edits. Review only. No production authorization.\n'+listing)
  }
  write('release-manifest.json',json(result))
  write('SHA256SUMS',result.packages.map(p=>p.sha256+'  '+p.file+'\n').join(''))
  return structuredClone(result)
}
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url))console.log(json(build().packages))
