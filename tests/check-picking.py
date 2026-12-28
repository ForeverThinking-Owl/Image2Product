from pathlib import Path
import os,sys,subprocess,tempfile,json
from playwright.sync_api import sync_playwright
os.chdir(Path(__file__).resolve().parents[1])
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
fixture="""import {createSession} from './src/agent/session.mjs'
const s=await createSession()
const {project_id}=await s.call('start_product',{brief:'Selection test'})
const holes=Array.from({length:128},(_,i)=>({id:'F'+(i+1),x:10+10*(i%16),y:10+10*Math.floor(i/16),face:'B',through:false,depth:3,diameter:4}))
await s.call('create_candidate',{project_id,candidate_id:'pick',request_id:'init',label:'Test',parameters:{display_name:'整'.repeat(32),parts_spec:[{id:'Q',shape:'box',size_mm:[170,90,8],holes}]}})
console.log((await s.call('open_living_workspace',{project_id})).workspace_url)
process.stdin.once('data',async()=>{await s.close();process.exit()})"""
with tempfile.TemporaryDirectory() as d:
 server=subprocess.Popen(['node','--input-type=module','-e',fixture],env={**os.environ,'I2P_HOME':d,'I2P_RUNS_ROOT':d+'/store'},stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding='utf8')
 try:
  u=server.stdout.readline().strip()
  assert u.startswith('http://127.')
  with sync_playwright() as pl:
   b=pl.chromium.launch(args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
   p=b.new_page(locale='zh-CN');p.set_default_timeout(45000)
   requests=[]
   p.on("response",lambda r:requests.append(r) if r.request.resource_type=='fetch' else None)
   p.goto(u);p.wait_for_function("()=>window.__I2P_WORKSPACE__?.getDiagnostics()?.part_count>0")
   def api(s):return p.evaluate('()=>{const w=window.__I2P_WORKSPACE__;return '+s+'}')
   for r in requests[:]:
    print('response',r.url.split('?')[0].split('/')[-1] if r.url.split('?')[0].split('/')[-1] in ('state','mesh') else 'other',r.status,len(r.body()))
   size=api('new TextEncoder().encode(JSON.stringify(w.getFeaturesByPart())).length')
   print('features',size)
   assert api('w.getFeaturesByPart().Q.features.length')==128
   assert size<126526
   assert api('w.getFeaturesByPart().Q.features.every(h=>h.min_sibling_web_mm===6)')
   for width in [312,390,650,651,800,850,851,950,1024,1280,1728]:
    for height in [600,610,611,900,760]:
     p.set_viewport_size({'width':width,'height':height})
     for title in ['A'*32,'B样例'*10,'短','客厅原木色五抽储物柜带圆形拉手和可调高度底脚第二次修改候选方案样']:
      p.locator('#productName').evaluate("(el,t)=>el.textContent=t",title)
      assert p.evaluate('document.documentElement.scrollWidth')<=width
     assert p.locator('#export').evaluate("e=>{const r=e.getBoundingClientRect();return r.right<=innerWidth&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"),(width,height)
    p.locator('#export').click()
    p.keyboard.press('Escape')
    print('width',width,p.evaluate('[document.documentElement.scrollWidth,document.querySelector("#export").getBoundingClientRect().right]'))
    if width==800:p.screenshot(path=out/'800.png')
   p.set_viewport_size({'width':1280,'height':800})
   for i,pitch,z in [(0,1.56,8),(0,-1.56,3),(63,-1.56,3),(127,-1.56,3)]:
    api(f'w.setViewImmediate(0,{pitch},1)');p.wait_for_timeout(300)
    pt=api(f'w.projectWorldToClient([{10+10*(i%16)},{10+10*(i//16)},{z}],"Q")')
    x,y=pt['clientX'],pt['clientY']
    hit=api(f'w.pickAtClient({x},{y})')
    p.mouse.click(x,y);p.wait_for_timeout(220)
    ctx=api('w.getSelectionContext()') or {}
    print('click',x,y,hit['hit_model_mm'],hit['feature_status'],ctx.get('status'),ctx.get('feature_id'),flush=True)
    assert ctx.get('feature_id')==(None if z==8 else 'F'+str(i+1))
    if z==8:
     assert ctx.get('status')=='PART_ONLY'
     err=api("w.applyLocalEdit({op:'move_feature',target:{part_id:'Q',feature_id:'F1'},delta_mm:[1,0]}).catch(e=>e.message)")
     assert 'UNRESOLVED' in err and api('w.getDraftMeta().draft_seq')==0,err
     print('wrong target rejected',err,flush=True)
    p.screenshot(path=out/f'{i}-{z}.png')
    if p.locator('#closePanel').is_visible():p.locator('#closePanel').click()
   en=b.new_page(locale='en-US')
   en.goto(u)
   en.wait_for_function("()=>window.__I2P_WORKSPACE__?.getDiagnostics()?.part_count>0")
   assert en.locator('#review').inner_text()=='Review'
   en.locator('#export').click()
   assert 'Review draft' in en.locator('#menu').inner_text()
   en.screenshot(path=out/'english.png')
   b.close()
 finally:
  server.stdin.write('close\n');server.stdin.flush();server.wait(timeout=10)
