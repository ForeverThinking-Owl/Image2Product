import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {deflateSync} from 'node:zlib';
import {openProductStore,sha} from '../packages/dsh-image2project/src/industrial/product/store.js';
import {parameterForm} from '../packages/dsh-image2project/src/industrial/product/parameter-form.js';
// Synthetic raster for IO/provenance tests. It is not evidence of a real vision detector.
function raster(w,h){
 const crc=b=>{let c=0xffffffff;for(const v of b){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0};
 const chunk=(type,b)=>{const t=Buffer.from(type),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(b.length);tail.writeUInt32BE(crc(Buffer.concat([t,b])));return Buffer.concat([head,t,b,tail])};
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=0;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.alloc((w+1)*h))),chunk('IEND',Buffer.alloc(0))]);
}
test('reference evidence is bound to source and reviewed revision; unsupported fit cannot advance HEAD',async t=>{
 const runs=await fs.mkdtemp(path.join(os.tmpdir(),'i2p-reference-'));t.after(()=>fs.rm(runs,{recursive:true,force:true}));
 const root=path.join(runs,'cabinet');await fs.mkdir(root);const photo=path.join(root,'synthetic.png'),image=raster(1000,800);await fs.writeFile(photo,image);
 const recognition=path.join(root,'recognition.json'),doc={run_id:'cabinet',source:{sha256:sha(image)},object_category:['furniture'],subjects:[{id:'S1',name:'test cabinet',category:'furniture',is_manmade:true,must_keep:true,components:[]}]};
 const rec=Buffer.from(JSON.stringify(doc));await fs.writeFile(recognition,rec);
 const m={run_id:'cabinet',title:'Synthetic cabinet fixture',input:{archived_path:photo,sha256:sha(image)},recognition:{file:recognition,sha256:sha(rec)}};
 await fs.writeFile(path.join(root,'manifest.json'),JSON.stringify(m));
 const store=await openProductStore({runsRoot:runs,repoRoot:runs,runId:'cabinet'});
 const p=(u,v)=>[100+400*u,80+600*v],horizontal=v=>[p(.0225,v),p(.9775,v)],vertical=u=>[p(u,.015),p(u,.985)];
 const observation={front_quad_px:[p(0,0),p(1,0),p(1,1),p(0,1)],camera:{mode:'front_parallel',reference:'synthetic geometry',square_pixels:true,undistorted:true},features:{open_front:true,rectangular:true,full_height_sides:true,inset_horizontal_panels:true,doors:false,drawers:false,vertical_dividers:false,all_shelves_visible:true,coplanar_front_edges:true,back:'unknown'},inner_edges:{left:vertical(.0225),right:vertical(.9775),top:horizontal(.015),bottom:horizontal(.985)},shelves:Array.from({length:3},(_,i)=>{const v=(i+1)*295.5/1200;return {top:horizontal(v),bottom:horizontal(v+.015)}})};
 await assert.rejects(store.analyzeReference({subject_id:'absent',observation}),/subject_id/);
 const context={origin:'HOST_MODEL',image_sha256:sha(image),image_width_px:1000,image_height_px:800,coordinate_space:'ORIGINAL_RASTER_PIXELS',limitations:['Synthetic annotation fixture, not a measured object']};
 await assert.rejects(store.analyzeReference({subject_id:'S1',observation,annotation_context:{...context,image_width_px:999}}),/image identity or raster/);
 await assert.rejects(store.analyzeReference({subject_id:'S1',observation,annotation_context:{...context,image_sha256:'0'.repeat(64)}}),/image identity or raster/);
 const ref=await store.analyzeReference({subject_id:'S1',observation,known_parameters:{width_mm:800},annotation_context:context});
 assert.deepEqual(ref.annotation_context,context);
 assert.equal(ref.rectification_checks[0].face,'front');
 assert.equal(ref.rectification_checks[0].point_count,24);
 assert.equal(ref.rectification_checks[0].authority,'NUMERICAL_PARITY_ONLY_NOT_PIXEL_ACCURACY');
 if(process.env.I2P_REQUIRE_NATIVE==='1')assert.equal(ref.rectification_checks[0].execution_backend.kind,'native_cpp');
 assert.equal(ref.analysis.suggestions.height_mm,1200);
 assert.equal(ref.analysis.suggestions.panel_mm,18);
 assert.equal(ref.preflight.state,'NEED_PARAMETERS');
 const form=await parameterForm(store,{reference_sha256:ref.reference_sha256});
 const html=await fs.readFile(form.file,'utf8');assert.ok(html.includes('data:image/png;base64,'));assert.ok(html.includes('id="apply"'));assert.ok(html.includes(ref.reference_sha256));assert.ok(html.includes('Synthetic annotation fixture'));assert.ok(html.includes('Rectification numerical checks'));
 const unsupported=await store.analyzeReference({subject_id:'S1',observation:{...observation,features:{...observation.features,doors:true}}});
 const state=await store.get(),args={expected_revision:null,source_binding_sha256:state.source_binding_sha256,parameters:{width_mm:800,height_mm:1200,depth_mm:350,panel_mm:18,back_mm:5,shelf_count:3},intent:'replicate',approval:{confirmed:true,user_answer:'Synthetic test approval of nominal profile'}};
 assert.equal((await store.save({...args,reference_sha256:unsupported.reference_sha256})).error,'CABINET_REFERENCE_NOT_MATCHED');
 assert.equal(await store.head(),null);
 const saved=await store.save({...args,reference_sha256:ref.reference_sha256});assert.equal(saved.ok,true);
 assert.equal(saved.reference_binding.reference_sha256,ref.reference_sha256);
 assert.equal((await store.current(saved.revision_sha256)).doc.reference_binding.reference_sha256,ref.reference_sha256);
 await fs.appendFile(ref.file,'tampered');await assert.rejects(store.current(saved.revision_sha256),/reference analysis hash mismatch/);
});
