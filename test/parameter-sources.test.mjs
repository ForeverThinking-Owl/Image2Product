import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeParameterSources,fillFromSources,parameterSourceRecord} from '../packages/dsh-image2project/src/industrial/product/parameter-sources.js';
import {completeDesignParameters} from '../packages/dsh-image2project/src/industrial/product/design-completion.js';
const datum={value:350,unit:'mm',kind:'REFERENCE_PRODUCT_SPEC',url:'https://example.com/spec',title:'Synthetic fixture',publisher:'Synthetic publisher',locator:'Dimensions table',accessed_on:'2026-12-10',applicability:'Synthetic reference only; not original product'};
test('public specification references fill gaps, retain earlier targets and remain distinct from design imagination',async()=>{
 const p=await fillFromSources({width_mm:800,depth_mm:null},{depth_mm:datum});
 assert.equal(p.candidate_parameters.depth_mm,350);
 assert.deepEqual(p.filled_fields,['depth_mm']);
 assert.equal((await completeDesignParameters(p.candidate_parameters,{depth_mm:{value:400,reason:'candidate'}})).candidate_parameters.depth_mm,350);
 const retained=await fillFromSources({depth_mm:300},{depth_mm:datum});
 assert.equal(retained.candidate_parameters.depth_mm,300);assert.equal(retained.conflicts.length,1);
 assert.equal((await parameterSourceRecord({depth_mm:300},{depth_mm:datum})).decisions[0].matches_source_value,false);
 assert.equal((await parameterSourceRecord({depth_mm:350},{depth_mm:datum})).authority,'HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED');
 assert.equal(await parameterSourceRecord({},{}),null);
 for(const bad of [{...datum,unit:'cm'},{...datum,accessed_on:'2026-02-31'},{...datum,url:'javascript:alert(1)'},{...datum,applicability:''},{...datum,measured:true}])await assert.rejects(normalizeParameterSources({depth_mm:bad}));
});
