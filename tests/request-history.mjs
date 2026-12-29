// Isolated user decisions here are fixture inputs only.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSession} from '../src/agent/session.mjs'
import {editHistoryPage} from '../src/design/local-edit.mjs'

const id=()=>'t'+randomUUID().slice(0,8)
async function fixture(t,reverse=false){
  const home=await mkdtemp(join(tmpdir(),'i2p-history-'))
  const env={...process.env,I2P_HOME:home,I2P_RUNS_ROOT:join(home,'projects'),I2P_OFFLINE:'1'}
  let session=await createSession({env})
  t.after(async()=>{await session.close();await rm(home,{force:true,recursive:true,maxRetries:4})})
  const {project_id}=await session.call('start_product',{brief:'History fixture'})
  const part_id=id(),feature_id=id(),fixed=id()
  const parts_spec=[
    {id:fixed,shape:'box',size_mm:[20,30,5],origin_mm:[0,0,0]},
    {id:part_id,shape:'box',size_mm:[80,30,5],origin_mm:[20,0,0],
      holes:[{id:feature_id,x:30,y:15,diameter:5},{id:id(),x:50,y:15,diameter:3}]}
  ]
  if(reverse)parts_spec.reverse()
  await session.call('create_candidate',{project_id,candidate_id:id(),label:'Fixture',request_id:randomUUID(),parameters:{parts_spec}})
  const call=(name,args={})=>session.call(name,{project_id,...args})
  const read=async(detail_level='local_compact',args={})=>(await call('get_product_state',{detail_level,...args})).state
  const edit=async(local_op,extra={})=>call('update_parameter',{...basis(await read()),request_id:randomUUID(),local_op,...extra})
  async function reopen(){
    await session.close()
    session=await createSession({env})
  }
  async function post(path,data){
    const {workspace_url}=await call('open_living_workspace')
    const result=await (await fetch(new URL(path,workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},
      body:JSON.stringify({project_id,...data})})).json()
    assert.ok(result.ok,result.error)
    return result
  }
  return {call,read,edit,reopen,post,target:{part_id,feature_id},fixed}
}
function basis({candidate_id,expected_revision,expected_revision_sha256,draft_seq,draft_digest}){
  return {candidate_id,expected_revision,expected_revision_sha256,expected_draft_seq:draft_seq,expected_draft_digest:draft_digest}
}
const move=(target,dx=4)=>({op:'move_feature',target,delta_mm:[dx,0]})
const paint=part_id=>({op:'set_appearance',target:{part_id},color_hex:'#361DC6'})

async function discover(read,{part_id,feature_id}){
  const local=await read()
  const query={candidate_id:local.candidate_id,edit_op:'move_feature',focus_part_id:part_id,focus_feature_id:feature_id}
  const history=await read('edit_history',query)
  assert.equal(history.match,'UNIQUE')
  const [move]=history.items
  assert.ok(move.undo_available,move.undo_blocker)
  assert.equal(move.target.part_id,part_id)
  assert.equal(move.target.feature_id,feature_id)
  assert.ok(!('before_slice' in move)&&!('writes' in move))
  return {...basis(history),request_id:randomUUID(),local_op:{op:'selective_undo',target_op_id:move.op_id}}
}
async function rebuild(call,read,width){
  const guard=basis(await read())
  const {geometry}=await call('construct_geometry',{...guard,request_id:randomUUID()})
  assert.equal(geometry.status,'PASS')
  const verified=await call('run_geometry_check',guard)
  assert.equal(verified.status,'PASS')
  assert.equal(verified.bounds_source,'occt_step_brep')
  assert.ok(Math.abs(verified.bounds_mm[0]-width)<1e-5)
  assert.equal(verified.solids.length,2)
}
function center(state,target){
  return state.features_by_part[target.part_id].features.find(f=>f.feature_id===target.feature_id).local_xy_mm
}

