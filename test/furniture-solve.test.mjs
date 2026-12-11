import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from './math-fixtures.mjs';
import {executePreferredAlgorithm} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
const solveOpenCabinet=parameters=>calculate('furniture.open_cabinet_preflight',{parameters});
const complete={width_mm:800,height_mm:1200,depth_mm:350,panel_mm:18,back_mm:5,shelf_count:3};
test('partial solve derives known values and requests only missing fields',async()=>{
 const p=(await solveOpenCabinet({width_mm:800,panel_mm:18}));
 assert.equal(p.state,'NEED_PARAMETERS');
 assert.equal(p.derived.internal_width_mm,764);
 assert.equal(p.missing_parameters.length,4);
 assert.ok(!p.request_fields.includes('width_mm'));
 assert.ok(!p.request_fields.includes('panel_mm'));
 assert.equal((await solveOpenCabinet({back_mm:0,shelf_count:0})).derived.part_count,4);
 assert.equal((await solveOpenCabinet({width_mm:null})).state,'NEED_PARAMETERS');
});
test('conflicts are explicit, not repaired by invented dimensions',async()=>{
 const p=(await solveOpenCabinet({...complete,width_mm:36}));
 assert.equal(p.state,'CONFLICT');
 assert.equal(p.conflicts[0].code,'NO_INTERNAL_WIDTH');
 assert.equal(p.known_parameters.width_mm,36);
 assert.ok((await solveOpenCabinet({...complete,height_mm:80})).conflicts.some(c=>c.code==='NO_SHELF_CLEARANCE'));
 assert.ok((await solveOpenCabinet({...complete,depth_mm:5})).conflicts.some(c=>c.code==='NO_BODY_DEPTH'));
 assert.equal((await solveOpenCabinet({...complete,width_mm:'800'})).conflicts[0].code,'INVALID_PARAMETER');
 await assert.rejects(()=>solveOpenCabinet({...complete,door_count:2}),/unknown cabinet parameter/);
});
test('complete valid inputs use registered geometry and remain nominal only',async()=>{
 const p=(await solveOpenCabinet(complete));
 assert.equal(p.state,'MATH_SOLVED');
 assert.equal(p.derived.part_count,8);
 assert.equal(p.derived.clear_opening_mm,277.5);
 assert.equal(p.user_confirmation,'REQUIRED');
 assert.equal(p.manufacturing_validation,'NOT_EVALUATED');
 assert.equal(p.production_release,'NONE');
 assert.equal((await executePreferredAlgorithm('furniture.open_cabinet_preflight',{parameters:complete})).result.state,'MATH_SOLVED');
 assert.deepEqual((await solveOpenCabinet(complete)),p);
});
