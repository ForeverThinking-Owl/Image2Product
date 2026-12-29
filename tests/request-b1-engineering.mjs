import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSession} from '../src/agent/session.mjs'
import {checkSheetDeclarations,compileDesign,extractPartManufacturingSpecs,checkStoredFloor} from '../src/design/compile.mjs'
import {buildPartInputChannels,evaluateSelectiveEvidenceValidity} from '../src/engineering/dfm-evidence.mjs'
import {readHead,readHistory} from '../src/design/store.mjs'
import {bytesAt} from '../src/design/journal.mjs'
import {buildAndInspectManufacturingSolid} from '../src/engineering/occt-manufacturing.mjs'
import {evaluatePartDfm} from '../src/engineering/dfm-engine.mjs'
import {createPartManufacturingSpec} from '../src/engineering/processes.mjs'

const part='Base'+randomUUID().slice(0,6)
const panel=(x=100,z=2)=>({id:part,shape:'box',size_mm:[x,80,z],material_id:'AL_6061_T6'})
const end={id:'End',shape:'box',size_mm:[10,10,2],origin_mm:[102,0,0]}
function floor(width,margin=30,pair=false) {
  const bodies=[{id:part,mass_kg:String(width*0.001),center_of_mass_mm:[String(width/2),'40','1']}]
  if(pair)bodies.push({id:end.id,mass_kg:'0.001',center_of_mass_mm:[String(width+7),'5','1']})
  return {bodies,gravity_m_s2:'9.81',friction_coefficient:'0.3',min_tipping_margin_mm:String(margin),
    supports:[[0,0],[width,0],[width,80],[0,80]].map(([x,y],i)=>({
      id:'S'+i,part_id:part,point_mm:[String(x),String(y),'0']})),
    load_cases:[{id:'static',point_loads:[]}]}
}
async function fixture(t,parts_spec,floor_check_inputs=null){
  const home=await mkdtemp(join(tmpdir(),'engineering-'))
  const root=join(home,'store')
  const s=await createSession({env:{...process.env,I2P_HOME:home,I2P_RUNS_ROOT:root,I2P_OFFLINE:'1'}})
  t.after(async()=>{await s.close();await rm(home,{recursive:true,force:true,maxRetries:4})})
  const {project_id}=await s.call('start_product',{brief:'Support evidence'})
  const target={project_id,candidate_id:'design'}
  await s.call('create_candidate',{...target,label:'Fixture',request_id:randomUUID(),parameters:{parts_spec,floor_check_inputs}})
  const guard=async()=>{
    const {state:c}=await s.call('get_product_state',{project_id,detail_level:'local_compact'})
    return {...target,expected_revision:c.expected_revision,expected_revision_sha256:c.expected_revision_sha256,
      expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest}
  }
  const call=async(tool,args={})=>s.call(tool,{...await guard(),...(tool==='get_product_state'?{}:{request_id:randomUUID()}),...args})
  const update=changes=>call('update_parameter',{changes})
  const check=async status=>{
    const {overall_status,checks}=await call('run_engineering_check')
    assert.equal(overall_status,status)
    return checks.find(c=>c.check_id==='FLOOR_EQUILIBRIUM')
  }
  // Test-only workspace approvals, including the second evaluation during preview.
  const freeze=async status=>{
    const {workspace_url}=await s.call('open_living_workspace',{project_id})
    const stamp=await guard()
    const post=async(path,args={})=>{
      const result=await (await fetch(new URL(path,workspace_url),{method:'POST',headers:{origin:new URL(workspace_url).origin},
        body:JSON.stringify({...stamp,...args})})).json()
      assert.ok(result.ok,result.error)
      return result
    }
    const {decision_id,preview_sha256,engineering_status}=await post('preview-draft')
    assert.equal(engineering_status,status)
    await post('commit-draft',{decision_id,preview_sha256,confirmed:true})
    const [revision]=await readHistory(await readHead(root,project_id))
    const delivery=JSON.parse(await bytesAt(revision,'design/delivery.json'))
    assert.equal(delivery.engineering_checks.find(c=>c.check_id==='FLOOR_EQUILIBRIUM')?.status,status)
    return delivery
  }
  return {call,check,update,freeze}
}
test('support resize cannot promote old mass, center or support facts on rerun or delivery',async t=>{
  const {check,update,freeze}=await fixture(t,[panel()],floor(100))
  assert.equal((await check('PASS')).load_cases.static.min_edge_mm,40)
  await update({part_patches:{[part]:{size_mm:[50,80,2]}}})
  assert.equal((await check('INCOMPLETE')).reason,'FLOOR_INPUTS_REQUIRE_REVIEW')
  assert.ok((await freeze('INCOMPLETE')).checks_stale)
  await update({floor_check_inputs:floor(100,10)})
  await check('INCOMPLETE')
  await update({floor_check_inputs:floor(50)})
  assert.equal((await check('FAIL')).load_cases.static.min_edge_mm,25)
  await freeze('FAIL')
  await update({floor_check_inputs:floor(50,10)})
  await check('PASS')
  await freeze('PASS')
})
test('axis resize invalidates members together until the body declarations are revised',async t=>{
  const {call,check,update}=await fixture(t,[panel(),end],floor(100,30,true))
  const axis_preview={target_span_mm:62,layout:{unit:'mm',frame:'world',axis:'x',start_mm:0,span_mm:112,min_edge_mm:0,segments:[
    {id:'first',after:null,gap_mm:0,lock_position:true,min_size_mm:10,part_ids:[part]},
    {id:'last',after:'first',gap_mm:2,lock_position:false,size_mm:10,part_ids:[end.id]}]}}
  await check('PASS')
  const {axis_preview:p}=await call('get_product_state',{axis_preview})
  await call('update_parameter',{axis_apply:{...axis_preview,preview_sha256:p.preview_sha256}})
  await check('INCOMPLETE')
  await update({floor_check_inputs:floor(50,30,true)})
  await check('FAIL')
})
test('color preserves floor checks, a new material and undo of a recalibrated body require review',async t=>{
  const {call,check,update}=await fixture(t,[panel()],floor(100))
  await check('PASS')
  await call('update_parameter',{local_op:{op:'set_appearance',target:{part_id:part},color_hex:'#772233'}})
  await check('PASS')
  const request_id=randomUUID()
  await call('assign_material',{part_id:part,material_id:'SS_304',request_id})
  await check('INCOMPLETE')
  const oldMass=floor(100)
  oldMass.bodies[0].center_of_mass_mm[2]='1.000001'
  await update({floor_check_inputs:oldMass})
  await check('INCOMPLETE')
  const revised=floor(100)
  revised.bodies[0].mass_kg='0.3'
  await update({floor_check_inputs:revised})
  await check('PASS')
  const inverse=await call('update_parameter',{local_op:{op:'selective_undo',target_op_id:'assign_material-'+request_id}})
  assert.ok(inverse.ok,inverse.error)
  await check('INCOMPLETE')
})
test('a new candidate cannot claim supports outside its part, missing friction stays incomplete',async t=>{
  await (await fixture(t,[panel(53)],floor(100))).check('INCOMPLETE')
  await (await fixture(t,[panel()],{...floor(100),friction_coefficient:null})).check('INCOMPLETE')
})
test('support points must land on the actual face outside holes and corner cutouts',async t=>{
  for (const shape of [{shape:'cylinder',size_mm:[100,100,2]},{shape:'rounded_box',corner_radius_mm:9},
    {holes:[{id:'cut',x:5,y:5,diameter:4,through:true}]}]) {
    const inputs=floor(100,5)
    inputs.supports[0].point_mm=['5','5','0']
    const {check,update}=await fixture(t,[{...panel(),...shape}],inputs)
    await check('INCOMPLETE')
    const valid=floor(100,5)
    valid.supports.forEach((s,i)=>s.point_mm=[[25,25],[75,25],[75,65],[25,65]][i].map(String).concat('0'))
    await update({floor_check_inputs:valid})
    await check('PASS')
  }
})
test('sheet guard refuses an axis thickness preview and conflicting ordinary revision',async t=>{
  const {call,update}=await fixture(t,[panel(),{...end,origin_mm:[0,0,4]}])
  await call('assign_material',{part_id:part,process_id:'sheet_metal',manufacturing_constraints:{sheet_thickness_mm:2}})
  const layout={unit:'mm',frame:'world',axis:'z',start_mm:0,span_mm:6,min_edge_mm:0,segments:[
    {id:'first',after:null,gap_mm:0,lock_position:true,min_size_mm:1,part_ids:[part]},
    {id:'last',after:'first',gap_mm:2,lock_position:false,size_mm:2,part_ids:[end.id]}]}
  await assert.rejects(call('get_product_state',{axis_preview:{layout,target_span_mm:16}}),/SHEET_THICKNESS/)
  assert.ok((await call('propose_revision')).ok)
  await update({part_patches:{[part]:{size_mm:[100,80,3]}}})
  await assert.rejects(call('propose_revision'),/SHEET_THICKNESS/)
})
for(const [z,nominal,tol,status] of [[12,2,0.02,'FAIL'],[6.00004,6,.02,'FAIL'],[0.79996,.8,.02,'FAIL'],[2.02004,2,.02,'FAIL'],[3.5,3,0.25,'FAIL'],[3.5,3,0.5,'PASS'],
  [6.1,6,0.2,'FAIL'],[5.95,6.05,0.2,'FAIL'],[2,undefined,undefined,'UNKNOWN'],[2,2,undefined,'PASS']]){
  test('independent sheet DFM '+[z,nominal,tol,status].join('/'),async()=>{
    const inspection=await buildAndInspectManufacturingSolid({base:{type:'box',origin:[0,0,0],size:[112,86,z]}})
    const partSpec=createPartManufacturingSpec({part_id:part,material_id:'AL_6061_T6',process_id:'sheet_metal',
      manufacturing_constraints:{sheet_thickness_mm:nominal,sheet_thickness_tolerance_mm:tol}})
    const row=evaluatePartDfm({partSpec,inspection}).checks.find(c=>c.check_id==='dfm.sm.sheet_thickness')
    assert.equal(row.status,status)
    assert.ok(Math.abs(row.measured_value.measured_mm-z)<1e-7)
  })
}

