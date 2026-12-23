// Run from a clean checkout with dependencies preinstalled and external oracle data.
// A successful prototype cannot qualify an incomplete runtime or release path.
import {spawnSync} from 'node:child_process'
import {existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {delimiter,join,resolve} from 'node:path'
import {performance} from 'node:perf_hooks'

const root=fileURLToPath(new URL('../',import.meta.url))
if(!process.argv[2]||!process.argv[3])throw Error('Usage: npm run check:offline -- <external-oracle> <new-report-directory> [previous-installer expected-sha256]')
const oracle=resolve(process.argv[2]),out=resolve(process.argv[3])
mkdirSync(out)
const home=mkdtempSync(join(tmpdir(),'i2p-offline-'))
const env={SystemRoot:process.env.SystemRoot,USERPROFILE:home,HOME:home,TMPDIR:home,TEMP:home,TMP:home,
  PATH:'',I2P_HOME:join(home,'local'),I2P_LOCAL_WEB:'0',I2P_OFFLINE:'1',I2P_PYTHON:'no-interpreter-available',I2P_CAD_PYTHON:'no-interpreter-available'}
const gitBin=process.env.PATH.split(delimiter).find(dir=>dir&&existsSync(join(dir,process.platform==='win32'?'git.exe':'git')))
const results=[],blocks=[]
const document=join(out,'proofs')
const restricted=['--permission','--allow-worker','--allow-fs-read=*','--allow-fs-write='+home,'--allow-fs-write='+out,'--no-warnings']
const canvas=[...restricted,'--allow-addons']
function step(name,script,args=[],flags=restricted){
  const before=performance.now()
  const res=spawnSync(process.execPath,[...flags,'scripts/'+script+'.mjs',...args],{
    cwd:root,env:script==='build'?{...env,PATH:gitBin??''}:env,timeout:180000,encoding:'utf8',maxBuffer:32*1024**2,windowsHide:true
  })
  const err=[res.error?.message,res.stderr].filter(Boolean).join('\n')
  writeFileSync(join(out,name+'.log'),res.stdout??'')
  if(err)writeFileSync(join(out,name+'.err'),err.replaceAll(root,'<root>/').replaceAll(home,'<isolated-home>').replaceAll(out,'<results>').replaceAll(oracle,'<oracle>'))
  const ok=!res.error&&res.status===0
  results.push({name,ok,status:res.status,signal:res.signal,elapsed_ms:Math.round(performance.now()-before),
    childProcesses:flags.includes('--permission')?'denied':'node launcher'})
  console.log(name,ok?'PASS':'BLOCKED')
  if(!ok)blocks.push(name)
  return ok
}
try{
  step('version','version')
  step('skill','sync-dsh-skill',['--check'])
  step('oracle','check-baseline',[oracle])
  const built=step('build','build',[],[])
  const ready=built&&step('verify','build',['--verify'],[])
  if(ready){
    step('packages','package-local',['all'],[])
    step('archives','package-local',['all','--verify'],[])
    step('native','check-native',[oracle])
    step('bindings','check-panel-bindings',[oracle])
    step('stdio','check-stdio',[],[])
    step('history','check-history',[oracle])
    step('installer','check-install',process.argv[4]?[resolve(process.argv[4]),process.argv[5]]:[],[])
    const files=readdirSync(join(root,'dist'),{recursive:true})
    const dependencies=files.filter(v=>/\.(py|pyc|pyd|whl)$|(?:^|[\\/])(?:python\d*|pip\d*)(?:\.exe)?$/i.test(v))
    writeFileSync(join(out,'legacy-files.json'),JSON.stringify(dependencies,null,2))
    if(dependencies.length)blocks.push('LEGACY_FILES:'+dependencies.length)
  }else blocks.push('SKIPPED_RUNTIME_TESTS')
  step('solids','check-solids')
  step('sheet','check-pdf',[document],canvas)
  if(step('book','check-book',[document],canvas)){
    step('session','check-proof-session',[document],canvas)
    if(ready){
      step('workspace','check-workspace-draft',[document],canvas)
      step('casework','check-workspace-draft',[document,'casework'],canvas)
      step('profiles','check-workspace-draft',[document,'profiles'],canvas)
    }
    else blocks.push('SKIPPED_WORKSPACE')
  }
  else blocks.push('SKIPPED_PDF_SESSION')
  const commands=JSON.parse(readFileSync(join(root,'package.json'))).scripts
  for(const key of ['build:channels','build:installer','release','release:verify'])
    if(/python|\.py\b|pip\b/i.test(commands[key]))blocks.push('LEGACY_SCRIPT:'+key)
  // Real package/OS/host tests must be registered before this can qualify a candidate.
  if(!process.argv[4])blocks.push('UNVERIFIED_INSTALL_ROLLBACK')
  blocks.push('UNVERIFIED_REAL_HOSTS','UNVERIFIED_CROSS_PLATFORM','UNVERIFIED_PHYSICAL_PRINT','UNVERIFIED_FULL_FURNITURE_HANDOFF')
  const summary={schema:'i2p-migration-check/1',node:process.version,platform:process.platform,arch:process.arch,
    rollback:{provided:!!process.argv[4],expected_sha256:/^[a-f0-9]{64}$/.test(process.argv[5]??'')?process.argv[5]:null,
      verified:!!process.argv[4]&&results.some(r=>r.name==='installer'&&r.ok)},
    runtimePathEmpty:true,buildPath:'git directory only',workspace:'isolated',network:'not certified',results,blocks}
  writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2))
  if(blocks.length){console.error('NOT RELEASE READY',blocks.join(', '));process.exitCode=1}
}finally{rmSync(home,{recursive:true,force:true})}
