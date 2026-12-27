import assert from 'node:assert/strict'
import {compileDesign} from '../src/design/compile.mjs'
import {buildAssemblyIncremental} from '../src/engineering/part-cache.mjs'
import {inspectStepForManufacturing} from '../src/engineering/occt-manufacturing.mjs'
const rev=(id,w,h,section_mm,extra={})=>({id,shape:'revolve',size_mm:[w,w,h],profile:{section_mm},...extra})
const build=async(...parts_spec)=>{
  const graph=compileDesign({parts_spec})
  const {cad}=await buildAssemblyIncremental(graph,{bypassCache:true})
  const step=cad.files['assembly.step']
  const {solids}=await inspectStepForManufacturing(step)
  assert.equal(solids.length,parts_spec.length)
  assert.ok(solids.every(s=>s.is_valid&&s.is_closed&&s.volume_mm3>0))
  return {solids,step,bounds:graph.envelope_mm}
}
const section=[[0,0],[20,0],[20,60],[18,60],[18,3],[0,3],[0,0]]
const p=rev('K',40,60,section)
const g1=await build(p)
const s=g1.solids[0]
assert.ok(Math.abs(s.volume_mm3-5532*Math.PI)<.001)
const circles=z=>s.faces.filter(f=>f.surface_type==='CYLINDER'&&f.bbox_mm.min[2]<z&&f.bbox_mm.max[2]>z)
  .map(f=>f.cylinder_radius_mm).sort((a,b)=>a-b)
assert.deepEqual(circles(1),[20])
assert.deepEqual(circles(30),[18,20])
assert.ok(Math.abs(24000*Math.PI-s.volume_mm3-18468*Math.PI)<.001)
console.log('G1',s.volume_mm3,circles(1),circles(30),18468*Math.PI)
const waist=r=>rev('Turn',40,80,[[0,0],[18,0],[r,35],[20,80],[0,80],[0,0]])
const a=await build(waist(12)),b=await build(waist(10))
assert.deepEqual(a.bounds,b.bounds)
assert.notDeepEqual(a.step,b.step)
assert.notEqual(a.solids[0].volume_mm3,b.solids[0].volume_mm3)
console.log('G2',a.bounds,a.solids[0].volume_mm3,b.solids[0].volume_mm3)
const flare=rev('Foil',50,42,[[9,0],[11,0],[25,42],[23,42],[9,0]],{orientation:'X_POS'})
const ring=rev('Ring',40,4,[[12,0],[20,0],[20,4],[12,4],[12,0]],{orientation:'X_POS',origin_mm:[48,0,0]})
const g3=await build(flare,ring)
assert.ok(g3.solids.every(s=>s.faces.filter(f=>['CONE','CYLINDER'].includes(f.surface_type)).length>=2))
console.log('G3',g3.bounds,g3.solids.map(s=>s.volume_mm3))
for(const count of [65,128]){
 const parts_spec=Array.from({length:count},(_,i)=>({id:'L'+i,shape:'box',origin_mm:[0,0,2*i],size_mm:[30,30,1.8]}))
 const r=await buildAssemblyIncremental(compileDesign({parts_spec}))
 assert.equal(Object.keys(r.triangles_by_part).length,count)
 console.log('G4',count,Object.keys(r.triangles_by_part).length)
}
for(const section_mm of [section.slice(1),[[0,0],[20,60],[20,0],[0,60],[0,0]],[[0,0],[20,60],[-1,0],[0,0]],[[0,0],[20,0],[20,60],[0,0]],[[0,0],[20,0],[20,0],[20,60],[0,60],[0,0]]]){
 assert.throws(()=>compileDesign({parts_spec:[rev('Renamed',40,60,section_mm)]}),/INVALID_REVOLVE/)
}
assert.throws(()=>compileDesign({parts_spec:[p],width_scale:2}),/INVALID_REVOLVE/)
for(const key of ['fillet_edges','fillet_mm','shell_spec'])
 assert.throws(()=>compileDesign({parts_spec:[{...p,[key]:1}]}),/UNSUPPORTED/)
const prof={section_mm:[[0,0],[10,0],[10,40],[0,40],[0,0]],controls_mm:{1:[[18,12],[18,28]]}}
const curved={...p,id:'Cubic',profile:prof,size_mm:[32,32,40]}
const c=await build(curved)
assert.deepEqual(c.bounds,[32,32,40])
console.log('G5 rejects + cubic',c.bounds,c.solids[0].volume_mm3)
