"""Optional isolated browser regression using existing Playwright Chromium."""
import os,subprocess,sys,tempfile,time
from pathlib import Path
from playwright.sync_api import sync_playwright,TimeoutError

fixture="""import {createSession} from './src/agent/session.mjs'
const session=await createSession()
const {project_id}=await session.call('start_product',{brief:'Isolated automated UI fixture'})
const pieces=Array.from({length:4},(_,i)=>({id:'Q'+i,shape:'box',size_mm:[60,60,60],origin_mm:[0,0,i*60],cmf:{color_hex:'#997755',finish:'satin',roughness:.27,metalness:.5}}))

await session.call('create_candidate',{project_id,candidate_id:'trial',request_id:'create',label:'Test',parameters:{parts_spec:pieces}})
console.log((await session.call('open_living_workspace',{project_id})).workspace_url)
process.stdin.once('data',async()=>{await session.close();process.exit()})"""
temp=tempfile.TemporaryDirectory()
root=Path(temp.name)
shots=Path(sys.argv[1]) if len(sys.argv)>1 else root
shots.mkdir(exist_ok=True,parents=True)
server=subprocess.Popen(['node','--input-type=module','-e',fixture],
 cwd=Path(__file__).resolve().parents[1],env={**os.environ,'I2P_RUNS_ROOT':str(root/'store'),'I2P_HOME':str(root/'home'),'I2P_OFFLINE':'1'},
 stdout=subprocess.PIPE,stdin=subprocess.PIPE,encoding='utf8')
