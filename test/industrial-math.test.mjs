import {calculate,rejects} from './math-fixtures.mjs';
import {executeStandardAlgorithm} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
const guillotinePlan=a=>calculate('manufacturing.guillotine_plan',a);
const verifyGuillotine=({stock,pieces,sheets})=>executeStandardAlgorithm('manufacturing.guillotine_verify',{stock,pieces,sheets});
const panelMetrics=a=>calculate('manufacturing.panel_metrics',a);
const contactRectangles=a=>calculate('geometry.face_contacts',a);
const orthographicBox=({origin_mm,size_mm})=>calculate('geometry.orthographic_box',{origin_mm,size_mm});
import {inspectHardwareProfile,checkHardwareFit} from '../packages/dsh-image2project/src/industrial/connections/hardware/profiles.js';

async function runFixture(){
 const assert=(a,n)=>{if(!a)throw Error(n)};
 let passed=0;const check=(a,n)=>{assert(a,n);passed++};
 const stock={material_id:"M18",thickness_mm:18,u_mm:1000,v_mm:600,kerf_mm:3,trim_mm:{uMin:5,uMax:5,vMin:5,vMax:5},max_sheets:5};
 const pieces=[{id:"P1",u_mm:400,v_mm:250,thickness_mm:18,material_id:"M18",allow_rotate:false},{id:"P2",u_mm:400,v_mm:250,thickness_mm:18,material_id:"M18",allow_rotate:false},{id:"P3",u_mm:500,v_mm:200,thickness_mm:18,material_id:"M18",allow_rotate:true}];
 const plan=(await guillotinePlan({stock,pieces}));check(plan.report.ok&&plan.report.pieces===3,"cut plan");check(plan.report.sheets===1,"one sheet");
 check(JSON.stringify(plan)===JSON.stringify((await guillotinePlan({stock,pieces}))),"deterministic packing");
 check(plan.report.kerf_area_mm2>0,"kerf accounted");
 const changed=JSON.parse(JSON.stringify(plan));changed.sheets[0].tree.kerf_mm=0;check(!(await verifyGuillotine(changed)).ok,"tamper kerf");
 check(!(await verifyGuillotine({...plan,pieces:[...pieces,{...pieces[0],id:"missing"}]})).ok,"missing piece");
 check(await rejects(()=>guillotinePlan({stock,pieces:[{...pieces[0],u_mm:1001}]})),"oversized piece");
 check(await rejects(()=>guillotinePlan({stock,pieces:[{...pieces[0],thickness_mm:12}]})),"material mismatch");
 check(await rejects(()=>guillotinePlan({stock,pieces:[pieces[0],pieces[0]]})),"duplicate id");
 check(await rejects(()=>guillotinePlan({stock:{...stock,max_sheets:1},pieces:[{...pieces[0],u_mm:990,v_mm:590},{...pieces[1]}]})),"stock exhaustion");
 const profile={schema_version:"i2p-hardware/1.0",device_id:"test-saw",device_type:"panel_saw",manufacturer:"Synthetic",model:"fixture",source:{type:"OPERATOR_DECLARED",reference:"unit test only",revision:"1"},limits:{max_sheet_u_mm:1000,max_sheet_v_mm:600,min_part_u_mm:30,min_part_v_mm:30,min_thickness_mm:3,max_thickness_mm:30,kerf_mm:3}};
 check(inspectHardwareProfile(profile).live_probe==="NOT_RUN","not live");
 check((await checkHardwareFit({profile,job:{stock,pieces}})).fit,"saw envelope");
 check(!(await checkHardwareFit({profile,job:{stock:{...stock,kerf_mm:4},pieces}})).fit,"kerf mismatch");
 check(await rejects(()=>inspectHardwareProfile({...profile,limits:{...profile.limits,min_thickness_mm:40}})),"inverted limits");
 const q={u_mm:100,v_mm:200,thickness_mm:18,density_kg_m3:700};
 check(Math.abs((await panelMetrics(q)).mass_kg-.252)<1e-10,"panel mass units");
 const a={id:"a",origin_mm:{x:0,y:0,z:0},size_mm:{x:100,y:20,z:18}},b={id:"b",origin_mm:{x:0,y:0,z:18},size_mm:{x:100,y:20,z:10}};
 check((await contactRectangles({parts:[a,b]})).contacts[0].area_mm2===2000,"contact rectangle");
 check(await rejects(()=>contactRectangles({parts:[a,{...b,origin_mm:{x:0,y:0,z:10}}]})),"overlap rejection");
 check((await orthographicBox(a)).front.height_mm===18,"projected bounds");
 check(await rejects(()=>orthographicBox({...a,size_mm:{x:0,y:20,z:18}})),"zero size");
 return {passed,sheets:plan.report.sheets,utilization:plan.report.utilization,cut_count:plan.report.cut_count};
}

export {};

console.log(JSON.stringify(await runFixture(),null,2));
