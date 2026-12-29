import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rename,rm,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {readHead} from '../src/design/store.mjs'
import {reconcileRequests} from '../src/design/state.mjs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'

async function fixture(t){
  const base=await mkdtemp(join(tmpdir(),'i2p-receipt-'))
  const env={...process.env,I2P_HOME:base,I2P_RUNS_ROOT:join(base,'store'),I2P_OFFLINE:'1'}
  const s=await createSession({env})
  t.after(async()=>{await s.close();await rm(base,{recursive:true,force:true,maxRetries:4})})
  const {project_id}=await s.call('start_product',{brief:'Isolation'})
  const candidate_id='draft',target={project_id,candidate_id}
  await s.call('create_candidate',{...target,request_id:randomUUID(),label:'draft',parameters:{
    parts_spec:['A','B'].map((id,i)=>({id,role:'member',shape:'box',size_mm:[30,25,9],origin_mm:[40*i,0,0],cmf:{color_hex:'#997755'}}))}})
  const {workspace_url}=await s.call('open_living_workspace',{project_id})
  const post=async(path,data={})=>(await fetch(new URL(path,workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},body:JSON.stringify({project_id,...data})})).json()
  const {draft_seq,draft_digest}=await post('state')
  const guard={expected_revision:0,expected_revision_sha256:'',expected_draft_seq:draft_seq,expected_draft_digest:draft_digest}
  async function message(){
    const request_id=randomUUID(),owner=randomUUID()
    const body={request_id,message:'edit',selection_context:{candidate_id,revision:0,revision_sha256:'',draft_seq,draft_digest,scope:'part',part_id:'A'}}
    assert.ok((await post('chat',body)).ok)
    assert.ok((await post('chat',body)).ok)
    assert.equal((await post('chat',{...body,message:'other'})).error,'REQUEST_ID_CONFLICT')
    const receipt=(status,extra={})=>s.call('workspace_receipt',{project_id,request_id,owner,status,...extra})
    const args={...target,...guard,request_id,request_owner:owner}
    const edit=(color_hex='#224466',extra={})=>s.call('update_parameter',{...args,local_op:{op:'set_appearance',target:{part_id:'A'},color_hex},...extra})
    return {receipt,args,edit,owner}
  }
  return {s,post,message,guard,env,...await message()}
}
test('unclaimed edits are rejected',async t=>{
  const {edit}=await fixture(t)
  await assert.rejects(edit(),/REQUEST_LEASE_REQUIRED/)
})
test('satisfied request has a durable proof and no edit',async t=>{
  const {edit,receipt,post}=await fixture(t)
  await receipt('RECEIVED')
  await assert.rejects(receipt('DONE'),/NO_RECORDED_EDIT/)
  assert.ok((await edit('#997755')).unchanged)
  assert.equal((await receipt('DONE')).item.outcome,'SATISFIED')
  const state=await post('state')
  assert.equal(state.draft_seq,0);assert.deepEqual(state.edit_log,[])
})
test('scope is checked across operations, conflicts are not modeling failures',async t=>{
  const {s,args,receipt,edit,post}=await fixture(t)
  await receipt('RECEIVED')
  await assert.rejects(s.call('assign_material',{...args,part_id:'B',cmf_color_hex:'#112233'}),/SELECTION/)
  await assert.rejects(s.call('update_parameter',{...args,changes:{width_scale:2}}),/SELECTION/)
  await assert.rejects(edit(undefined,{local_op:{op:'set_appearance',target:{part_id:'B'},color_hex:'#112233'}}),/SELECTION/)
  assert.equal((await post('state')).last_local_failure,null)
  const material={...args,part_id:'A',cmf_color_hex:'#112233'}
  assert.ok((await s.call('assign_material',material)).ok)
  await assert.rejects(edit(),/CONFLICT/)
  assert.equal((await receipt('DONE')).item.outcome,'DRAFT_WRITTEN')
  assert.equal((await post('state')).state.cmf_by_part.B.color_hex,'#997755')
})
test('waiting needs a preview, generations fence expired claims',async t=>{
  const {receipt,edit}=await fixture(t)
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  await receipt('RECEIVED')
  await assert.rejects(receipt('AWAITING_CONFIRMATION'),/PREVIEW_REQUIRED/)
  t.mock.timers.tick(120001)
  await assert.rejects(edit(),/LEASE_REQUIRED/)
  const owner=randomUUID()
  const {item}=await receipt('RECEIVED',{owner})
  assert.equal(item.claim_generation,2)
  await assert.rejects(edit(),/LEASE_REQUIRED/)
  await assert.rejects(edit(undefined,{request_owner:owner,claim_generation:1}),/LEASE_REQUIRED/)
  await edit(undefined,{request_owner:owner,claim_generation:2})
})
test('interrupted receipt, stale sibling, and changes replay',async t=>{
  const {s,receipt,args,post,message,env}=await fixture(t)
  const sibling=await message()
  await receipt('RECEIVED');await sibling.receipt('RECEIVED')
  const change={...args,changes:{part_patches:{A:{cmf:{color_hex:'#553311'}}}}}
  assert.ok((await s.call('update_parameter',change)).ok)
  const other=await createSession({env})
  try{
    assert.ok((await other.call('update_parameter',change)).replayed)
    await assert.rejects(sibling.edit(),/STALE/)
    assert.equal((await receipt('DONE')).item.outcome,'DRAFT_WRITTEN')
    const state=await post('state')
    assert.equal(state.edit_log.length,1);assert.equal(state.last_local_failure,null)
  }finally{await other.close()}
})