test('E01 E02 discover a move beyond recent_edits after reconnect',async t=>{
  const {read,edit,reopen,target,post,call}=await fixture(t,true)
  assert.ok((await edit(move(target))).ok)
  assert.ok((await edit(paint(target.part_id))).ok)
  for(let i=0;i<6;i++)assert.ok((await edit({op:'add_note',text:'Note '+i})).ok)
  const stamp=basis(await read())
  const {preview_sha256,decision_id}=await post('preview-draft',stamp)
  await post('commit-draft',{...stamp,preview_sha256,decision_id,confirmed:true})
  await reopen()
  const local=await read()
  assert.equal(local.recent_edits.length,5)
  assert.ok(!local.recent_edits.some(e=>e.op==='move_feature'))
  assert.equal((await read('full')).active_candidate.edit_log,undefined)
  assert.equal(local.expected_revision,1)
  const page=edit_cursor=>read('edit_history',{page_size:2,...(edit_cursor&&{edit_cursor})})
  let cursor=null
  const entries=[]
  do{
    const result=await page(cursor)
    assert.deepEqual(await page(cursor),result)
    assert.equal(result.match,'AMBIGUOUS')
    entries.push(...result.items)
    cursor=result.next_cursor
  }while(cursor)
  assert.deepEqual(entries.map(e=>e.seq),[1,2,3,4,5,6,7,8])
  assert.equal((await read('edit_history',{focus_feature_id:id()})).match,'NO_MATCH')
  const {next_cursor}=await page()
  await assert.rejects(read('edit_history',{edit_cursor:next_cursor,edit_op:'move_feature'}),/STALE_EDIT_CURSOR/)
  await assert.rejects(read('edit_history',{page_size:101}),/INVALID_PAGE/)
  const undo=await discover(read,target)
  assert.equal(undo.local_op.target_op_id,entries.find(e=>e.op==='move_feature').op_id)
  assert.equal(undo.expected_draft_seq,8)
  assert.deepEqual(center(await read('full'),target),[34,15])
  await assert.rejects(call('update_parameter',{...undo,expected_revision:0}),/STALE_REVISION/)
  await assert.rejects(call('update_parameter',{...undo,changes:{width_scale:2}}),/USE_CHANGES_OR_LOCAL_OP/)
  const result=await call('update_parameter',undo)
  assert.ok(result.ok,result.error)
  assert.equal(result.draft_seq,9)
  assert.equal(result.undone_op.op_id,undo.local_op.target_op_id)
  assert.equal((await call('update_parameter',undo)).replayed,true)
  await assert.rejects(call('update_parameter',{...undo,local_op:{...undo.local_op,target_op_id:id()}}),/IDEMPOTENCY_CONFLICT/)
  await assert.rejects(page(next_cursor),/STALE_EDIT_CURSOR/)
  await assert.rejects(call('run_geometry_check',basis(await read())),/CONSTRUCT_GEOMETRY_REQUIRED/)
  await rebuild(call,read,100)
  const state=await read('full')
  assert.deepEqual(center(state,target),[30,15])
  assert.equal(state.cmf_by_part[target.part_id].color_hex,'#361DC6')
  assert.equal(state.current_revision.revision_sha256,local.expected_revision_sha256)
  assert.equal(state.active_candidate.draft_seq,9)
  assert.equal((await edit(undo.local_op)).error,'ALREADY_UNDONE')
  assert.equal((await read('edit_history',{edit_op:'move_feature'})).items[0].undone,true)
})

test('E03 never choose an implicit last move',async t=>{
  const {read,edit,target}=await fixture(t)
  assert.ok((await edit(move(target))).ok)
  assert.ok((await edit(move(target))).ok)
  const before=await read()
  const history=await read('edit_history',{edit_op:'move_feature',page_size:1})
  assert.equal(history.match,'AMBIGUOUS')
  assert.equal(history.items[0].undo_blocker,'UNDO_TARGET_CHANGED')
  assert.equal((await edit({op:'selective_undo',target_op_id:history.items[0].op_id})).error,'UNDO_TARGET_CHANGED')
  const result=await edit({op:'selective_undo',target_op_type:'move_feature'})
  assert.equal(result.error,'TARGET_OP_ID_REQUIRED')
  assert.equal((await read()).draft_seq,before.draft_seq)
})