try:
 url=server.stdout.readline().strip()
 assert url.startswith('http://127.')
 with sync_playwright() as pl:
  b=pl.chromium.launch(args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
  page=b.new_page(viewport={'width':950,'height':760},locale='zh-CN',device_scale_factor=1.25)
  page.set_default_timeout(14500)
  req=[]
  page.on('response',lambda res:req.append([res.url.split('/')[-1].split('?')[0],res.status]) if res.request.method=='POST' else None)
  page.on('pageerror',lambda err:print(str(err).split('http')[0][:110]))
  page.add_init_script('window.confirm=()=>false')
  def shot(name):page.screenshot(path=shots/('workspace-'+name+'.png'))
  def click(sel):page.locator(sel).first.click()
  def wait(ms):page.wait_for_timeout(ms)
  def load():
   page.goto(url)
   page.wait_for_function("()=>window.__I2P_WORKSPACE__?.getDiagnostics()?.part_count>0")
   wait(450)
  load()
  # Effective CSS width at 125% browser zoom, then the same screen at 100%.
  for width,height in [(312,675),(390,844),(650,610),(651,611),(800,600),(850,760),(851,760),(950,760),(1024,760),(1280,800),(1728,972)]:
   page.set_viewport_size({'width':width,'height':height})
   page.locator('#productName').evaluate("el=>el.textContent='Long project title for narrow workspace'")
   page.locator('#ref').hover()
   metrics=page.evaluate("""()=>[innerWidth,document.documentElement.scrollWidth,
    document.querySelector('#export').getBoundingClientRect().right]""")
   assert max(metrics)<=width,metrics
   assert page.locator('#export').evaluate("el=>{let b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))}")
   print('title',metrics,flush=True)
  page.set_viewport_size({'width':950,'height':760})
  load()
  def diag():return page.evaluate("window.__I2P_WORKSPACE__.getDiagnostics()")
  def button(label):page.get_by_role('button',name=label,exact=True).first.click()
  def title():return page.locator('#decisionTitle').text_content()
  def api(code):return page.evaluate("()=>{const w=window.__I2P_WORKSPACE__;"+code+"}")
  def preview():
   click('#export');page.get_by_text('预览并确认提交草稿',exact=True).first.click()
  def ready():page.wait_for_function("()=>document.querySelector('#decision[open] #decisionActions button')")
  def close():page.wait_for_function("()=>!document.querySelector('#decision[open]')")
  page.set_viewport_size({'width':1280,'height':800})
  api('w.selectPart(0)')
  page.locator('#cmd').fill('test selection, no mutation')
  page.locator('#cmd').press('Enter');wait(400)
  load()
  s=api("return w.getState()")
  assert s['workspace_messages'][-1]['selection_context']['part_id']=='Q0'
  assert s['active_candidate']['draft_seq']==0
  print('selection request guarded',flush=True)
  err=api("return w.applyLocalEdit({op:'move_feature',target:{part_id:'Q1',feature_id:'absent'},delta_mm:[0,100]}).catch(e=>e.message)")
  print('invalid edit',err,flush=True)
  preview();ready();shot('failure')
  assert '先处理' in title();button('稍后');preview();ready();button('放弃失败的修改');ready();print(title(),flush=True);button('返回')
  before=len([x for x in req if x[0]=='preview-draft'])
  api('w.commitDraft();w.commitDraft()');ready()
  after=len([x for x in req if x[0]=='preview-draft'])
  assert after-before==1
  print('double submit',after-before,title(),flush=True);page.keyboard.press('Escape');close()
  page2=b.new_page(viewport={'width':950,'height':760},locale='zh-CN')
  page2.goto(url);page2.wait_for_function("()=>window.__I2P_WORKSPACE__?.getDiagnostics()?.part_count>0")
  preview();ready()
  page2.evaluate("()=>window.__I2P_WORKSPACE__.applyLocalEdit({op:'add_note',note:'independent edit'})")
  # Cross-tab invalidation must revoke the open action before a user can save it.
  page.locator('#decisionTitle',has_text='预览已失效').wait_for()
  print('two windows',title(),page.locator('#decisionText').inner_text(),flush=True)
  assert title()=='预览已失效'
  assert not page.get_by_role('button',name='确认保存为设计版本',exact=True).count()
  assert not any(n=='commit-draft' for n,c in req)
  shot('conflict');button('关闭')
  api("document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
  wait(400);preview();ready()
  print('context loss',title(),page.locator('#decisionText').inner_text(),flush=True)
  assert '需要处理' in title();shot('context');button('重新加载页面')
  page.wait_for_function("()=>window.__I2P_WORKSPACE__?.getDiagnostics()?.part_count>0");wait(350)
  print('recovered',diag()['part_count'],req,flush=True)
  page2.close()
  load()
  click('#structure');click('#explodeChk');wait(630)
  for w,h in [(390,844),(800,600),(950,760),(1280,800),(1920,900)]:
   page.set_viewport_size({'width':w,'height':h});wait(300)
   test=api("""w.setViewImmediate(.35,.36,1);let {usable:r,part_count:n}=w.getDiagnostics(),margin=1e6,hits=[];
    for(let i=0;i<n;i++){
     const id='Q'+i;
     for(let j=0;j<8;j++){
      let {clientX:x,clientY:y}=w.projectWorldToClient([(j&1)*60,((j>>1)&1)*60,(i+(j>>2))*60],id);
      margin=Math.min(margin,x-r.left,r.right-x,y-r.top,r.bottom-y)
     }
     let {clientX,clientY}=w.projectWorldToClient([30,30,(i+.5)*60],id)
     hits.push(w.pickAtClient(clientX,clientY)?.id)
    }
    w.setViewImmediate(.35,.36,1.25);
    let zoom=[0,n-1].map(i=>{let p=w.projectWorldToClient([30,30,(i+.5)*60],'Q'+i);return w.pickAtClient(p.clientX,p.clientY)?.id})
    w.setViewImmediate(.35,.36,1)
    return {r,margin,hits,zoom}""")
   assert test['margin']>=12 and test['hits']==['Q0','Q1','Q2','Q3'] and test['zoom']==['Q0','Q3']
   print('viewport',w,h,test,flush=True);shot('view'+str(w))
  page.set_viewport_size({'width':1280,'height':800});wait(350)
  api('w.selectPart(1)');click('#closePanel');wait(500)
  print('preserve',diag(),flush=True);assert diag()['selected']=='Q1' and diag()['explode']==1
  click('#light');click('#ref');click('#closePanel');wait(450)
  assert diag()['selected']=='Q1' and diag()['explode']==1
  meta=api("return w.getDraftMeta()")
  original=api('return w.getState().cmf_by_part')
  writes=len(req)
  def trial(index=1):
   # A pending snapshot can replace the palette between opening it and picking a chip.
   for attempt in range(3):
    if not page.locator('.mat > details').evaluate('el=>el.open'):click('.mat > details > summary')
    if not page.locator('.more-colors').evaluate('el=>el.open'):click('.more-colors summary')
    chip=page.locator('.mat button[data-hex]').nth(index-1)
    try:chip.click(timeout=2500)
    except TimeoutError:
     if attempt==2 or chip.is_visible():raise
     continue
    assert page.locator('.mat input[type=color]').input_value().lower()==chip.get_attribute('data-hex').lower()
    return
  trial();shot('trial')
  assert len(req)==writes
  assert api("return w.getDraftMeta()").get('draft_seq')==meta.get('draft_seq')
  print('trial writes',req,flush=True)
  click('.cmf-actions button');trial();button('核对更改');button('应用到草稿');close()
  print('applied',diag()['selected'],api('return w.getDraftMeta()'),flush=True)
  api('w.selectPart(2)');trial(2);button('核对更改');button('应用到草稿');close()
  click('#edit');shot('edit')
  page.get_by_text('撤销改色 · Q1',exact=False).first.click();wait(1800)
  print('appearance requests',req[writes:],flush=True)
  assert all(endpoint!='mesh' for endpoint,status in req[writes:])
  after=api('return w.getState().cmf_by_part')
  for key in original:
   if key=='Q2':
    assert after[key]['color_hex']!=original[key]['color_hex']
    for prop in ['material_id','finish','roughness','metalness']:assert after[key][prop]==original[key][prop]
   else:assert after[key]==original[key]
  print('undo',api('return w.getDraftMeta()'),flush=True);shot('undo')
  load()
  for fault in ['409','offline','bounds','slow']:
   def intercept(route):
    if fault=='409':return route.fulfill(status=409,json={'ok':False,'error':'STALE_REVISION'})
    if fault=='offline':return route.abort('internetdisconnected')
    if fault=='slow':time.sleep(.7)
    r=route.fetch();payload=r.json()
    if fault=='bounds':payload['bounds_mm']=[99,1,1]
    route.fulfill(response=r,json=payload)
   page.route('**/preview-draft',intercept)
   click('#review');wait(110)
   if fault=='slow':shot('slow')
   ready();print(fault,title(),page.locator('#decisionText').inner_text()[:72],flush=True);shot(fault)
   page.unroute('**/preview-draft')
   if fault=='slow':
    assert '待确认' in title();button('稍后')
   else:
    assert '需要处理' in title();button('关闭')
  assert not any(n=='reject-draft' for n,c in req)
  for reason in ['请保留 Q1 的材质','']:
   click('#review');ready();button('拒绝并反馈')
   page.locator('#reason').fill(reason);button('确认拒绝');ready()
   print('reject',title(),page.locator('#decisionText').inner_text(),flush=True)
   assert '已明确拒绝' in title();shot('feedback'+str(len(reason)));button('完成')
  click('#review');ready()
  def drop(route):
   r=route.fetch();print('commit server status',r.status,flush=True);route.abort()
  page.route('**/commit-draft',drop)
  button('确认保存为设计版本');ready()
  print('lost return',title(),flush=True);shot('recovered')
  assert '已保存 R1' in title()
  print(req,flush=True)
  assert api("return w.getState().current_revision.revision")==1
  assert len(api("return w.getState().decision_feedback"))==2
  b.close()
finally:
 server.stdin.write('close\n');server.stdin.flush();server.wait(timeout=8)
