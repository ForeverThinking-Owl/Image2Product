import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runMath} from '../packages/dsh-image2project/src/industrial/python-domain.js';
import {executeStandardAlgorithm} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
import {formatEngineeringNumber} from '../packages/dsh-image2project/src/industrial/product/display-number.js';
import {createRuntime} from '../skills/image2project/scripts/runtime.mjs';
const catalog=JSON.parse(await fs.readFile(new URL('../packages/dsh-image2project/engine/domain/src/i2p_math/knowledge/catalog.json',import.meta.url),'utf8'));
test('knowledge kinds are distinct, and all executable algorithms are mapped',async()=>{
 const ids=new Set((await runMath('algorithms')).algorithms.map(a=>a.id));
 const knowledgeIds=new Set();
 for(const entry of catalog.entries){
  assert.ok(Object.hasOwn(catalog.kinds,entry.kind));
  assert.ok(entry.id&&entry.version&&entry.statement&&entry.assumptions.length);
  assert.ok(!knowledgeIds.has(entry.id));knowledgeIds.add(entry.id);
  assert.ok(entry.algorithms.every(id=>ids.has(id)));
 }
 for(const id of ids)assert.ok(catalog.entries.some(e=>e.algorithms.includes(id)),id);
 assert.equal(catalog.entries.filter(e=>e.kind==='empirical_formula').length,0);
 assert.ok(catalog.entries.some(e=>e.id==='model.shelf_beam'&&e.kind==='engineering_model'));
 assert.ok(catalog.entries.some(e=>e.id==='heuristic.guillotine_best_fit'&&e.kind==='heuristic'));
});
test('eight fractional places are a presentation policy, not solver precision',async()=>{
 const values=[Math.PI,Math.E,Math.SQRT2,(1+Math.sqrt(5))/2];
 const constants=catalog.entries.filter(e=>e.kind==='mathematical_constant');
 assert.deepEqual(values.map(v=>formatEngineeringNumber(v)),constants.map(e=>e.decimal_8));
 for(const [v,s] of [[1/3,'0.33333333'],[277.5,'277.5'],[18,'18'],[1e-9,'1e-9'],[-1e-10,'-1e-10'],[-0,'0'],[1e21,'1e21'],[1.234567891,'1.23456789']])assert.equal(formatEngineeringNumber(v),s);
 assert.equal(formatEngineeringNumber(1/3,2),'0.33');
 assert.throws(()=>formatEngineeringNumber(1,9));
 assert.throws(()=>formatEngineeringNumber(Infinity));
 const r=await executeStandardAlgorithm('geometry.even_openings',{span_mm:100,thickness_mm:10,divider_count:2});
 assert.equal(r.result.value_mm,80/3);
 assert.notEqual(r.result.value_mm,Number(formatEngineeringNumber(r.result.value_mm)));
});
test('knowledge is discoverable without a new tool or external provider',async()=>{
 const rt=await createRuntime();
 const result=await rt.call('i2p_algorithms',{knowledge_kind:'mathematical_constant'});
 assert.equal(result.ok,true);
 assert.ok(result.knowledge.entries.every(e=>e.kind==='mathematical_constant'));
 assert.equal(result.knowledge.entries.length,4);
 assert.ok(result.algorithms.every(a=>a.knowledge_ids.length));
 assert.equal(result.algorithms.length,17);assert.ok(result.optional_backends.every(b=>b.status==='NOT_REGISTERED'));
 assert.equal(result.algorithms.filter(a=>a.fallback_backend==='python_stdlib').length,15);
 const empirical=await rt.call('i2p_algorithms',{knowledge_kind:'empirical_formula'});
 assert.equal(empirical.knowledge.entries.length,0);
 assert.equal(empirical.knowledge.empirical_formula_policy.status,'NO_VALIDATED_ENTRIES');
});
