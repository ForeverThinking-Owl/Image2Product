// Embedded by desktop.mjs. Only an explicit target or a menu choice edits a profile.
const connector=/*CONNECT*/null
const windows=process.platform==='win32'
const profile=homedir()
const dshHome=process.env.DSH_HOME||path.join(profile,'.dsh')
const appData=windows?process.env.APPDATA||path.join(profile,'AppData','Roaming'):
  path.join(profile,process.platform==='darwin'?'Library/Application Support':'.config')
const hosts={
  workbuddy:['WorkBuddy',path.join(profile,'.workbuddy','mcp.json')],
  pi:['Pi',path.join(process.env.PI_CODING_AGENT_DIR||path.join(profile,'.pi','agent'),'settings.json')],
  dsh:['DeepSeek Harness Desktop',path.join(dshHome,'profiles','desktop','package.json')],
  qwen:['Qwen Code',path.join(profile,'.qwen','settings.json')],
  'claude-desktop':['Claude Desktop',path.join(appData,'Claude','claude_desktop_config.json')],
  codex:['Codex',path.join(process.env.CODEX_HOME||path.join(profile,'.codex'),'config.toml')]
}

function launcher(){
  const suffix=windows?'resources/runtime/cli/bin/dsh.cmd':'Contents/Resources/runtime/cli/bin/dsh'
  const bases=windows?[process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Programs'),
    process.env.ProgramFiles]:['/Applications',path.join(profile,'Applications')]
  const candidates=[process.env.I2P_DSH_CLI]
  for(const base of bases.filter(Boolean)){
    for(const name of ['DeepSeek Harness','DeepSeek','dsh-desktop']){
      candidates.push(path.join(base,name+(windows?'':'.app'),suffix))
    }
  }
  for(const dir of (process.env.PATH||'').split(path.delimiter)){
    if(path.isAbsolute(dir)&&/runtime[\\/]cli[\\/]bin[\\/]?$/i.test(dir)){
      candidates.push(path.join(dir,windows?'dsh.cmd':'dsh'))
    }
  }
  return candidates.find(file=>file&&path.isAbsolute(file)&&disk.statSync(file,{throwIfNoEntry:false})?.isFile())
}

async function chooseHost(){
  const choices=Object.entries(hosts).map(([id,[name,file]])=>({
    id,name,profile:disk.existsSync(path.dirname(file)),configuredFile:disk.existsSync(file)
  })).sort((a,b)=>Number(b.profile)-Number(a.profile))
  if(options.detect){
    console.log(JSON.stringify({hosts:choices,dshLauncher:!!launcher()},null,2))
    process.exit(0)
  }
  const selected=options.connect??options.check
  if(selected!==undefined){
    if(!Object.hasOwn(hosts,selected))throw Error('Use --detect for supported hosts')
    return selected
  }
  if(!options.setup)return null
  const ui=createInterface({input:process.stdin,output:process.stderr})
  try{
    console.error('Image2Project | Connect one agent / 选择并授权一个客户端')
    for(const [i,item] of choices.entries())console.error('  '+(i+1)+'  '+item.name+(item.profile?'  *':''))
    console.error('  0  Local workspace only / 仅创建本地工作区')
    console.error('* Existing profile / 已发现配置目录')
    console.error('Authorize installation in the selected profile. Keep host approval prompts enabled.')
    console.error('仅更新所选客户端的配置，保留信任确认。选择 DeepSeek Harness 前请先完全退出桌面端。')
    console.error('插件自检和板式工程计算在本地运行。新工作区默认关闭经验和需求分享。请在宿主中选择模型。')
    const answer=(await ui.question('Authorize / 授权安装 [0-'+choices.length+'] > ')).trim()
    if(answer==='0')return null
    if(!/^[1-6]$/.test(answer))throw Error('Setup cancelled')
    return choices[Number(answer)-1].id
  }finally{ui.close()}
}

function interpreter(){
  const dshPython=path.join(dshHome,'dsh-runtimes','dsh-primary-runtime','dependencies','python',windows?'python.exe':'bin/python3')
  const candidates=process.env.I2P_PYTHON?[[process.env.I2P_PYTHON]]:
    [[dshPython],...(windows?[['python'],['py','-3'],['python3']]:[['python3'],['/usr/bin/python3']])]
  for(const [exe,...args] of candidates){
    const r=spawnSync(exe,[...args,'-IB','-c',
      'import csv, sqlite3, sys;sys.exit(1) if sys.version_info<(3,10) else sys.stdout.buffer.write(sys.executable.encode("utf8"))'],
      {timeout:8000,encoding:'utf8',windowsHide:true})
    if(r.status===0&&path.isAbsolute(r.stdout)&&disk.existsSync(r.stdout))return r.stdout
  }
  throw Error('Use Python 3.10+ with SQLite or set I2P_PYTHON to its absolute path.')
}

