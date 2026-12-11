import test from 'node:test';
import assert from 'node:assert/strict';
import {runDomain,domainContracts} from '../packages/dsh-image2project/src/industrial/python-domain.js';
import {executeStandardAlgorithm} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
import {buildCabinetIR,bytes,sha} from '../packages/dsh-image2project/src/industrial/product/store.js';

test('Python transport is bounded, cancellable and has no silent JavaScript fallback',async()=>{
 const probe=await runDomain('probe');
 assert.equal(probe.domain_protocol,'i2p-python-domain/1.0');
 const preflight=await executeStandardAlgorithm('furniture.open_cabinet_preflight',{parameters:{}});
 assert.equal(preflight.ok,true,JSON.stringify(preflight));
 assert.deepEqual(preflight.result.missing_parameters,domainContracts.cabinet_fields.map(([id,label,unit])=>({id,label,unit})));
 await assert.rejects(runDomain('arbitrary_command'),/unknown Python domain operation/);
 await assert.rejects(runDomain('probe',{}, {configured:'/nonexistent-i2p-python'}),/Python domain unavailable/);
 const ctl=new AbortController();ctl.abort();
 await assert.rejects(runDomain('probe',{}, {signal:ctl.signal}),/cancelled/);
 await assert.rejects(runDomain('normalize_proposals',{proposals:{depth_mm:{value:Infinity,reason:'bad'}}}),/nonfinite/);
});

test('Python Product IR preserves the established document contract and digest',async()=>{
 const parameters={width_mm:800.125,height_mm:1200.25,depth_mm:350.375,panel_mm:18.125,back_mm:5.125,shelf_count:3};
 const name='Synthetic cabinet',intent='new_design';
 const proposals={depth_mm:{value:350,reason:'Candidate depth'}};
 const datum={value:18,unit:'mm',kind:'REFERENCE_PRODUCT_SPEC',url:'https://example.com/spec',title:'Fixture',publisher:'Publisher',locator:'Page 1',accessed_on:'2026-12-10',applicability:'Reference only'};
 const sources={panel_mm:datum};
 const solved=await executeStandardAlgorithm('furniture.open_cabinet',parameters),contacts=await executeStandardAlgorithm('geometry.face_contacts',{parts:solved.result.parts});
 assert.equal(solved.ok,true);assert.equal(contacts.ok,true);
 // Frozen pre-migration object contract; the existing host owns canonical bytes.
 const historical={schema_version:'i2p-product/1.0',profile_id:solved.result.profile_id,
  product:{name,category:'panel_furniture',intent},
  parameters:Object.keys(parameters).sort().map(id=>({id,value:parameters[id],unit:id==='shelf_count'?'count':'mm',evidence:'USER_DEFINED_NOMINAL_TARGET',measured:false})),
  evidence:[{id:'user-nominal-targets',type:'USER_DEFINED',note:'Accepted design targets, not measurements inferred from a photo.'},{id:'derived',type:'ENGINEERED',note:'Deterministic registered geometry.'},{id:'unknown',type:'UNKNOWN',note:'Material, hardware, tolerances and production constraints are not yet established.'}],
  calculations:[{algorithm_id:solved.algorithm_id,version:solved.algorithm_version},{algorithm_id:contacts.algorithm_id,version:contacts.algorithm_version}],
  nominal_geometry:solved.result,assembly:contacts.result.contacts,unresolved:solved.result.engineering_blockers,
  design_completion:{scope:'USER_CONFIRMED_NOMINAL_DESIGN_ONLY',authority:'AGENT_PROPOSAL_NOT_MEASUREMENT',proposals,decisions:[{id:'depth_mm',proposed_value:350,confirmed_nominal_value:350.375,matches_proposed_value:false}],production_release:'NONE'},
  parameter_research:{authority:'HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED',scope:'NOMINAL_DESIGN_REFERENCE_ONLY',sources,decisions:[{id:'panel_mm',source_value:18,confirmed_nominal_value:18.125,matches_source_value:false}],production_release:'NONE'},
  authority:'ENGINEERING_DRAFT',production_release:'NONE'};
 const current=await buildCabinetIR(parameters,name,intent,proposals,sources,solved,contacts);
 assert.deepEqual(current,historical);
 assert.deepEqual(bytes(current),bytes(historical));
 assert.equal(sha(bytes(current)),sha(bytes(historical)));
});
