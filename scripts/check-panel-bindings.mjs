import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {compute} from '../dist/image2project-plugin/skills/image2project/scripts/native/dispatch.mjs'
import assert from 'node:assert/strict'

const report=[]
for(const [w,operations,uses] of [[1200,134,127],[1300,146,134]]){
  const {product_ir:ir,inputs,jobs,bindings,results,report:old}=JSON.parse(readFileSync(join(process.argv[2],'panel-'+w+'.json')))
  assert.equal(inputs.width_mm,w)
  const span=w-2*inputs.thickness_mm
  assert.equal(ir.parts.H03.size_mm.x,span)
  assert.equal(ir.operations.length,operations)
  assert.equal(bindings.length,uses)
  assert.equal(old.status,'INCOMPLETE')
  assert.equal(old.checks.length,35)
  const fresh=new Map()
  let maxDiff=0
  const compare=(a,b,path)=>{
    if(typeof a==='number'){
      const diff=Math.abs(a-b)
      assert.ok(Number.isFinite(b)&&diff<=Math.max(1e-12,1e-11*Math.max(Math.abs(a),Math.abs(b))),path+' '+a+' vs '+b)
      maxDiff=Math.max(maxDiff,diff)
    }else if(a&&typeof a==='object'){
      assert.equal(Array.isArray(a),Array.isArray(b))
      assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path)
      for(const key in a)compare(a[key],b[key],path+'.'+key)
    }else assert.equal(a,b,path)
  }
  for(const [key,job] of Object.entries(jobs)){
    const r=results[key]
    // Captured internal panel jobs include explicit sheet weights, even in currency XXX.
    // Replay their numeric objective. Never surface these optimization weights as a quote.
    const next=compute(r.algorithm,r.algorithm.startsWith('manufacturing.nesting_')?{...job,cost_objective:true}:job)
    assert.deepEqual(next.units,r.units)
    assert.equal(next.version,r.version)
    compare(r.result,next.result,r.algorithm)
    fresh.set(key,next)
  }
  assert.equal(new Set(bindings.map(b=>b.result)).size,fresh.size)
  const links=bindings.map(({target,result:key})=>{
    assert.ok(fresh.has(key)&&target)
    const {algorithm,input_sha256,result_sha256}=fresh.get(key)
    return {target,algorithm,input_sha256,result_sha256}
  })
  report.push({scope:'independent recomputation of recorded inputs only',width_mm:w,span,original_status:old.status,
    original_checks:old.checks.length,original_operations:operations,recomputed:fresh.size,uses,maxDiff,links})
}
console.log(JSON.stringify(report))