test('E03 replacement writes are conflicts even after returning to the old value',async t=>{
  const {read,edit,target,call}=await fixture(t)
  assert.ok((await edit(move(target))).ok)
  for(const x of [37,34]){
    const changes={part_patches:{[target.part_id]:{hole_positions:{[target.feature_id]:{x,y:15}}}}}
    assert.ok((await call('update_parameter',{...basis(await read()),request_id:randomUUID(),changes})).ok)
  }
  const [entry]=(await read('edit_history',{focus_feature_id:target.feature_id})).items
  assert.equal(entry.undo_blocker,'UNDO_TARGET_CHANGED')
  assert.equal((await edit({op:'selective_undo',target_op_id:entry.op_id})).error,'UNDO_TARGET_CHANGED')
  assert.deepEqual(center(await read('full'),target),[34,15])
})

test('I02 selected move, independent paint, public lookup, inverse and locked resize',async t=>{
  const {read,edit,call,post,target,fixed,reopen}=await fixture(t)
  const {candidate_id,draft_seq,draft_digest}=await read()
  const context={...target,candidate_id,draft_seq,draft_digest,status:'RESOLVED',scope:'part',intent:'edit',
    revision:0,revision_sha256:''}
  const request_id=randomUUID(),owner=randomUUID()
  await post('chat',{request_id,message:'Move the selected hole',selection_context:context})
  const receipt=(status,extra={})=>call('workspace_receipt',{request_id,owner,status,...extra})
  const {item:{claim_generation}}=await receipt('RECEIVED')
  assert.ok((await edit(move(target),{request_id,request_owner:owner,claim_generation})).ok)
  assert.equal((await receipt('DONE',{claim_generation})).item.outcome,'DRAFT_WRITTEN')
  assert.ok((await edit(paint(fixed))).ok)
  await reopen()
  const undo=await discover(read,target)
  assert.ok((await call('update_parameter',undo)).ok)
  const stamp=basis(await read())
  const axis_preview={target_span_mm:90,layout:{frame:'world',unit:'mm',axis:'x',start_mm:0,span_mm:100,min_edge_mm:1,segments:[
    {id:'a',after:null,gap_mm:0,part_ids:[fixed],size_mm:20,lock_position:true},
    {id:'b',after:'a',gap_mm:0,part_ids:[target.part_id],min_size_mm:10,lock_position:false}
  ]}}
  const {axis_preview:plan}=await call('get_product_state',{...stamp,axis_preview})
  assert.equal(plan.free_mm,70)
  assert.equal(plan.members.find(m=>m.part_id===fixed).action,'KEEP')
  assert.deepEqual(basis(await read()),stamp)
  const applied=await call('update_parameter',{...stamp,request_id:randomUUID(),
    axis_apply:{...axis_preview,preview_sha256:plan.preview_sha256}})
  assert.equal(applied.draft_seq,4)
  await rebuild(call,read,90)
  const state=await read('full')
  assert.equal(state.current_revision.revision,0)
  assert.equal(state.verification_status.active_candidate_geometry,'PASS')
  assert.deepEqual(center(state,target),[30,15])
  assert.equal(state.cmf_by_part[fixed].color_hex,'#361DC6')
  const {part}=await call('inspect_part',{candidate_id,part_id:fixed})
  assert.deepEqual(part.size_mm,[20,30,5])
  assert.deepEqual(part.origin_mm,[0,0,0])
})