test('waiting remains bound to the user decision after lease expiry',async t=>{
  const {receipt,edit,args,post}=await fixture(t)
  await receipt('RECEIVED')
  await receipt('PROCESSING')
  assert.equal((await receipt('RECEIVED')).item.status,'PROCESSING')
  const changed=await edit()
  const guard={candidate_id:args.candidate_id,expected_revision:0,expected_revision_sha256:'',
    expected_draft_seq:changed.draft_seq,expected_draft_digest:changed.draft_digest}
  const {decision_id,preview_sha256}=await post('preview-draft',guard)
  assert.ok(decision_id)
  await assert.rejects(receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256:'wrong'}),/PREVIEW_REQUIRED/)
  await receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256})
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  t.mock.timers.tick(121000)
  await assert.rejects(receipt('RECEIVED',{owner:randomUUID()}),/AWAITING_USER/)
  await assert.rejects(receipt('DONE'),/AWAITING_USER/)
  // This workspace belongs only to fixture(t), never to an installed client.
  assert.ok((await post('reject-draft',{...guard,decision_id,preview_sha256,reason:'test'})).rejected)
  await assert.rejects(receipt('DONE'),/AWAITING_USER/)
  assert.equal((await receipt('FAILED')).item.decision_status,'REJECTED')
})
test('simultaneous claims, changed arguments and nested property order',async t=>{
  const {receipt,args,s}=await fixture(t)
  const owners=[args.request_owner,randomUUID()]
  const claims=await Promise.allSettled(owners.map(owner=>receipt('RECEIVED',{owner})))
  assert.equal(claims.filter(x=>x.status==='fulfilled').length,1)
  const request_owner=owners[claims.findIndex(x=>x.status==='fulfilled')]
  const write=cmf=>s.call('update_parameter',{...args,request_owner,local_op:{op:'set_appearance',target:{part_id:'A'},cmf}})
  await write({roughness:.7,color_hex:'#123456'})
  assert.ok((await write({color_hex:'#123456',roughness:.7})).replayed)
  await assert.rejects(write({color_hex:'#123456',roughness:.8}),/CONFLICT/)
  const inbox=await s.call('get_product_state',{project_id:args.project_id,detail_level:'inbox'})
  assert.equal(inbox.items[0].result.outcome,'DRAFT_WRITTEN')
  assert.equal(inbox.items[0].result.draft_seq,1)
})

for(const late of [true,false])for(const action of ['commit','reject'])test('A fresh inbox reconciles '+(late?'late ':'bound ')+action+' once',async t=>{
  const {post,args,receipt,edit,env}=await fixture(t)
  await receipt('RECEIVED')
  const result=await edit()
  const guard={candidate_id:args.candidate_id,expected_revision:0,expected_revision_sha256:'',
    expected_draft_seq:result.draft_seq,expected_draft_digest:result.draft_digest}
  const {decision_id,preview_sha256}=await post('preview-draft',guard)
  if(!late)await receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256})
  const fresh=await createSession({env})
  t.after(()=>fresh.close())
  const inbox=()=>fresh.call('get_product_state',{project_id:args.project_id,detail_level:'inbox'})
  if(!late)assert.equal((await inbox()).items[0].status,'AWAITING_CONFIRMATION')
  assert.ok((await post(action+'-draft',{...guard,decision_id,preview_sha256,confirmed:true,reason:'fixture'})).ok)
  if(late)assert.equal((await receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256})).item.decision_id,decision_id)
  assert.deepEqual((await inbox()).items,[])
  const current=await post('state'),[item]=current.state.workspace_messages
  assert.equal(item.request_id,args.request_id)
  assert.equal(item.status,action==='commit'?'DONE':'FAILED')
  assert.equal(item.decision_status,action==='commit'?'ANSWERED':'REJECTED')
  assert.equal(current.state.current_revision.revision,Number(action==='commit'))
  assert.equal((await post('stamp')).stamp,current.stamp)
})

