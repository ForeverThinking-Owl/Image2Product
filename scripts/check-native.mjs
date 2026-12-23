import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createRuntime} from '../dist/image2product-plugin/skills/image2product/scripts/runtime.mjs'
import {implemented} from '../dist/image2product-plugin/skills/image2product/scripts/native/dispatch.mjs'
import {closure} from '../dist/image2product-plugin/skills/image2product/scripts/native/dimensions.mjs'

const env={...process.env,I2P_PYTHON:'no-interpreter-available',I2P_LOCAL_WEB:'0',I2P_OFFLINE:'1'}
const runtime=await createRuntime({env,probe:true})
const run=(method,inputs)=>runtime.call('i2p_compute',{method,inputs})
const methods=(await runtime.call('i2p_discover',{})).methods
assert.equal(methods.length,36)
const progress=[]
for(const {method} of methods){
  const description=await runtime.call('i2p_discover',{method})
  assert.equal(description.method,method)
  const active=implemented.includes(method)
  const record={method,status:active?'NATIVE_SAMPLE':'PENDING'}
  if(active){
    const {input,expected,invalid}=JSON.parse(readFileSync(join(process.argv[2],method+'.json')))
    assert.deepEqual(description.example,input)
    const {ok,receipt}=await run(method,input)
    assert.equal(ok,true,method)
    assert.equal(receipt.backend.kind,'node')
    assert.equal(receipt.algorithm,method)
    assert.equal(receipt.version,expected.version)
    assert.deepEqual(receipt.units,expected.units)
    if(method.startsWith('manufacturing.nesting_')){
      for(const group of expected.result.report.by_material_group)delete group.total_cost
      record.correction='Do not present the planner weight as group cost when pricing is disabled.'
    }
    const got=receipt.result,ref=expected.result
    if(method.startsWith('panel.')){
      record.scope='core metrics and view invariants, not full field parity'
      for(const k of ['status','counts','checks','applications'])assert.deepEqual(got[k],ref[k],method+' '+k)
      if(got.parts)for(const [k,p] of Object.entries(ref.parts)){
        assert.deepEqual(got.parts[k].size_mm,p.size_mm)
        assert.deepEqual(got.parts[k].origin_mm,p.origin_mm)
      }
      if(got.operations)assert.deepEqual(got.operations.map(p=>p.kind).sort(),ref.operations.map(p=>p.kind).sort())
      if(got.connections)for(const [k,c] of Object.entries(ref.connections)){
        assert.equal(got.connections[k].fittings.length,c.fittings.length)
        assert.equal(got.connections[k].area_mm2,c.area_mm2)
      }
      if(got.criteria)assert.deepEqual(got.criteria.map(v=>v.metric),ref.criteria.map(v=>v.metric))
      if(got.cost)assert.equal(got.cost.stock_only,null)
      if(got.materials)assert.ok(got.materials.every(v=>v.report.ok&&v.sheets.length))
      assert.ok(got.blockers.length&&got.completion.production_release==='NONE')
    }else if(method==='profile.design'||method.startsWith('cad.')){
      record.scope='solid readback, contact, motion and artifact checks'
      assert.ok(got.artifacts['assembly.step'].bytes>500&&got.artifacts['model.glb'].bytes>200)
      if(ref.report){
        assert.equal(got.report.step_solids,ref.report.step_solids)
        for(const [i,p] of ref.report.members.entries()){
          const other=got.report.members[i]
          assert.equal(p.id,other.id)
          assert.ok(Math.abs(other.read_mm3-p.volume_mm3)<1e-6&&Math.abs(other.common_mm3-p.volume_mm3)<1e-6)
          assert.ok(Math.abs(other.area_mm2-p.area_mm2)<1e-6)
        }
        if(ref.report.status)assert.equal(got.report.status,ref.report.status)
        if(ref.report.motions?.length)assert.ok(Math.abs(got.report.motions[0].fraction-ref.report.motions[0].fraction)<1e-12)
      }else{
        assert.equal(got.status,ref.status)
        assert.equal(got.parts,ref.parts)
        for(const joint of ref.interfaces){
          const row=got.interfaces.find(j=>j.id===joint.id)
          assert.ok(row&&Math.abs(row.contact_mm2-joint.contact_mm2)<1e-6)
        }
      }
    }else assert.deepEqual(got,ref,method)
    assert.equal((await run(method,invalid)).ok,false,method)
    record.invalidRejected=true
    record.input_sha256=receipt.input_sha256
    record.result_sha256=receipt.result_sha256
    record.backend=receipt.backend
    record.result=receipt.result
  }
  progress.push(record)
}
const value=async(m,p)=>{
  const r=await run(m,p)
  assert.equal(r.ok,true,r.detail)
  return r.receipt.result
}
const reject=async(m,p)=>assert.equal((await run(m,p)).ok,false,m)
const row={span_mm:100,count:3,pitch_mm:30}
assert.deepEqual((await value('geometry.centered_row',row)).positions_mm,[20,50,80])
await reject('geometry.centered_row',{...row,pitch_mm:51})
const opening={span_mm:764,thickness_mm:18,divider_count:2}
assert.equal((await value('geometry.even_openings',opening)).value_mm,728/3)
await reject('geometry.even_openings',{...opening,span_mm:36})
const blank=await value('manufacturing.panel_blank',{finished_u_mm:600,finished_v_mm:300,bands:{uMin:1,uMax:1,vMin:0,vMax:0}})
assert.deepEqual([blank.blank_u_mm,blank.blank_v_mm],[598,300])
const metrics=await value('manufacturing.panel_metrics',{u_mm:600,v_mm:300,thickness_mm:18,density_kg_m3:700})
assert.ok(Math.abs(metrics.mass_kg-2.268)<1e-12)
const beam={span_mm:500,depth_mm:300,thickness_mm:18,total_load_N:20,elastic_modulus_MPa:3000}
const result=await value('engineering.shelf_beam',beam)
assert.equal(result.second_moment_mm4,145800)
assert.ok(Math.abs(result.max_deflection_mm-5*20*500**3/(384*3000*145800))<1e-12)
await reject('engineering.shelf_beam',{...beam,elastic_modulus_MPa:0})
const gap={exposure:['14','14.5'],depth:['14.4','14.2'],allowed_mm:'0.1'}
assert.deepEqual(closure(gap),{nominal_mm:'0.4',worst_mm:'-0.3',gap_mm:'0.3',excess_mm:'0.2',status:'FAIL'})
assert.equal(closure({...gap,exposure:['14','14.3']}).status,'PASS')
assert.equal(closure({...gap,exposure:['14','14.300000000000000000000001']}).status,'FAIL')
const term={variable_id:'X',lower_mm:'9.99',upper_mm:'10.01',coefficient:1}
const name='tolerance.linear_chain'
for(const mode of ['shared','unknown','independent']){
  const terms=[1,-1].map(coefficient=>({...term,coefficient,correlation:mode}))
  const chain=await value(name,{terms})
  assert.deepEqual([chain.lower_mm,chain.upper_mm],mode==='shared'?['0','0']:['-0.02','0.02'])
  if(mode==='unknown')assert.equal(chain.status,'INCOMPLETE')
}
for(const bad of [{lower_mm:'NaN'},{lower_mm:'11'},{coefficient:0},{unit:'in'},{coefficient:101},{upper_mm:'10.'+'9'.repeat(25)}])
  await reject(name,{terms:[{...term,...bad}]})
