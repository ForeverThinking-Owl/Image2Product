import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compileDesign} from '../src/design/compile.mjs'
import {inspectSolids} from '../src/engineering/solid.mjs'
import {buildParametricPart} from '../src/engineering/occt-manufacturing.mjs'

const base={id:'P',shape:'box',size_mm:[40,30,10]}
const shape=(array,attrs={},part={},height_scale=1)=>compileDesign({height_scale,parts_spec:[{...base,...part,
  ...array?{hole_arrays:[{id:'H',origin_2d:[10,10],diameter_mm:4,...attrs}]}:{holes:[{id:'H',x:10,y:10,diameter:4,...attrs}]}}]}).inputs.parts

test('single and array STEP sections bracket the same blind floor',async()=>{
  for(const face of ['A','B'])for(const array of [false,true]){
    const parts=shape(array,{face,...array?{depth_mm:3}:{depth:3}})
    const z=face==='A'?7:3
    const r=await inspectSolids({parts,sections:[z-.001,z+.001].map(h=>({part:'P',origin:[0,0,h],normal:[0,0,1]}))})
    const volume=r.report[0].read_mm3,edges=r.sections.map(s=>s.edges)
    console.log({face,array,volume,edges})
    assert.ok(Math.abs(volume-(12000-12*Math.PI))<1e-5)
    assert.deepEqual(edges,face==='A'?[4,5]:[5,4])
  }
})
test('explicit depth conflicts fail at their source',()=>{
  for(const a of [false,true]){
    for(const bad of [{through:false},{through:1},{depth:0},{depth:null},{depth:3,depth_mm:4},{through:true,depth:3},{depth:10},{face:'X'}])
      assert.throws(()=>shape(a,bad),/P\.(holes|hole_arrays)\[0\]/)
    assert.equal(shape(a).P.holes[0].through,true)
    assert.equal(shape(a,{through:true,depth:10}).P.holes[0].through,true)
  }
})
test('scaled rotated array and independent study retain depth',async()=>{
  const parts=shape(true,{depth:3,rows:2,cols:2,pitch_x:12,pitch_y:10},{axes:[[0,1,0],[-1,0,0],[0,0,1]]},2)
  const r=await inspectSolids({parts})
  assert.ok(Math.abs(r.report[0].read_mm3-(24000-96*Math.PI))<1e-5)
  const study=await buildParametricPart({base:{type:'box',origin:[0,0,0],size:base.size_mm},hole_arrays:[{id:'H',origin_2d:[10,10],diameter_mm:4,depth_mm:3,face:'B'}]})
  assert.ok(study.ok,study.error)
  assert.equal(study.hole_array_report.independent_penetration_check.holes_tested,0)
})