test('equivalent flat extrusions reject the same impossible gauge',()=>{
  for (const shape of [{shape:'box'},{shape:'cylinder'},{shape:'polygon',points_mm:[[0,0],[80,0],[80,80],[0,80]]}]) {
    const graph=compileDesign({parts_spec:[{...panel(),size_mm:[80,80,12],...shape,process:'sheet_metal'}]})
    const specs=extractPartManufacturingSpecs(graph,{part_overrides:{[part]:{manufacturing_constraints:{sheet_thickness_mm:2}}}})
    assert.throws(()=>checkSheetDeclarations(graph,specs.parts),/SHEET_THICKNESS_CONFLICT/)
  }
})
test('unbound floor and previous sheet DFM receipts do not transfer a pass',()=>{
  const draft={engineering_checks:[{check_id:'FLOOR_EQUILIBRIUM',status:'PASS'}]}
  checkStoredFloor(draft)
  assert.equal(draft.engineering_checks[0].status,'INCOMPLETE')
  assert.ok(draft.checks_stale)
  const spec=createPartManufacturingSpec({part_id:part,material_id:'AL_6061_T6',process_id:'sheet_metal',
    manufacturing_constraints:{sheet_thickness_mm:2,sheet_thickness_tolerance_mm:0.1}})
  const rec={...spec,check_id:'dfm.sm.sheet_thickness',result:{geometry_ref:null,status:'PASS'},
    bound_inputs:buildPartInputChannels(spec),dependency_keys:['sheet_thickness_tolerance_mm']}
  const stale=()=>evaluateSelectiveEvidenceValidity([rec],{[part]:spec}).records[0].changed_keys
  assert.deepEqual(stale(),[])
  spec.manufacturing_constraints.sheet_thickness_tolerance_mm=0.01
  assert.deepEqual(stale(),['sheet_thickness_tolerance_mm'])
  rec.bound_inputs.dfm_method_version='dfm-engine/1.2'
  assert.ok(stale().includes('dfm_method_version'))
})

test('a point load outside the resized part cannot retain a positive floor margin',async t=>{
  const loaded=(width,x)=>{
    const input=floor(width,5)
    input.load_cases[0].point_loads.push({id:'load',part_id:part,point_mm:[String(x),'20','2'],force_N:['0','0','-0.1']})
    return input
  }
  const {check,update}=await fixture(t,[panel()],loaded(100,82))
  await check('PASS')
  await update({part_patches:{[part]:{size_mm:[60,80,2]}},floor_check_inputs:loaded(60,82)})
  assert.equal((await check('INCOMPLETE')).reason,'FLOOR_INPUTS_REQUIRE_REVIEW')
  await update({floor_check_inputs:loaded(60,49)})
  await check('PASS')
})
