// Embedded by desktop.mjs. Only an explicit target or a menu choice edits a profile.
const windows=process.platform==='win32'
const profile=homedir()
const dshHome=process.env.DSH_HOME||path.join(profile,'.dsh')
const hosts={
  workbuddy:['WorkBuddy',path.join(profile,'.workbuddy','mcp.json')],
  pi:['Pi',path.join(process.env.PI_CODING_AGENT_DIR||path.join(profile,'.pi','agent'),'settings.json')],
  dsh:['DeepSeek Harness Desktop',path.join(dshHome,'profiles','desktop','package.json')],
  qwen:['Qwen Code',path.join(profile,'.qwen','settings.json')],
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
  const selected=options.connect??options.check??options.disconnect
  if(selected!==undefined){
    if(!Object.hasOwn(hosts,selected))throw Error('Use --detect for supported hosts')
    return selected
  }
  if(!options.setup)return null
  const ui=createInterface({input:process.stdin,output:process.stderr})
  try{
    console.error('Image2Product | Connect one agent')
    for(const [i,item] of choices.entries())console.error('  '+(i+1)+'  '+item.name+(item.profile?'  *':''))
    console.error('  0  Local workspace only')
    console.error('* Existing profile')
    console.error('Authorize installation in the selected profile. Keep host approval prompts enabled.')
    console.error('Quit DeepSeek Harness Desktop before selecting it.')
    console.error('Checks and panel calculations run locally. New workspaces start with sharing off. Choose a model in the host.')
    const answer=(await ui.question('Authorize installation [0-'+choices.length+'] > ')).trim()
    if(answer==='0')return null
    if(!/^[1-9]$/.test(answer)||Number(answer)>choices.length)throw Error('Setup cancelled')
    return choices[Number(answer)-1].id
  }finally{ui.close()}
}

// Early WorkBuddy installs predate profile-*.json. A name or a path alone
// never proves ownership. Verify receipts and files without running old code.
async function legacyWorkBuddy({target,server,entry,former,read}){
  const reject={error:'CUSTOM_CONFIG'}
  try{
    const receipt=JSON.parse(await read(path.join(home,'Config','.setup-workbuddy.json')))
    const backup=await read(target+'.i2p-previous.bak')
    if(!backup||receipt?.backup!==digest(backup))return reject
    const prior=JSON.parse(backup).mcpServers?.[former]
    const [launcher,version,pin,mode,...extra]=entry.args
    if(!Array.isArray(entry.args)||extra.length||mode!=='project-mcp'||launcher!==path.join(runtime,'workbuddy.mjs')||
      !/^[0-9][a-z0-9.-]*-[a-f0-9]{12}$/.test(version)||!/^[a-f0-9]{64}$/.test(pin)||
      receipt.build!==pin.slice(0,12)||entry.command!==process.execPath||entry.type!=='stdio'||
      !prior||prior.args?.[0]!==launcher||!isDeepStrictEqual({...prior,args:entry.args},entry))return reject
    const fields=['I2P_HOME','I2P_RUNS_ROOT','I2P_WORKSPACE','I2P_CONNECTOR']
    const allowed=[...fields,'I2P_LOCAL_WEB','I2P_OFFLINE','I2P_PYTHON','I2P_CAD_PYTHON']
    if(Object.keys(entry).some(k=>!['command','type','args','env'].includes(k))||
      fields.some(k=>entry.env[k]!==server.env[k])||
      Object.entries(entry.env).some(([k,v])=>!allowed.includes(k)||typeof v!=='string'))return reject
    const bridge=await read(server.args[0])
    const {current,previous}=namespaces()
    if(await read(launcher)!==bridge.replaceAll(current,previous).replaceAll(current.toLowerCase(),former))return reject
    const skill=path.join(runtime,'plugins',version,former+'-plugin','skills',former)
    const scripts=path.join(skill,'scripts')
    if(await fs.realpath(scripts)!==scripts||await clientDigest(scripts)!==pin)return reject
    const created=['SKILL.md','references/workflow.md']
    for(const name of created){
      const file=path.join(path.dirname(target),'skills',former,name)
      const content=await read(file)
      if(!content||await fs.realpath(file)!==file||digest(content)!==receipt.guides?.[name]||
        content!==await read(path.join(skill,name)))return {error:'CUSTOM_SKILL'}
    }
    return {created,legacyBuild:receipt.build,entry:digest(JSON.stringify(entry)),
      'SKILL.md':receipt.guides['SKILL.md'],'references/workflow.md':receipt.guides['references/workflow.md']}
  }catch{return reject}
}