test('a late receipt for a closed draft needs the exact claimant and verified preview',async t=>{
  const {post,receipt,args,edit}=await fixture(t)
  await receipt('RECEIVED')
  const change=await edit()
  assert.equal((await receipt('DONE')).item.outcome,'DRAFT_WRITTEN')
  const guard={candidate_id:args.candidate_id,expected_revision:0,expected_revision_sha256:'',
    expected_draft_seq:change.draft_seq,expected_draft_digest:change.draft_digest}
  const {decision_id,preview_sha256}=await post('preview-draft',guard)
  const bind=extra=>receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256,...extra})
  await assert.rejects(bind(),/PREVIEW_REQUIRED/)
  assert((await post('reject-draft',{...guard,decision_id,preview_sha256,reason:'fixture'})).rejected)
  await assert.rejects(bind({owner:randomUUID()}),/CLAIM_REQUIRED/)
  await assert.rejects(bind({claim_generation:2}),/CLAIM_REQUIRED/)
  await assert.rejects(bind({preview_sha256:'wrong'}),/PREVIEW_REQUIRED/)
  assert.equal((await post('state')).state.workspace_messages[0].decision_id,undefined)
  for(let i=0;i<2;i++){
    const {item}=await bind()
    assert.equal(item.decision_status,'REJECTED')
    assert.equal(item.outcome,'DRAFT_WRITTEN')
  }
  assert.equal((await post('state')).state.current_revision.revision,0)
})

test('stamps track nested replacements and removal across a terminated writer',async t=>{
  const {env,args,post}=await fixture(t)
  const {base}=await readHead(env.I2P_RUNS_ROOT,args.project_id)
  const dir=join(base,'ai-native','studies','independent')
  await mkdir(dir,{recursive:true})
  const file=join(dir,'item.json')
  const stamp=async()=>(await post('stamp')).stamp
  const initial=await stamp()
  await writeFile(file,'{}')
  const first=await stamp()
  assert.notEqual(first,initial)
  const child=spawnSync(process.execPath,['--input-type=module','-e',[
    "import {locked,atomic} from './src/design/journal.mjs'",
    "await locked(process.env.I2P_RUNS_ROOT,process.argv[1],async()=>{",
    "  await atomic(process.argv[2],Buffer.from('[]'))",
    "  process.exit(17)",
    "})"
  ].join('\n'),args.project_id,file],{env,windowsHide:true,timeout:20000})
  assert.equal(child.status,17,child.stderr?.toString())
  const replaced=await stamp()
  assert.notEqual(first,replaced)
  await rename(file,file+'.retired')
  assert.notEqual(await stamp(),replaced)
  const stable=await stamp()
  await post('state')
  assert.equal(await stamp(),stable)
})

test('missing or mismatched proof never closes a waiting request',async()=>{
  const item={request_id:'ticket',project_id:'project',selection_context:{candidate_id:'candidate',
    revision:0,revision_sha256:''},status:'AWAITING_CONFIRMATION',decision_id:'decision',preview_sha256:'preview',
    op_id:'op',outcome:'DRAFT_WRITTEN'}
  const d={decision_id:'decision',kind:'COMMIT_REVISION_APPROVAL',candidate_id:'candidate',expected_revision:0,
    expected_revision_sha256:'',draft_digest:'draft',draft_seq:1,preview_sha256:'preview',status:'REJECTED',
    actor:'workspace_user',answered_at:'fixture'}
  const proof={hash:'expected',draft_digest:'draft',draft_seq:1,op_id:'op',outcome:'DRAFT_WRITTEN'}
  const unbound={...item,status:'PROCESSING',decision_id:null,preview_sha256:null}
  await reconcileRequests({doc:{project_id:'project'}},{claims:{ticket:{owner:'host',generation:1}},workspace_messages:[unbound]},
    {pending:[d,{...d,decision_id:'second'}],records:[]},[],
    [{candidate_id:'candidate',edit_log:[{op_id:'op',request_id:'ticket',seq:1}],request_results:{ticket:proof}}])
  assert.equal(unbound.status,'PROCESSING')
  assert.equal(unbound.next_action,'REVIEW_REQUEST_EVIDENCE_MANUALLY')
  for(const patch of [{},{proof_hash:'different'},{proof_hash:proof.hash,preview_sha256:'changed'},
    {proof_hash:proof.hash,project_id:'another'},{proof_hash:proof.hash,op_id:'different'}]){
    const row={...item,...patch}
    await reconcileRequests({doc:{project_id:'project'}},{workspace_messages:[row]},{pending:[d],records:[]},[],
      [{candidate_id:'candidate',edit_log:[{op_id:'op',request_id:'ticket',seq:1}],request_results:{ticket:proof}}])
    assert.equal(row.status,'AWAITING_CONFIRMATION')
  }
})

