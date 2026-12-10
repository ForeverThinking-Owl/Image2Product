import {scalePlanarRatio,evenOpenings,centeredRow,panelBlank,simplySupportedShelf,deriveCabinet} from '../packages/dsh-image2project/src/industrial/furniture/panel-cabinet.js';

function assert(condition,message){if(!condition)throw Error(message)}

function near(a,b){return Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b))}

function rejects(f){try{f();return false}catch{return true}}

function runFixtures(){
 const input={width_mm:800,height_mm:1200,depth_mm:350,panel_mm:18,back_mm:5,shelf_count:3};
 const v=deriveCabinet(input);
 assert(v.derived.part_count===8,'8 physical panels');
 assert(v.derived.internal_width_mm===764&&v.derived.body_depth_mm===345&&v.derived.clear_opening_mm===277.5,'computed dimensions');
 assert(v.parts.filter(x=>x.role==='fixed_shelf').map(x=>x.origin_mm.z).join(',')==='295.5,591,886.5','correct shelf positions');
 assert(v.finished_panel_schedule.reduce((s,x)=>s+x.quantity,0)===8,'schedule count matches');
 assert(near(v.derived.solid_volume_mm3,2*1200*345*18+5*764*345*18+800*1200*5),'volume');
 assert(deriveCabinet({...input,back_mm:0,shelf_count:0}).derived.part_count===4,'open no back no shelf');
 assert(rejects(()=>deriveCabinet({...input,height_mm:80})),'reject consumed height');
 assert(rejects(()=>deriveCabinet({...input,width_mm:36})),'reject consumed width');
 assert(rejects(()=>deriveCabinet({...input,depth_mm:5})),'reject consumed depth');
 assert(rejects(()=>deriveCabinet({...input,shelf_count:1.5})),'reject fractional shelves');
 assert(rejects(()=>deriveCabinet({...input,panel_mm:'18'})),'reject implicit type conversion');
 assert(scalePlanarRatio(800,500,1000).value_mm===400,'scale ratio');
 assert(centeredRow(160,32,3).join(',')==='48,80,112','centered row');
 assert(rejects(()=>centeredRow(50,32,3)),'reject impossible row');
 const blank=panelBlank(764,345,{uMin:1,uMax:1,vMin:2,vMax:0});assert(blank.blank_u_mm===762&&blank.blank_v_mm===343,'additive edge bands');
 assert(rejects(()=>panelBlank(1,345,{uMin:1,uMax:1,vMin:0,vMax:0})),'reject consumed blank');
 const s=simplySupportedShelf({span_mm:600,depth_mm:300,thickness_mm:18,total_load_N:100,elastic_modulus_MPa:3000});
 assert(near(s.second_moment_mm4,145800),'section moment');
 assert(near(s.max_deflection_mm,5*100*600**3/(384*3000*145800)),'beam formula');
 assert(v.production_release==='NONE'&&v.engineering_blockers.length>=5,'release gates');
 return {assertions:19,example:v.derived};
}
console.log(JSON.stringify(runFixtures(),null,2));