async function bindProfile({host,target,server,plugin,check,launcher},locations){
  if(server)server.env.I2P_CONNECTOR=host
  const {previous}=namespaces(),former=previous.toLowerCase()
  let migrating=false
  const dir=path.dirname(target)
  if(host==='dsh'){
    const pkg=JSON.parse(await fs.readFile(target,'utf8'))
    if(pkg.dependencies?.['dsh-'+former])return {error:'CUSTOM_CONFIG'}
    const current=pkg.dependencies?.['dsh-image2product']
    if(current&&path.resolve(dir,current.replace(/^(link:|file:)/,''))===locations.dsh)return {profile:'unchanged'}
    if(check)return {profile:'needs_setup'}
    if(!launcher)return {error:'DSH_CLI_MISSING'}
    const args=['plugin','--profile','desktop','add',locations.dsh]
    const cmd=windows&&/\.(cmd|bat)$/i.test(launcher)
    if(cmd&&/[%"&|<>^!\r\n]/.test(launcher+locations.dsh))return {error:'CUSTOM_CONFIG'}
    const r=cmd?spawnSync(process.env.ComSpec,['/d','/s','/c','""'+launcher+'" plugin --profile desktop add "'+locations.dsh+'""'],
      {windowsVerbatimArguments:true,windowsHide:true,timeout:150000}):
      spawnSync(launcher,args,{windowsHide:true,timeout:150000})
    if(r.status!==0)return {error:'DSH_ADD_FAILED'}
    const result=await bindProfile({host,target,server,plugin,check:true},locations)
    return result.profile==='unchanged'?{profile:'installed'}:{error:'DSH_VERIFY_FAILED'}
  }
  async function read(file){
    const st=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(!st)return null
    if(!st.isFile()||st.nlink!==1||st.size>4*1024*1024)throw Error('CUSTOM_CONFIG')
    return fs.readFile(file,'utf8')
  }
  const jobs=[]
  const marker=path.join(path.dirname(locations.plugin), '..','..','profile-'+host+'.json')
  const markerText=await read(marker)
  const state=JSON.parse(markerText??'{}')
  const raw=await read(target)
  const remove=!!options.disconnect
  if(remove&&(!state.entry||state.owner!==plugin))return {error:'CUSTOM_CONFIG'}
  let body
  if(host==='codex'){
    const start='# Image2Product managed begin',end='# Image2Product managed end'
    const block=remove?'':[start,'[mcp_servers.image2product]','command = '+JSON.stringify(server.command),
      'args = '+JSON.stringify(server.args),'[mcp_servers.image2product.env]',
      ...Object.entries(server.env).map(([k,v])=>k+' = '+JSON.stringify(v)),end].join('\n')
    const existing=raw??''
    const priorStart='# '+previous+' managed begin',priorEnd='# '+previous+' managed end'
    const legacy=existing.includes(priorStart)
    const a=existing.indexOf(legacy?priorStart:start),closing=legacy?priorEnd:end,b=existing.indexOf(closing)
    if((a===-1)!==(b===-1)||a!==-1&&(b<a||!state.entry||state.entry!==digest(existing.slice(a,b+closing.length))))return {error:'CUSTOM_CONFIG'}
    const rest=a<0?existing:existing.slice(0,a)+existing.slice(b+closing.length)
    if(/mcp_servers.*image2product/i.test(rest)||rest.toLowerCase().split('\n').some(line=>line.includes('mcp_servers')&&line.includes(former)))return {error:'CUSTOM_CONFIG'}
    if(remove&&a<0)return {error:'CUSTOM_CONFIG'}
    body=remove?rest:a<0?existing+'\n'+block+'\n':existing.slice(0,a)+block+existing.slice(b+closing.length)
    // Remove the two separators inserted by this installer only for an intact final block.
    if(remove&&existing[a-1]==='\n'&&existing.slice(b+closing.length)==='\n')body=existing.slice(0,a-1)
    state.entry=digest(block)
  }else{
    const doc=JSON.parse(raw??'{}')
    if(!doc||typeof doc!=='object'||Array.isArray(doc))return {error:'CUSTOM_CONFIG'}
    const value=host==='pi'?plugin:server
    if(host==='pi'){
      const packages=doc.packages??=[]
      if(!Array.isArray(packages)||doc.mcpServers?.[former]||doc.mcpServers?.image2product)return {error:'CUSTOM_CONFIG'}
      const owned=k=>[former+'-plugin','image2product-plugin'].includes(path.basename(typeof k==='string'?k:k.source??''))
      if(packages.filter(owned).length>1)return {error:'CUSTOM_CONFIG'}
      const i=packages.findIndex(owned)
      if(i>=0&&digest(JSON.stringify(packages[i]))!==state.entry&&packages[i]!==plugin)return {error:'CUSTOM_CONFIG'}
      if(remove){
        if(i<0||digest(JSON.stringify(packages[i]))!==state.entry)return {error:'CUSTOM_CONFIG'}
        packages.splice(i,1)
      }else packages[i<0?packages.length:i]=plugin
    }else{
      const m=doc.mcpServers??={}
      if(typeof m!=='object'||Array.isArray(m))return {error:'CUSTOM_CONFIG'}
      const was=m[former]??m.image2product
      if(Object.hasOwn(m,former)){
        if(remove||Object.hasOwn(m,'image2product'))return {error:'CUSTOM_CONFIG'}
        if(host==='workbuddy'&&markerText===null){
          const proof=await legacyWorkBuddy({target,server,entry:m[former],former,read})
          if(proof.error)return proof
          Object.assign(state,proof)
        }
        if(digest(JSON.stringify(m[former]))!==state.entry)return {error:'CUSTOM_CONFIG'}
        delete m[former]
        migrating=true
      }
      if(host==='workbuddy'&&!remove&&state.legacyBuild){
        if(!was||digest(JSON.stringify(was))!==state.entry)return {error:'CUSTOM_CONFIG'}
        // Keep the verified installation's scoped settings on subsequent upgrades.
        server.type=was.type
        server.env={...server.env,...was.env}
      }
      if(m.image2product&&digest(JSON.stringify(m.image2product))!==state.entry&&JSON.stringify(m.image2product)!==JSON.stringify(value))return {error:'CUSTOM_CONFIG'}
      if(remove){
        if(!m.image2product||digest(JSON.stringify(m.image2product))!==state.entry)return {error:'CUSTOM_CONFIG'}
        delete m.image2product
      }else m.image2product=value
    }
    if(!remove)state.entry=digest(JSON.stringify(value))
    body=JSON.stringify(doc,null,2)+'\n'
    if(raw&&JSON.stringify(JSON.parse(raw))===JSON.stringify(doc))body=raw
  }
  if(host==='workbuddy'){
    for(const name of ['SKILL.md','references/workflow.md']){
      const prior=path.join(dir,'skills',former,name),content=await read(prior)
      if(content!==null){
        if(!migrating||!state.created?.includes(name)||digest(content)!==state[name])return {error:'CUSTOM_SKILL'}
        jobs.push([prior,content,null])
      }
      if(migrating&&state.legacyBuild&&content===null)return {error:'CUSTOM_SKILL'}
      const file=path.join(dir,'skills','image2product',name)
      const old=await read(file),next=await read(path.join(plugin,'skills','image2product',name))
      if(remove){
        if(old!==null&&digest(old)!==state[name])return {error:'CUSTOM_SKILL'}
        if(old!==null&&state.created?.includes(name))jobs.push([file,old,null])
        continue
      }
      if(migrating&&old!==null)return {error:'CUSTOM_SKILL'}
      if(old===null&&!(state.created??=[]).includes(name))state.created.push(name)
      if(old!==null&&old!==next&&digest(old)!==state[name])return {error:'CUSTOM_SKILL'}
      if(old!==next)jobs.push([file,old,next])
      state[name]=digest(next)
    }
  }
  if(raw!==body)jobs.push([target,raw,body])
  if(!jobs.length||check)return {profile:jobs.length?'needs_setup':'unchanged'}
  state.owner=plugin
  jobs.push([marker,markerText,remove?null:JSON.stringify(state)])
  const completed=[]
  async function swap(file,old,next){
    await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700})
    const tmp=file+'.'+randomUUID()
    try{
      if(next===null){
        if(await read(file)!==old)throw Error('CONFIG_CHANGED')
        await fs.unlink(file)
        return
      }
      await fs.writeFile(tmp,next,{flag:'wx',mode:0o600,flush:true})
      if(await read(file)!==old)throw Error('CONFIG_CHANGED')
      await fs.rename(tmp,file)
    }finally{await fs.rm(tmp,{force:true})}
  }
  try{
    for(const job of jobs){await swap(...job);completed.push(job)}
  }catch(e){
    for(const [file,old,next] of completed.reverse()){
      if(old===null){if(await read(file)===next)await fs.unlink(file)}
      else await swap(file,next,old)
    }
    throw e
  }
  return {profile:remove?'disconnected':'installed',migrated_from:migrating?state.legacyBuild:undefined}
}

