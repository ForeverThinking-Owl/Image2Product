import test from 'node:test';
import assert from 'node:assert/strict';
import {solveOpenCabinet} from '../packages/dsh-image2project/src/industrial/industries/furniture/parameter-solver.js';
import {executeAlgorithm} from '../packages/dsh-image2project/src/industrial/math/registry.js';
const complete={width_mm:800,height_mm:1200,depth_mm:350,panel_mm:18,back_mm:5,shelf_count:3};
test('partial solve derives known values and requests only missing fields',()=>{
 const p=solveOpenCabinet({width_mm:800,panel_mm:18});
 assert.equal(p.state,'NEED_PARAMETERS');
 assert.equal(p.derived.internal_width_mm,764);
 assert.equal(p.missing_parameters.length,4);
 assert.ok(!p.request_fields.includes('width_mm'));
 assert.ok(!p.request_fields.includes('panel_mm'));
 assert.equal(solveOpenCabinet({back_mm:0,shelf_count:0}).derived.part_count,4);
 assert.equal(solveOpenCabinet({width_mm:null}).state,'NEED_PARAMETERS');
});
test('conflicts are explicit, not repaired by invented dimensions',()=>{
 const p=solveOpenCabinet({...complete,width_mm:36});
 assert.equal(p.state,'CONFLICT');
 assert.equal(p.conflicts[0].code,'NO_INTERNAL_WIDTH');
 assert.equal(p.known_parameters.width_mm,36);
 assert.ok(solveOpenCabinet({...complete,height_mm:80}).conflicts.some(c=>c.code==='NO_SHELF_CLEARANCE'));
 assert.ok(solveOpenCabinet({...complete,depth_mm:5}).conflicts.some(c=>c.code==='NO_BODY_DEPTH'));
 assert.equal(solveOpenCabinet({...complete,width_mm:'800'}).conflicts[0].code,'INVALID_PARAMETER');
 assert.throws(()=>solveOpenCabinet({...complete,door_count:2}),/unknown cabinet parameter/);
});
test('complete valid inputs use registered geometry and remain nominal only',()=>{
 const p=solveOpenCabinet(complete);
 assert.equal(p.state,'MATH_SOLVED');
 assert.equal(p.derived.part_count,8);
 assert.equal(p.derived.clear_opening_mm,277.5);
 assert.equal(p.user_confirmation,'REQUIRED');
 assert.equal(p.manufacturing_validation,'NOT_EVALUATED');
 assert.equal(p.production_release,'NONE');
 assert.equal(executeAlgorithm('furniture.open_cabinet_preflight',{parameters:complete}).result.state,'MATH_SOLVED');
 assert.deepEqual(solveOpenCabinet(complete),p);
});