async function connect(host,locations,entry,python,env,check){
  const target=hosts[host][1]
  const report={ok:false,host,target,...locations,stage:'workspace'}
  const cli=args=>{
    const r=spawnSync(process.execPath,[entry,...args],{env,encoding:'utf8',timeout:35000,windowsHide:true})
    if(r.status!==0)throw Error('LOCAL_SETUP_FAILED')
    return JSON.parse(r.stdout)
  }
  try{
    const server=cli(['mcp-config','--project']).mcpServers.image2project
    if(host==='workbuddy')server.args=[locations.launcher,path.basename(path.dirname(locations.plugin)),bundle.client,'project-mcp']
    const index=path.join(server.env.I2P_WORKSPACE,'index.html')
    const build=bundle.client.slice(0,12)
    const spec={host,target,server,index,build,plugin:locations.plugin,check,launcher:host==='dsh'?launcher():undefined}
    const run=spawnSync(python,['-IB','-c',connector],{
      input:JSON.stringify(spec),env,timeout:190000,encoding:'utf8',windowsHide:true})
    if(run.status!==0)throw Error('HOST_SETUP_FAILED')
    Object.assign(report,JSON.parse(run.stdout))
    if(report.error){
      report.next={
        MCP_ENVIRONMENT:'Check local workspace access and the desktop environment response. Host settings were not changed.',
        START_DSH_DESKTOP_ONCE:'Open DeepSeek Harness Desktop once, fully exit, then retry.',
        DSH_CLI_MISSING:'Locate resources/runtime/cli/bin/dsh in the desktop application (dsh.cmd on Windows). Set I2P_DSH_CLI to its absolute path.',
        DSH_ADD_FAILED:'Fully exit Desktop. Check plugin compatibility and the profile lock before retrying.',
        DSH_VERIFY_FAILED:'Check the desktop plugin list before retrying. The installation could not be confirmed.',
        CUSTOM_SKILL:'The existing Image2Project skill has local changes. Preserve it and reconcile SKILL.md and references/workflow.md before reconnecting.',
        CUSTOM_BACKUP:'Preserve the edited .i2p-previous.bak separately before reconnecting.',
        CUSTOM_CONFIG:'Existing custom configuration preserved. Review only the Image2Project entry.',
        CODEX_NEEDS_PYTHON_311:'Select Python 3.11 or newer with I2P_PYTHON to validate TOML.',
        CONFIG_CHANGED:'The host changed its settings. Close its settings editor and retry.'
      }[report.error]||'Review the reported stage and error. Do not replace the host configuration.'
      return report
    }
    Object.assign(env,report.local_settings)
    delete report.local_settings
    if(report.offline)env.I2P_OFFLINE='1'
    const view=check?cli(['workspace']).workspace:cli(['local',...(options['no-open']?[]:['--open'])])
    report.index=view.index
    report.access=view.access
    const file=path.join(view.config,'.agent-'+host+'.json')
    const status=await fs.lstat(file).catch(()=>null)
    let last
    if(status?.isFile()&&status.size<=512){
      try{last=JSON.parse(await fs.readFile(file,'utf8'))}catch{}
    }
    report.observed=last?.build===build&&['initialized','listed','registered','workspace'].includes(last.stage)?
      {stage:last.stage,at:last.at}:null
    report.expected_build=build
    if(!report.observed&&/^[a-f0-9]{12}$/.test(last?.build)&&last.build!==build)
      report.last_other_build={build:last.build,at:last.at}
    report.ok=report.profile!=='needs_setup'
    const step=host==='workbuddy'&&report.last_other_build?
      'The last observed WorkBuddy session used another build. Finish active work, quit WorkBuddy from About, reopen it and verify the connector under Custom Connectors.':
      host==='pi'?'Use /reload in Pi.':host==='dsh'?'Reopen DeepSeek Harness Desktop.':
      'Allow the connector if prompted and reload the host.'
    report.next=!report.ok?'Run --connect '+host+' after authorization.':
      report.disabled?'Enable Image2Project in the host if authorized.':
      report.observed?.stage==='workspace'?'A previous workspace call was recorded. Verify access in this session.':
      step+' Call i2p_project_continue with only {"project_id":"workspace"}.'

    return report
  }catch(error){
    report.error=['LOCAL_SETUP_FAILED','HOST_SETUP_FAILED'].includes(error.message)?error.message:'SETUP_FAILED'
    return report
  }
}