async function connect(host,locations,entry,env,check){
  const target=hosts[host][1]
  const report={ok:false,host,target,...locations,stage:'workspace'}
  const cli=args=>{
    const r=spawnSync(process.execPath,[entry,...args],{env,encoding:'utf8',timeout:35000,windowsHide:true})
    if(r.status!==0)throw Error('LOCAL_SETUP_FAILED')
    return JSON.parse(r.stdout)
  }
  try{
    const server=cli(['mcp-config','--project']).mcpServers.image2product
    if(host==='workbuddy')server.args=[locations.launcher,path.basename(path.dirname(locations.plugin)),bundle.client,'project-mcp']
    const index=path.join(server.env.I2P_WORKSPACE,'index.html')
    const build=bundle.client.slice(0,12)
    const spec={host,target,server,index,build,plugin:locations.plugin,check,launcher:host==='dsh'?launcher():undefined}
    Object.assign(report,await bindProfile(spec,locations))
    if(report.error){
      report.next={
        MCP_ENVIRONMENT:'Check local workspace access and the desktop environment response. Host settings were not changed.',
        START_DSH_DESKTOP_ONCE:'Open DeepSeek Harness Desktop once, fully exit, then retry.',
        DSH_CLI_MISSING:'Locate resources/runtime/cli/bin/dsh in the desktop application (dsh.cmd on Windows). Set I2P_DSH_CLI to its absolute path.',
        DSH_ADD_FAILED:'Fully exit Desktop. Check plugin compatibility and the profile lock before retrying.',
        DSH_VERIFY_FAILED:'Check the desktop plugin list before retrying. The installation could not be confirmed.',
        CUSTOM_SKILL:'The existing Image2Product skill has local changes. Preserve it and reconcile SKILL.md and references/workflow.md before reconnecting.',
        CUSTOM_BACKUP:'Preserve the edited .i2p-previous.bak separately before reconnecting.',
        CUSTOM_CONFIG:'Existing custom configuration preserved. Review only the Image2Product entry.',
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
      report.disabled?'Enable Image2Product in the host if authorized.':
      report.observed?.stage==='workspace'?'A previous workspace call was recorded. Verify access in this session.':
      step+' Call i2p_project_continue with only {"project_id":"workspace"}.'

    return report
  }catch(error){
    report.error=['LOCAL_SETUP_FAILED','HOST_SETUP_FAILED'].includes(error.message)?error.message:'SETUP_FAILED'
    return report
  }
}
