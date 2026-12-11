import test from 'node:test';
import assert from 'node:assert/strict';
import {completeDesignParameters,normalizeDesignProposals,designCompletionRecord} from '../packages/dsh-image2project/src/industrial/product/design-completion.js';
import {calculate} from './math-fixtures.mjs';
const ideas={depth_mm:{value:350,reason:'Proposed depth'},back_mm:{value:5,reason:'Proposed applied back'},panel_mm:{value:18,reason:'Proposed thickness'}};
test('design proposals fill only unknown values and are not observations',async()=>{
 const r=await completeDesignParameters({width_mm:800,height_mm:1200,panel_mm:20,back_mm:null,shelf_count:3},ideas);
 assert.deepEqual(r.filled_fields,['back_mm','depth_mm']);
 assert.equal(r.candidate_parameters.panel_mm,20);
 assert.equal(r.candidate_parameters.depth_mm,350);
 assert.equal((await completeDesignParameters({back_mm:0},ideas)).candidate_parameters.back_mm,0);
 assert.equal((await calculate('furniture.open_cabinet_preflight',{parameters:r.candidate_parameters})).state,'MATH_SOLVED');
 assert.equal(r.authority,'AGENT_DESIGN_PROPOSALS_NOT_OBSERVATIONS');
 const record=await designCompletionRecord(r.candidate_parameters,ideas);
 assert.equal(record.decisions.find(x=>x.id==='panel_mm').matches_proposed_value,false);
 assert.equal(record.decisions.find(x=>x.id==='depth_mm').matches_proposed_value,true);
 assert.equal(record.production_release,'NONE');
 assert.equal(await designCompletionRecord(r.candidate_parameters,{}),null);
});
test('invalid proposals and geometric conflicts cannot become solved values',async()=>{
 for(const p of [{panel_mm:{value:-1,reason:'invalid'}},{shelf_count:{value:1.2,reason:'invalid'}},{back_mm:{value:0,reason:''}},{unknown:{value:1,reason:'unsupported'}},{back_mm:{value:5,reason:'wrong',measured:true}}])await assert.rejects(normalizeDesignProposals(p));
 const r=await completeDesignParameters({width_mm:36,height_mm:1200,depth_mm:350,back_mm:0,shelf_count:3},{panel_mm:{value:18,reason:'Candidate'}});
 assert.equal((await calculate('furniture.open_cabinet_preflight',{parameters:r.candidate_parameters})).state,'CONFLICT');
});
