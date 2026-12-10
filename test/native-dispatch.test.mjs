import test from 'node:test';
import assert from 'node:assert/strict';
import {executeAlgorithm} from '../packages/dsh-image2project/src/industrial/math/registry.js';
import {executePreferredAlgorithm,resolveNativeKernel} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
const examples=[
 ['vision.rectify_plane',{image_width_px:1000,image_height_px:1000,quad_px:[[100,100],[900,100],[900,900],[100,900]],points_px:[[300,700]]}],
 ['vision.rectify_plane',{image_width_px:1000,image_height_px:1000,quad_px:[[102,98],[921,157],[786,902],[141,840]],points_px:[[300,700],[500,500]]}],
 ['furniture.open_cabinet_preflight',{parameters:{width_mm:800,panel_mm:18}}],
 ['furniture.open_cabinet_preflight',{parameters:{width_mm:800,height_mm:1200,depth_mm:350,panel_mm:18,back_mm:5,shelf_count:3}}],
 ['furniture.open_cabinet_preflight',{parameters:{width_mm:36,height_mm:80,depth_mm:5,panel_mm:18,back_mm:5,shelf_count:3}}],
 ['furniture.open_cabinet_preflight',{parameters:{width_mm:'800',panel_mm:18,back_mm:0,shelf_count:0}}],
 ['geometry.face_contacts',{parts:[
 {id:'lower',origin_mm:{x:0,y:0,z:0},size_mm:{x:100,y:20,z:18}},
 {id:'upper',origin_mm:{x:0,y:0,z:18},size_mm:{x:100,y:20,z:10}}]}],
 ['geometry.planar_ratio',{anchor_mm:500,observed_px:333,anchor_px:110}],
 ['geometry.even_openings',{span_mm:100,thickness_mm:10,divider_count:2}],
 ['geometry.centered_row',{span_mm:100,pitch_mm:20,count:3}],
 ['geometry.orthographic_box',{origin_mm:{x:1,y:2,z:3},size_mm:{x:10,y:20,z:30}}],
 ['manufacturing.panel_blank',{finished_u_mm:100,finished_v_mm:200,bands:{uMin:1,uMax:2,vMin:3,vMax:4}}],
 ['manufacturing.panel_metrics',{u_mm:100,v_mm:200,thickness_mm:18,density_kg_m3:700}],
 ['engineering.shelf_beam',{span_mm:600,depth_mm:300,thickness_mm:18,total_load_N:100,elastic_modulus_MPa:2500}],
 ['furniture.open_cabinet',{width_mm:800.125,height_mm:1200.25,depth_mm:350.375,panel_mm:18.125,back_mm:5.125,shelf_count:3}]
];
function equal(a,b){
 if(typeof b==='number'){assert.ok(typeof a==='number'&&Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b)),a+' != '+b);return}
 if(b&&typeof b==='object'){assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());for(const k of Object.keys(b))equal(a[k],b[k]);return}
 assert.equal(a,b);
}
test('native preferred execution preserves registered contracts',async()=>{
 const native=await resolveNativeKernel();
 if(!native&&process.env.I2P_REQUIRE_NATIVE==='1')assert.fail('required native executable missing');
 for(const [id,input] of examples){
  const a=await executePreferredAlgorithm(id,input),b=executeAlgorithm(id,input);
  assert.equal(a.ok,true,JSON.stringify(a));assert.equal(a.execution_backend.kind,native?'native_cpp':'js_compatibility');equal(a.result,b.result);
 }
 const invalid=await executePreferredAlgorithm('geometry.even_openings',{span_mm:'100',thickness_mm:10,divider_count:2});
 assert.equal(invalid.ok,false);
});
test('native-only linear algebra and vector metrics',async()=>{
 const native=await resolveNativeKernel();
 const sol=await executePreferredAlgorithm('linear.solve_dense',{matrix:[[0,2],[1,3]],rhs:[4,7]});
 if(!native){assert.equal(sol.error,'NATIVE_KERNEL_REQUIRED');return}
 assert.equal(sol.ok,true,JSON.stringify(sol));equal(sol.result.solution,[1,2]);assert.ok(sol.result.relative_backward_error<1e-12);
 const singular=await executePreferredAlgorithm('linear.solve_dense',{matrix:[[1,2],[2,4]],rhs:[3,6]});
 assert.equal(singular.ok,false);
 const v=await executePreferredAlgorithm('geometry.vector3_metrics',{a:[1,0,0],b:[0,1,0]});assert.equal(v.ok,true,JSON.stringify(v));equal(v.result.cross_product,[0,0,1]);equal(v.result.distance,Math.SQRT2);
});

test('face contact rejects overlap and duplicate identifiers',async()=>{
 const p={id:'a',origin_mm:{x:0,y:0,z:0},size_mm:{x:10,y:10,z:10}};
 assert.equal((await executePreferredAlgorithm('geometry.face_contacts',{parts:[p,{...p,id:'b'}]})).ok,false);
 assert.equal((await executePreferredAlgorithm('geometry.face_contacts',{parts:[p,p]})).ok,false);
});

test('rectification rejects degenerate and out-of-image points',async()=>{
 const good={image_width_px:1000,image_height_px:1000,quad_px:[[100,100],[900,100],[900,900],[100,900]],points_px:[]};
 for(const invalid of [{...good,quad_px:[[1,1],[3,3],[5,5],[6,6]]},{...good,points_px:[[1000,0]]},{...good,image_width_px:1000.5}]){
  assert.equal((await executePreferredAlgorithm('vision.rectify_plane',invalid)).ok,false);
 }
 const many=await executePreferredAlgorithm('vision.rectify_plane',{...good,points_px:Array.from({length:1024},()=>[500,500])});
 assert.equal(many.ok,true,JSON.stringify(many).slice(0,300));assert.equal(many.result.rectified_uv.length,1024);
});
