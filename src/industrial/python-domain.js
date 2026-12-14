// Thin transport for the fixed Python domain operations.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {pythonCandidates} from '../engine.js';

const exec=promisify(execFile);
const script=fileURLToPath(new URL('../../engine/domain/core.py',import.meta.url));
const applicationScript=fileURLToPath(new URL('../../engine/domain/application.py',import.meta.url));
const mathScript=fileURLToPath(new URL('../../engine/domain/mathematics.py',import.meta.url));
const connectorScript=fileURLToPath(new URL('../../engine/domain/connectors.py',import.meta.url));
export const domainContracts=JSON.parse(readFileSync(new URL('../../engine/domain/src/i2p_domain/contracts.json',import.meta.url),'utf8'));
const protocol='i2p-python-domain/1.0';
const operations=new Set(['host_capabilities','recognition_guide','product_analysis','structure_draft','probe','normalize_proposals','complete_design','design_record','normalize_sources','fill_sources','source_record','normalize_annotations','plan_iteration','build_cabinet_ir','build_rotating_shelf_ir','rotating_shelf_inputs','rotating_shelf_reference','build_joinery_model','build_fit_model','build_gdt_model','build_surface_model','build_bore_model']);
const applicationOperations=new Set(['project_start','project_continue','project_publish','probe','revision_head','revision_read','revision_review','revision_history','external_intake_describe','external_intake_validate','quality_snapshot','quality_case_replay']);
const mathOperations=new Set(['algorithms','execute','native_probe','native_check','format_number','execute_standard','validate_stock_pieces']);

function checkSourceUrls(operation,result){
 const records=operation==='normalize_sources'?result:
   ['fill_sources','source_record','rotating_shelf_inputs'].includes(operation)?result?.sources:
   ['build_cabinet_ir','build_rotating_shelf_ir'].includes(operation)?result?.parameter_research?.sources:null;
 for(const entry of Object.values(records??{})){
  const url=new URL(entry.url);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname||url.hostname==='localhost')throw Error('public HTTP(S) source URL required');
 }
}
const connectorOperations=new Set(['capabilities','connection_lock','providers','describe','probe','structure_cad','project_environment','component_probe','component_cad','surface_cad','topology_cad','structure_process','structure_verify','structure_package','structure_preflight','structure_workflow','design_plan','design_optimize','design_structures','design_search','design_select','supply_catalog','supply_select','supply_bom','process_catalog','process_plan','process_check','assembly_model','assembly_design','assembly_check','mechanics_model','mechanics_check','mechanics_feedback','simulation_model','simulation_solve','simulation_optimize','contact_mesh','contact_solve','contact_refine','dynamics_modes','dynamics_response','dynamics_compare','verification_plan','verification_refine','verification_assess','engineering_plan','engineering_search','engineering_select','industry_plan','design_requirements','design_strategy','design_compare','design_feedback','design_knowledge','design_prepare','design_remember','design_reuse','execute_mesh','execute_model','validate_external_step','verify_machined_step','verify_rotating_shelf']);
async function callPython(channel,operation,args={},options={}){
 const application=channel==='application',math=channel==='math',connector=channel==='connector';
 const allowed=connector?connectorOperations:math?mathOperations:application?applicationOperations:operations;
 const wireProtocol=connector?'i2p-python-connectors/1.0':math?'i2p-python-math/1.0':application?'i2p-python-application/1.0':protocol;
 const entry=connector?connectorScript:math?mathScript:application?applicationScript:script;
 const inputLimit=(math?16:application?8:2)*1024*1024;
 const outputLimit=(math?48:application?16:4)*1024*1024+4096;
 if(!allowed.has(operation))throw Error('unknown Python '+channel+' operation');
 if(options.signal?.aborted)throw Error('domain call cancelled');
 const payload=JSON.stringify({protocol:wireProtocol,operation,arguments:args},(_key,value)=>{
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('nonfinite domain input');
  return value;
 });
 if(Buffer.byteLength(payload,'utf8')>inputLimit)throw Error(channel+' request exceeds size limit');
 const explicit=options.configured||process.env.I2P_PYTHON;
 const modelTimeout=operation==='execute_model'?({connect:195000,balance:100000,upload:190000,submit:130000,poll:70000,download:320000}[args.operation]??15000):15000;
 for(const python of explicit?[explicit]:pythonCandidates()){
  if(options.signal?.aborted)throw Error('domain call cancelled');
  let output;
  try{
   const running=exec(python,['-I','-B',entry],{signal:options.signal,timeout:connector?(operation==='project_environment'?105000:['engineering_search','engineering_select'].includes(operation)?1350000:['structure_package','component_cad','surface_cad','topology_cad'].includes(operation)?390000:['structure_process','structure_verify','structure_workflow','design_plan','design_optimize','design_structures','design_search','design_select','supply_catalog','supply_select','supply_bom','process_catalog','process_plan','process_check','assembly_model','assembly_design','assembly_check','mechanics_model','mechanics_check','mechanics_feedback','simulation_model','simulation_solve','simulation_optimize','contact_mesh','contact_solve','contact_refine','dynamics_modes','dynamics_response','dynamics_compare','verification_plan','verification_refine','verification_assess','engineering_plan','engineering_search','engineering_select','industry_plan','design_requirements','design_strategy','design_compare','design_feedback','design_knowledge','design_prepare','design_remember','design_reuse'].includes(operation)?310000:operation==='structure_cad'?240000:operation==='execute_model'?modelTimeout:operation==='validate_external_step'?150000:operation==='verify_rotating_shelf'?(options.shelfJoinery?480000:335000)+(options.shelfHub?145000:0):operation==='verify_machined_step'?175000:operation==='execute_mesh'?390000:operation==='execute'?(options.shelfJoinery?690000:410000)+(options.shelfHub?280000:0):['probe','component_probe'].includes(operation)?70000:15000):math?35000:application?(operation==='project_publish'?90000:30000):15000,maxBuffer:outputLimit,windowsHide:true,encoding:'utf8'});
   running.child.stdin.on('error',()=>{});
   running.child.stdin.end(payload,'utf8');
   output=await running;
  }catch(e){
   if(e.code==='ENOENT'&&!explicit)continue;
   if(options.signal?.aborted)throw Error('domain call cancelled');
   throw Error('Python domain unavailable or failed: '+(e.code??'execution error')+'; configure Python 3.8+ with I2P_PYTHON or pythonPath');
  }
  let reply;
  try{reply=JSON.parse(output.stdout)}catch{throw Error('invalid Python domain JSON response')}
  if(!reply||reply.protocol!==wireProtocol||typeof reply.ok!=='boolean')throw Error('invalid Python domain protocol response');
  if(!reply.ok)throw Error(typeof reply.error==='string'?reply.error:'Python domain validation failed');
  if(!Object.hasOwn(reply,'result'))throw Error('missing Python domain result');
  if(!application&&!math&&!connector)checkSourceUrls(operation,reply.result);
  return reply.result;
 }
 throw Error('Python domain unavailable; install Python 3.8+ or configure I2P_PYTHON or pythonPath');
}

export const runDomain=(operation,args={},options={})=>callPython('domain',operation,args,options);
export const runApplication=(operation,args={},options={})=>callPython('application',operation,args,options);

export const runMath=(operation,args={},options={})=>callPython('math',operation,args,options);

export const runConnector=(operation,args={},options={})=>callPython('connector',operation,args,options);