await reject(name,{terms:Array(129).fill(term)})
await value(name,{terms:Array(128).fill(term)})
const nest=(await runtime.call('i2p_discover',{method:'manufacturing.nesting_optimize'})).example
const plan=await value('manufacturing.nesting_optimize',nest)
const {max_search_evaluations,...stock}=nest
const replay={...stock,sheets:plan.sheets}
assert.deepEqual((await value('manufacturing.nesting_verify',replay)).report,plan.report)
const priced=await value('manufacturing.nesting_verify',{...replay,cost_objective:true})
assert.equal(priced.report.total_material_cost,'90')
replay.sheets[0].tree.kerf_mm+=1
await reject('manufacturing.nesting_verify',replay)
await reject('geometry.member_layout',{definition:{members:[],arcs:[],clearances:[]},values_mm:{}})
const references=JSON.parse(readFileSync(join(process.argv[2],'mechanical.json')))
assert.equal(new Set(references.map(c=>c.case)).size,16)
for(const row of references)assert.deepEqual(await value(row.method,row.inputs),row.expected,row.case)
const stiffness=(await runtime.call('i2p_discover',{method:'mechanics.structural_stiffness'})).example
for(const r of Object.values(stiffness.support_stiffness))r.stiffness_xyz_N_per_mm=['0','0','0']
assert.notEqual((await value('mechanics.structural_stiffness',stiffness)).status,'PASS')
const controller=new AbortController()
const job=runtime.call('i2p_compute',{method:'mechanics.structural_stiffness',inputs:stiffness},controller.signal)
controller.abort()
assert.equal((await job).error,'CANCELLED')
console.log(JSON.stringify({node:process.version,discovered:36,native:implemented.length,mechanical:references.length,progress}))
if(!process.argv.includes('--migration')&&implemented.length!==36){
  console.error('Incomplete migration: '+progress.filter(r=>r.status==='PENDING').map(r=>r.method).join(', '))
  process.exitCode=1
}