test('consultations can be answered once, without write access',async t=>{
  const {post,args,s,guard}=await fixture(t)
  const request_id=randomUUID(),owner=randomUUID(),project_id=args.project_id
  const receive=(status,extra={})=>s.call('workspace_receipt',{project_id,request_id,owner,status,...extra})
  assert.ok((await post('chat',{request_id,message:'Review?',selection_context:{
    candidate_id:args.candidate_id,draft_seq:0,draft_digest:guard.expected_draft_digest,
    revision:0,revision_sha256:'',scope:'product',intent:'consultation'}})).ok)
  await receive('RECEIVED')
  await receive('PROCESSING')
  await assert.rejects(s.call('update_parameter',{...args,request_id,request_owner:owner,claim_generation:1,changes:{height_scale:2}}),/SELECTION|CONSULTATION/)
  await assert.rejects(receive('ANSWERED',{owner:randomUUID()}))
  await assert.rejects(receive('ANSWERED',{claim_generation:9}))
  for(let i=0;i<2;i++)assert.equal((await receive('ANSWERED',{claim_generation:1,answer_text:'Reviewed'})).item.outcome,'CONSULTATION_ANSWERED')
  await assert.rejects(receive('ANSWERED',{claim_generation:9}))
  await assert.rejects(receive('RECEIVED',{owner:randomUUID()}))
  assert.equal((await post('state')).draft_seq,0)
})
test('superseded proposal closes without approval or replay',async t=>{
  const {post,receipt,args,edit,s}=await fixture(t)
  await receipt('RECEIVED')
  const change=await edit()
  const guard={candidate_id:args.candidate_id,expected_revision:0,expected_revision_sha256:'',
    expected_draft_seq:change.draft_seq,expected_draft_digest:change.draft_digest}
  const {decision_id,preview_sha256}=await post('preview-draft',guard)
  await receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256})
  await s.call('update_parameter',{...guard,project_id:args.project_id,request_id:randomUUID(),
    local_op:{op:'set_appearance',target:{part_id:'B'},color_hex:'#553399'}})
  const {state}=await post('state')
  assert.equal(state.workspace_messages[0].decision_status,'SUPERSEDED')
  assert.equal(state.current_revision.revision,0)
  assert.deepEqual((await s.call('get_product_state',{project_id:args.project_id,detail_level:'inbox'})).items,[])
})
test('satisfied requests cannot borrow a draft approval',async t=>{
  const {post,receipt,guard,args,edit}=await fixture(t)
  await receipt('RECEIVED')
  await edit('#997755')
  const {decision_id,preview_sha256}=await post('preview-draft',{...guard,candidate_id:args.candidate_id})
  assert.ok(decision_id)
  await assert.rejects(receipt('AWAITING_CONFIRMATION',{decision_id,preview_sha256}),/PREVIEW_REQUIRED/)
  assert.equal((await receipt('DONE')).item.outcome,'SATISFIED')
})

test('an ambiguous old hole array requires review without hiding newer inbox entries',async t=>{
  const {s,receipt,args,post,env}=await fixture(t)
  const {project_id,candidate_id}=args
  await receipt('RECEIVED')
  const id=randomUUID()
  assert.ok((await post('chat',{request_id:id,message:'Later question',selection_context:{
    scope:'product',intent:'consultation',revision:0,revision_sha256:'',candidate_id,
    draft_seq:args.expected_draft_seq,draft_digest:args.expected_draft_digest}})).ok)
  const {base}=await readHead(env.I2P_RUNS_ROOT,project_id)
  const file=join(base,'ai-native','candidates',candidate_id+'.json')
  const {readFile}=await import('node:fs/promises')
  const historical=JSON.parse(await readFile(file,'utf8'))
  historical.parameters.parts_spec[0].hole_arrays=[{depth_mm:4}]
  await writeFile(file,JSON.stringify(historical))
  const {items}=await s.call('get_product_state',{project_id,detail_level:'inbox'})
  assert.equal(items[0].next_action,'REVIEW_REQUEST_EVIDENCE_MANUALLY')
  assert.equal(items[1].request_id,id)
  assert.equal(items[1].status,'SAVED')
})
