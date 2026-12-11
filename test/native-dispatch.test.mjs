import test from 'node:test';
import assert from 'node:assert/strict';
import {executeAlgorithm,mathDefinition} from '../packages/dsh-image2project/src/industrial/math/registry.js';
import {executePreferredAlgorithm,resolveNativeKernel} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
import {browserShapeRefresh} from '../packages/dsh-image2project/src/industrial/product/shape-reference.js';
import {checkReferenceRectification} from '../packages/dsh-image2project/src/industrial/math/geometry/reference-rectification-check.js';
const examples=[
 ['geometry.shape_ratio_scale',{anchor_mm:800,target_ratio:1,anchor_ratio:2/3}],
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
 ['furniture.open_cabinet',{width_mm:800.125,height_mm:1200.25,depth_mm:350.375,panel_mm:18.125,back_mm:5.125,shelf_count:3}],
 ['furniture.open_cabinet_reference_fit',{image_width_px:1000,image_height_px:1000,observation:{front_quad_px:[[100,100],[900,100],[900,900],[100,900]],features:{open_front:true,rectangular:true,full_height_sides:true,inset_horizontal_panels:true,doors:false,drawers:false,vertical_dividers:false,coplanar_front_edges:false,back:'unknown'},camera:{mode:'unknown'}},known_parameters:{width_mm:800}}]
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
  assert.equal(a.ok,true,JSON.stringify(a));assert.equal(a.execution_backend.kind,native&&mathDefinition(id).native_operation?'native_cpp':mathDefinition(id).fallback_backend);equal(a.result,b.result);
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


test('native guillotine planning, independent verification and legacy parity',async()=>{
 const stock={material_id:'M18',thickness_mm:18,u_mm:1000,v_mm:600,kerf_mm:3,trim_mm:{uMin:5,uMax:5,vMin:5,vMax:5},max_sheets:5};
 const pieces=[{id:'B',u_mm:400,v_mm:250},{id:'a',u_mm:400,v_mm:250},{id:'C',u_mm:500,v_mm:200,allow_rotate:true}].map(p=>({material_id:'M18',thickness_mm:18,allow_rotate:false,...p}));
 const a={stock,pieces};
 const r=await executePreferredAlgorithm('manufacturing.guillotine_plan',a);
 assert.equal(r.ok,true,JSON.stringify(r).slice(0,500));
 const native=await resolveNativeKernel();
 assert.equal(r.execution_backend.kind,native?'native_cpp':'python_stdlib');
 equal(r.result,executeAlgorithm('manufacturing.guillotine_plan',a).result);
 equal((await executePreferredAlgorithm('manufacturing.guillotine_plan',a)).result,r.result);
 const verify={...a,sheets:r.result.sheets};
 const v=await executePreferredAlgorithm('manufacturing.guillotine_verify',verify);
 assert.equal(v.ok,true,JSON.stringify(v).slice(0,500));
 assert.equal(v.execution_backend.kind,native?'native_cpp':'python_stdlib');
 equal(v.result,r.result.report);
 equal(v.result,executeAlgorithm('manufacturing.guillotine_verify',verify).result);
 const changed=structuredClone(verify);changed.sheets[0].tree.kerf_mm=0;
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_verify',changed)).ok,false);
 const absent=structuredClone(verify);absent.pieces.push({...pieces[0],id:'missing'});
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_verify',absent)).ok,false);
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_plan',{stock,pieces:[{...pieces[0],material_id:'other'}]})).ok,false);
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_plan',{stock,pieces:[pieces[0],pieces[0]]})).ok,false);
 const short={...stock,u_mm:100,v_mm:200,kerf_mm:0,trim_mm:{uMin:0,uMax:0,vMin:0,vMax:0},max_sheets:1};
 const part={...pieces[0],u_mm:180,v_mm:90,allow_rotate:true};
 const rotated=await executePreferredAlgorithm('manufacturing.guillotine_plan',{stock:short,pieces:[part]});
 assert.equal(rotated.ok,true,JSON.stringify(rotated).slice(0,500));
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_verify',{stock:short,pieces:[{...part,allow_rotate:false}],sheets:rotated.result.sheets})).ok,false);
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_plan',{stock:short,pieces:[{...part,allow_rotate:false}]})).ok,false);
 const full={...part,u_mm:100,v_mm:200};
 assert.equal((await executePreferredAlgorithm('manufacturing.guillotine_plan',{stock:short,pieces:[full,{...full,id:'second'}]})).ok,false);
});

test('generated-shape scaling preserves scope and checks normalized ratio domains',async()=>{
 const r=await executePreferredAlgorithm('geometry.shape_ratio_scale',{anchor_mm:800,target_ratio:1,anchor_ratio:2/3});
 assert.equal(r.ok,true);assert.equal(r.result.value_mm,1200);assert.equal(r.result.authority,'GENERATED_SHAPE_NOMINAL_SUGGESTION');
 for(const input of [{anchor_mm:800,target_ratio:0,anchor_ratio:1},{anchor_mm:800,target_ratio:2,anchor_ratio:1},{anchor_mm:800,target_ratio:1,anchor_ratio:0},{anchor_mm:-1,target_ratio:1,anchor_ratio:1}]){
  assert.equal((await executePreferredAlgorithm('geometry.shape_ratio_scale',input)).ok,false);
 }
});

test('shape refresh only updates untouched generated dimensions and blanks',()=>{
 const ratios={width_mm:2/3,height_mm:1,depth_mm:1/3};
 const tracked={width_mm:800,depth_mm:400};
 const changed=browserShapeRefresh(ratios,'height_mm',{width_mm:800,height_mm:1500,depth_mm:420},tracked);
 assert.deepEqual(changed.updates,{width_mm:1000});assert.deepEqual(changed.stale,['width_mm']);
 const fresh=browserShapeRefresh(ratios,'height_mm',{height_mm:1500,width_mm:null,depth_mm:420},{});
 assert.deepEqual(fresh.updates,{width_mm:1000});assert.deepEqual(fresh.stale,[]);
 const missing=browserShapeRefresh(ratios,'height_mm',{width_mm:800,height_mm:null,depth_mm:400},tracked);
 assert.deepEqual(missing.updates,{width_mm:null,depth_mm:null});assert.equal(missing.stale.length,2);
});
test('reference rectification parity gate refuses mismatched native result',async()=>{
 const input={image_width_px:1000,image_height_px:1000,observation:{front_quad_px:[[100,100],[900,100],[900,900],[100,900]]}};
 const analysis={geometry:{thickness_fractions:[]},rectified_shelf_rows:[]};
 const fake=async(id,args)=>{const r=executeAlgorithm(id,args);r.result.rectified_uv[0][0]=.2;return r};
 await assert.rejects(checkReferenceRectification(input,analysis,{execute:fake}),/backend disagreement/);
});