test('E02 absent or duplicated history is not reconstructed',()=>{
  const doc={project_id:id(),revision:0}
  const candidate={candidate_id:id(),draft_seq:2}
  const read=()=>editHistoryPage(doc,candidate,{},candidate.candidate_id)
  assert.equal(read().match,'HISTORY_UNAVAILABLE')
  const op_id=id()
  candidate.edit_log=[1,2].map(seq=>({op:'add_note',op_id,seq}))
  assert.equal(read().match,'HISTORY_UNAVAILABLE')
  assert.deepEqual(read().items,[])
})

test('E03 a later sibling in the original position prevents an unsafe inverse',async t=>{
  const {read,edit,target,call}=await fixture(t)
  const sibling=(await read('full')).features_by_part[target.part_id].features.find(f=>f.feature_id!==target.feature_id)
  assert.ok((await edit(move(target,-10))).ok)
  assert.ok((await edit(move({part_id:target.part_id,feature_id:sibling.feature_id},-20))).ok)
  const before=await read('full')
  const history=await read('edit_history',{focus_feature_id:target.feature_id})
  assert.equal(history.items[0].undo_blocker,'UNDO_GEOMETRY_CONFLICT')
  const result=await call('update_parameter',{...basis(history),request_id:randomUUID(),
    local_op:{op:'selective_undo',target_op_id:history.items[0].op_id}})
  assert.equal(result.error,'UNDO_GEOMETRY_CONFLICT')
  const after=await read('full')
  assert.deepEqual(after.features_by_part,before.features_by_part)
  assert.equal(after.active_candidate.draft_seq,before.active_candidate.draft_seq)
})

test('E02 E03 inactive history stays readable but cannot authorize an inverse',async t=>{
  const {read,edit,target,call}=await fixture(t)
  assert.ok((await edit(move(target))).ok)
  assert.ok((await edit(paint(target.part_id))).ok)
  const {candidate_id,next_cursor}=await read('edit_history',{page_size:1})
  const undo=await discover(read,target)
  await call('create_candidate',{candidate_id:id(),label:'Other',request_id:randomUUID(),
    parameters:{parts_spec:[{id:id(),shape:'box',size_mm:[10,10,10]}]}})
  await assert.rejects(read('edit_history',{candidate_id,edit_cursor:next_cursor}),/STALE_EDIT_CURSOR/)
  const prior=await read('edit_history',{candidate_id})
  assert.equal(prior.active,false)
  assert.equal(prior.items[0].undo_blocker,'STALE_CANDIDATE')
  await assert.rejects(call('update_parameter',undo),/STALE_CANDIDATE/)
})

test('Changing then restoring an underlying material cannot revive an obsolete inverse',async t=>{
  const {read,call,edit,target:{part_id}}=await fixture(t)
  const color=await edit(paint(part_id))
  const parts_spec=(await read('full')).candidates_summary[0].parameters.parts_spec
  const target=parts_spec.find(p=>p.id===part_id)
  parts_spec.reverse()
  await call('update_parameter',{...basis(await read()),request_id:randomUUID(),changes:{parts_spec}})
  assert.equal((await read('edit_history',{edit_op:'set_appearance'})).items[0].undo_available,true)
  for(const value of ['ABS',null]){
    if(value)target.material_id=value
    else delete target.material_id
    await call('update_parameter',{...basis(await read()),request_id:randomUUID(),changes:{parts_spec}})
    const history=await read('edit_history',{edit_op:'set_appearance'})
    const [entry]=history.items
    assert.equal(entry.undo_available,false)
    assert.equal(entry.undo_blocker,'UNDO_APPEARANCE_CONFLICT')
    const blocked=await edit({op:'selective_undo',target_op_id:color.op_id})
    assert.equal(blocked.error,entry.undo_blocker)
    assert.deepEqual(basis(await read()),basis(history))
    assert.equal((await read('full')).cmf_by_part[part_id].color_hex,paint(part_id).color_hex)
  }
})
