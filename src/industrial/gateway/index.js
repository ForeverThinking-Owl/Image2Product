// Explicit adapter registry and one revision-bound job/receipt lifecycle.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PLUGIN_VERSION} from '../../manifest.js';
import {refreshConnection} from '../connections/refresh.js';
import {sha,bytes,digest,safeDir,readRegular,atomic} from '../product/store.js';
import {runConnector,runApplication} from '../python-domain.js';
import {shelf} from '../product/profiles.js';
import {writeCadViewer,cadViewerHtml} from '../connections/software/cadquery.js';
import {checkReinspectionBinding,verifyReinspectionGate} from '../workflow/quality-records.js';
const options=(config,signal)=>({configured:config?.pythonPath,signal});
const configuration=config=>({pythonPath:config?.pythonPath??'',cadPythonPath:config?.cadPythonPath??'',blenderPath:config?.blenderPath??''});
export const providers=(config,signal)=>runConnector('providers',{},options(config,signal));
const describe=(id,config,signal)=>runConnector('describe',{provider_id:id},options(config,signal));
const probe=(id,config,signal,profile_id)=>runConnector('probe',{provider_id:id,profile_id,configuration_values:configuration(config)},options(config,signal));
export async function probeProvider(id,config,signal,profile_id){
 const p=await probe(id,config,signal,profile_id);if(!p.ok)return p;
 return {ok:true,provider_id:id,available:p.available,version:p.version,mesh_validator:p.mesh_validator??null,reason:p.reason??null,...(p.scope?{scope:p.scope}:{})};
}
async function artifact(root,file,id,kind,authority){
 const data=await readRegular(root,file);
 return {id,path:path.relative(root,file).split(path.sep).join('/'),sha256:sha(data),kind,authority};
}
const categoriesFor=(receipt,outputs)=>Object.fromEntries(['web','print','engineering','scripts','reports','logs','inputs'].map(k=>[k,[...receipt.inputs,...outputs].filter(a=>a.id.startsWith(k+'/'))]));
const indexFor=(receipt,outputs,pluginVersion=PLUGIN_VERSION,channels)=>({schema_version:'i2p-delivery-index/1.0',run_id:receipt.run_id,job_id:receipt.job_id,revision_sha256:receipt.input_revision_sha256,plugin_version:pluginVersion,...(receipt.cad_mode?{cad_mode:receipt.cad_mode}:{}),provider:receipt.provider,categories:categoriesFor(receipt,outputs),...(channels?{channels}:{}),checks:receipt.checks,warnings:receipt.warnings,production_release:'NONE'});
async function revisionJob(store,revision,provider,capability,fields,signal,execute){
 return store.locked(async()=>{
  const rev=await store.current(revision);
  const jobId=randomUUID();
  if(rev.doc.product_ir.profile_id===shelf.id){
   if(provider.id!=='cadquery.assembly'||capability!=='geometry.assembly'||fields.cad_mode||fields.external_intake)
    throw Error('Rotating shelves require nominal CadQuery execution. Cabinet imports and machining are unsupported.');
   const scenario=Object.hasOwn(fields,'motion_scenario')?fields.motion_scenario:{path:'SYMMETRIC',start_deg:90,end_deg:270};
   const preflight=await shelf.motion(rev.doc.product_ir.nominal_geometry.nominal_inputs,scenario,store.domainOptions);
   if(!preflight.ok)throw Error(preflight.error||'Invalid shelf motion scenario');
   for(const [key,solve] of [['joinery_spec',shelf.shelfJoinery],['stock_spec',shelf.stock],['hub_spec',shelf.hub]]){
    if(!Object.hasOwn(fields,key))continue;
    const plan=await solve(rev.doc.product_ir.nominal_geometry.nominal_inputs,fields[key],store.domainOptions);
    if(!plan.ok)throw Error(plan.error||'Invalid shelf '+key);
   }
   const withStack=Object.hasOwn(fields,'stack_spec');
   if(withStack||Object.hasOwn(fields,'pivot_spec')){
    if(!fields.pivot_spec)throw Error('Supply pivot_spec for a sleeve or a washer stack');
    const design=rev.doc.product_ir.nominal_geometry.nominal_inputs;
    const fit=withStack?await shelf.pivotStack(design,fields.pivot_spec,fields.stack_spec,store.domainOptions):
     await shelf.pivot(design,fields.pivot_spec,store.domainOptions);
    if(!fit.ok)throw Error(fit.error||'Invalid shelf pivot candidate');
   }
   fields={...fields,job_id:jobId,transition_sha256:rev.transition_sha256,motion_scenario:scenario,
    manufacturing_schema:'i2p-shelf-manufacturing/1.0'};
  }else{
   for(const key of ['motion_scenario','pivot_spec','stack_spec','joinery_spec','stock_spec','hub_spec'])if(Object.hasOwn(fields,key))throw Error(key+' requires a rotating shelf revision');
  }
  const jobs=await safeDir(store.root,path.join(store.dir,'jobs')),jobDir=path.join(jobs,jobId);
  await fs.mkdir(jobDir);
  const inputs=await safeDir(store.root,path.join(jobDir,'inputs'));
  const request=path.join(inputs,'request.json'),receiptFile=path.join(jobDir,'receipt.json');
  await fs.writeFile(request,bytes({run_id:store.runId,revision_sha256:rev.revision,product_ir:rev.doc.product_ir,...fields,plugin_version:PLUGIN_VERSION}),{flag:'wx'});
  const reviewFile=path.join(inputs,'design-review.json');
  await fs.writeFile(reviewFile,bytes(rev.review),{flag:'wx'});
  const irFile=path.join(inputs,'product-ir.json');
  await fs.copyFile(rev.file,irFile,fs.constants.COPYFILE_EXCL);
  if(sha(await readRegular(store.root,irFile))!==rev.revision)throw Error('copied Product IR mismatch');
  const receipt={schema_version:'i2p-provider-result/1.0',run_id:store.runId,job_id:jobId,capability_id:capability,...(fields.cad_mode?{cad_mode:fields.cad_mode}:{}),provider,status:'UNKNOWN',input_revision_sha256:rev.revision,inputs:[await artifact(store.root,irFile,'inputs/product-ir.json','product_ir','ENGINEERING_DRAFT'),await artifact(store.root,request,'inputs/request.json','provider_request','ENGINEERING_DRAFT'),await artifact(store.root,reviewFile,'inputs/design-review.json','nominal_design_review','ENGINEERING_DRAFT')],outputs:[],checks:[],warnings:['Execution not confirmed; do not use partial outputs.']};
  async function save(){const data=bytes(receipt);await atomic(receiptFile,data);await atomic(path.join(jobDir,'receipt.sha256'),Buffer.from(sha(data)+'\n'))}
  await save();
  try{
   const result=await execute({rev,jobDir,inputs,receipt,save});
   if(signal?.aborted)throw Error('cancelled');
   if(result.blocked){receipt.status='BLOCKED';receipt.warnings=[result.blocked]}
   else{
    await store.current(rev.revision);
    if(signal?.aborted)throw Error('cancelled');
    receipt.outputs=await Promise.all(result.files.map(([file,kind,authority])=>artifact(store.root,path.join(jobDir,file),file,kind,authority)));
    receipt.checks=result.checks;receipt.warnings=result.warnings;
    const index=path.join(jobDir,'delivery-index.json');
    await fs.writeFile(index,bytes(indexFor(receipt,receipt.outputs,PLUGIN_VERSION,result.channels)),{flag:'wx'});
    receipt.outputs.push(await artifact(store.root,index,'delivery-index.json','delivery_index','ENGINEERING_DRAFT'));
    if(signal?.aborted)throw Error('cancelled');
    receipt.status='SUCCEEDED';
   }
  }catch(e){receipt.status=signal?.aborted?'CANCELLED':'FAILED';receipt.outputs=[];receipt.checks=[];receipt.warnings=[String(e.message||e).slice(0,2000),'Partial output is not a validated delivery.']}
  await save();
  return {ok:receipt.status==='SUCCEEDED',job_dir:jobDir,delivery_index:receipt.status==='SUCCEEDED'?path.join(jobDir,'delivery-index.json'):null,...(receipt.status==='SUCCEEDED'?{}:{error:receipt.warnings[0]}),run_dir:store.root,receipt_file:receiptFile,receipt,production_release:'NONE'};
 });
}
export async function executeProvider(store,args,config,signal){
 const declaration=await describe(args.provider_id,config,signal);
 if(!declaration.ok)return declaration;
 const adapter=declaration.provider;
 if(adapter.capability_id!==args.capability_id)throw Error('provider/capability mismatch');
 const mode=args.cad_mode??'nominal';
 if(!['nominal','machined_joinery'].includes(mode))throw Error('unsupported CAD mode');
 if(mode==='machined_joinery'){
  for(const key of ['motion_scenario','pivot_spec','stack_spec','joinery_spec','stock_spec','hub_spec'])if(Object.hasOwn(args,key))throw Error(key+' requires nominal shelf CAD');
  if(args.provider_id!=='cadquery.assembly'||args.capability_id!=='geometry.assembly')throw Error('machined STEP provider/capability mismatch');
  if(Object.hasOwn(args,'print_scale'))throw Error('machined STEP is an engineering-only mode; no print_scale');
  const configured={...config,pythonPath:config?.pythonPath||store.domainOptions?.configured};
  return revisionJob(store,args.revision_sha256,{id:args.provider_id,version:'unknown',transport:adapter.transport},args.capability_id,{cad_mode:mode},signal,async({rev,jobDir,receipt})=>{
   const joint=rev.doc.product_ir.joinery_model;
   if(joint?.status!=='NOMINAL_CONNECTIONS_COMPLETE'||joint.connector_count<1||joint.connector_count>64)return {blocked:'Complete reviewed nominal joinery with 1..64 connectors required for machined STEP'};
   const result=await runConnector('execute_machined_step',{root:store.root,run_id:store.runId,job_id:path.basename(jobDir),revision_sha256:rev.revision,configuration_values:configuration(configured)},options(configured,signal));
   if(signal?.aborted)throw Error('cancelled');
   if(result.blocked)return result;
   if(result.ok!==true||result.version!=='2.8.0'||!Array.isArray(result.files))throw Error('invalid machined STEP execution result');
   receipt.provider.version=result.version;
   return result;
  });
 }
 const printScale=Object.hasOwn(args,'print_scale')?args.print_scale:0.1;
 if(typeof printScale!=='number'||!Number.isFinite(printScale)||printScale<0.01||printScale>1)throw Error('print_scale must be 0.01..1');
 const fields={print_scale:printScale};
 for(const key of ['motion_scenario','pivot_spec','stack_spec','joinery_spec','stock_spec','hub_spec'])if(Object.hasOwn(args,key))fields[key]=args[key];
 return revisionJob(store,args.revision_sha256,{id:args.provider_id,version:'unknown',transport:adapter.transport},args.capability_id,fields,signal,async({rev,jobDir,inputs,receipt})=>{
  const isShelf=rev.doc.product_ir.profile_id===shelf.id;
  const environment=await probe(args.provider_id,config,signal,isShelf?shelf.id:undefined);if(!environment.ok)throw Error(environment.error);receipt.provider.version=environment.version;
  const capabilitySnapshot=await refreshConnection(args.provider_id,{online:false,configured:config?.pythonPath,signal,probe:async()=>environment});
  if(isShelf&&!capabilitySnapshot.ok)throw Error('Missing shelf runtime snapshot');
  if(capabilitySnapshot.ok){const file=path.join(inputs,'provider-capability.json');await fs.writeFile(file,bytes(capabilitySnapshot.snapshot),{flag:'wx'});receipt.inputs.push(await artifact(store.root,file,'inputs/provider-capability.json','capability_snapshot','EXTERNAL_REFERENCE'))}
  if(!environment.available)return {blocked:environment.reason||'Provider unavailable'};
  const result=await runConnector('execute',{provider_id:args.provider_id,capability_id:args.capability_id,job_dir:jobDir,revision_sha256:rev.revision,configuration_values:configuration(config),environment},{...options(config,signal),shelfJoinery:Object.hasOwn(fields,'joinery_spec'),shelfHub:Object.hasOwn(fields,'hub_spec')});
  if(signal?.aborted)throw Error('cancelled');
  if(isShelf&&(result.ok!==true||result.version!==environment.version||result.channels?.print?.mesh_check!=='PASS'||
    !result.channels?.engineering?.manufacturing_report||
    (Object.hasOwn(fields,'stock_spec')&&!result.channels?.engineering?.stock_dimensions)||
    (Object.hasOwn(fields,'hub_spec')&&!result.channels?.engineering?.hub_dimensions)||
    (Object.hasOwn(fields,'joinery_spec')&&!result.channels?.engineering?.joinery_report)||
    (Object.hasOwn(fields,'stack_spec')&&!result.channels?.engineering?.stack_report)))throw Error('Invalid rotating shelf execution result');
  await writeCadViewer({jobDir,rev,articulated:isShelf,prototype:result.channels?.print,pivotDimensions:result.channels?.engineering?.pivot_dimensions,
   stackStatus:result.channels?.engineering?.stack_dimensions,joineryStatus:result.channels?.engineering?.joinery_dimensions,
   stockStatus:result.channels?.engineering?.stock_dimensions,hubStatus:result.channels?.engineering?.hub_dimensions});
  result.files.splice(1,0,['web/index.html','web_preview','CONCEPT']);
  if(rev.doc.product_ir.joinery_model){
   const model={schema_version:'i2p-joinery-draft/1.0',revision_sha256:rev.revision,run_id:store.runId,joinery_plan:rev.doc.product_ir.joinery_plan,joinery_model:rev.doc.product_ir.joinery_model,production_release:'NONE'};
   await fs.writeFile(path.join(jobDir,'engineering','joinery-model.json'),bytes(model),{flag:'wx'});
   result.files.push(['engineering/joinery-model.json','nominal_joinery_plan','ENGINEERING_DRAFT']);
   result.warnings.push('Joinery model is a separate nominal engineering draft; STEP, meshes, projections and panel schedule remain unmachined and do not include modeled connector solids or drilling.');
  }
  return result;
 });
}
const intakeDescribe=(store,signal,selector={})=>runApplication('external_intake_describe',selector,{...store.domainOptions,signal});
const reportId='reports/external-validation.json';
const artifactFiles=contract=>[
 {sourceId:contract.source_path??'inputs/external-panel-schedule.csv',outputId:contract.output_path??'engineering/panel-schedule.csv',outputKind:contract.output_kind??'nominal_panel_schedule',outputAuthority:contract.output_authority??'ENGINEERING_DRAFT',maxBytes:contract.max_bytes,filenamePattern:contract.filename_pattern,filenameKey:'filename',shaKey:'source_sha256'},
 ...(contract.companion?[{sourceId:contract.companion.source_path,outputId:contract.companion.output_path,outputKind:contract.companion.output_kind,outputAuthority:'ENGINEERING_DRAFT',maxBytes:contract.companion.max_bytes,filenamePattern:contract.companion.filename_pattern,filenameKey:'drawing_filename',shaKey:'drawing_sha256'}]:[])
];
const same=(a,b)=>bytes(a).equals(bytes(b));
function checkIntakeFiles(fields,contract){
 checkReinspectionBinding(fields,contract.artifact_type);
 for(const spec of artifactFiles(contract)){
  const name=fields[spec.filenameKey];
  if(typeof name!=='string'||!new RegExp(spec.filenamePattern).test(name)||/[\r\n]/.test(name)||/^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])\.(?:csv|step|stp|glb|stl|dxf|json)$/i.test(name))throw Error('invalid staged artifact filename');
  if(!digest(fields[spec.shaKey]))throw Error('explicit artifact SHA256 required');
 }
 if(!contract.companion&&(Object.hasOwn(fields,'drawing_filename')||Object.hasOwn(fields,'drawing_sha256')))throw Error('unexpected companion drawing');
}
async function validateIntake(store,jobDir,revision,fields,contract,data,config,signal){
 if(contract.artifact_type==='nominal_cabinet_assembly_step'){
  const configured={...config,pythonPath:config?.pythonPath||store.domainOptions?.configured};
  return runConnector('validate_external_step',{root:store.root,run_id:store.runId,job_id:path.basename(jobDir),revision_sha256:revision,configuration_values:configuration(configured)},options(configured,signal));
 }
 if(!['nominal_panel_schedule_csv','nominal_cabinet_appearance_glb','nominal_cabinet_prototype_stl','nominal_cabinet_bom_dxf','cabinet_hole_group_inspection_json','cabinet_surface_inspection_json','cabinet_bore_inspection_json','cabinet_bounded_bore_zone_inspection_json','cabinet_functional_size_inspection_json','cabinet_integrated_quality_inspection_json','cabinet_static_assembly_feasibility_json','cabinet_coaxial_translation_search_json','cabinet_assembly_motion_json','cabinet_assembly_sequence_search_json','cabinet_structural_load_json','cabinet_vertical_panel_strength_json','cabinet_structural_stiffness_json','cabinet_manufacturing_process_json','cabinet_cutting_optimization_json'].includes(contract.artifact_type))throw Error('EXTERNAL_ARTIFACT_TYPE_NOT_IMPLEMENTED');
 return runApplication('external_intake_validate',{root:store.root,run_id:store.runId,revision_sha256:revision,artifact_type:fields.artifact_type,source_sha256:fields.source_sha256,provenance:fields.provenance,content_base64:data[0].toString('base64'),...(contract.companion?{drawing_sha256:fields.drawing_sha256,drawing_content_base64:data[1].toString('base64')}:{}),...(Object.hasOwn(fields,'print_scale')?{print_scale:fields.print_scale}:{}),...(Object.hasOwn(fields,'source_units')?{source_units:fields.source_units}:{})},{...store.domainOptions,signal});
}
export async function importExternalArtifact(store,args,signal,config){
 const contract=await intakeDescribe(store,signal,{artifact_type:args.artifact_type});
 if(args.artifact_type!==contract.artifact_type)throw Error('EXTERNAL_ARTIFACT_TYPE_NOT_IMPLEMENTED');
 if(!digest(args.revision_sha256))throw Error('explicit revision SHA256 required');
 checkIntakeFiles(args,contract);
 const specs=artifactFiles(contract);
 const fields={artifact_type:args.artifact_type,source_sha256:args.source_sha256,provenance:args.provenance,filename:args.filename};
 if(Object.hasOwn(args,'quality_reinspection'))fields.quality_reinspection=args.quality_reinspection;
 if(contract.companion){fields.drawing_filename=args.drawing_filename;fields.drawing_sha256=args.drawing_sha256}
 if(contract.print_scale_required){
  if(typeof args.print_scale!=='number'||!Number.isFinite(args.print_scale)||args.print_scale<0.01||args.print_scale>1||args.source_units!=='mm')throw Error('STL requires explicit print_scale 0.01..1 and source_units mm');
  fields.print_scale=args.print_scale;fields.source_units=args.source_units;
 }else if(Object.hasOwn(args,'print_scale')||Object.hasOwn(args,'source_units'))throw Error('units and scale are fixed by the intake contract');
 return revisionJob(store,args.revision_sha256,contract.provider,contract.capability_id,{external_intake:fields},signal,async({rev,jobDir,receipt,save})=>{
  await verifyReinspectionGate(store,fields,rev.revision,signal);
  const inbox=await safeDir(store.root,path.join(store.root,contract.input_directory));
  const data=[];
  for(const spec of specs){
   const raw=await readRegular(store.root,path.join(inbox,fields[spec.filenameKey]),spec.maxBytes);
   if(!raw.length||raw.length>spec.maxBytes||sha(raw)!==fields[spec.shaKey])throw Error('staged artifact size or digest mismatch');
   data.push(raw);
  }
  for(const [i,spec] of specs.entries()){
   const source=path.join(jobDir,spec.sourceId);
   await fs.writeFile(source,data[i],{flag:'wx'});
   const input=await artifact(store.root,source,spec.sourceId,'external_source','EXTERNAL_REFERENCE');
   if(input.sha256!==fields[spec.shaKey])throw Error('archived artifact digest mismatch');
   receipt.inputs.push(input);
  }
  await save();
  const report=await validateIntake(store,jobDir,rev.revision,fields,contract,data,config,signal);
  if(signal?.aborted)throw Error('cancelled');
  if(report.blocked)return {blocked:report.blocked};
  if(report.artifact_type!==contract.artifact_type||report.source_sha256!==args.source_sha256||(contract.companion&&report.drawing_sha256!==fields.drawing_sha256)||report.revision_sha256!==rev.revision||!same(report.validator,contract.provider)||report.authority!=='ENGINEERING_DRAFT'||report.production_release!=='NONE')throw Error('external validation report identity mismatch');
  for(const [i,spec] of specs.entries())if(!(await readRegular(store.root,path.join(jobDir,spec.sourceId),spec.maxBytes)).equals(data[i]))throw Error('archived source changed');
  for(const [i,spec] of specs.entries()){
   await safeDir(store.root,path.dirname(path.join(jobDir,spec.outputId)));
   await fs.writeFile(path.join(jobDir,spec.outputId),data[i],{flag:'wx'});
  }
  await safeDir(store.root,path.join(jobDir,'reports'));
  await fs.writeFile(path.join(jobDir,reportId),bytes(report),{flag:'wx'});
  return {files:[...specs.map(s=>[s.outputId,s.outputKind,s.outputAuthority]),[reportId,'external_validation_report','VERIFIED_DIGITAL_ARTIFACT']],checks:report.checks,warnings:report.warnings};
 });
}
async function verifyExternal(store,jobDir,r,contract,config,signal){
 if(!same(r.provider,contract.provider)||r.capability_id!==contract.capability_id)throw Error('invalid external intake receipt binding');
 if(r.status!=='SUCCEEDED')return;
 const specs=artifactFiles(contract);
 const expectedInputs=['inputs/product-ir.json','inputs/request.json','inputs/design-review.json',...specs.map(s=>s.sourceId)];
 const expectedOutputs=[...specs.map(s=>s.outputId),reportId,'delivery-index.json'];
 const expectedPath=id=>path.relative(store.root,path.join(jobDir,id)).split(path.sep).join('/');
 for(const [items,ids] of [[r.inputs,expectedInputs],[r.outputs,expectedOutputs]]){
  if(items.length!==ids.length||ids.some(id=>items.filter(a=>a.id===id&&a.path===expectedPath(id)).length!==1))throw Error('external intake job artifact set mismatch');
 }
 const read=id=>readRegular(store.root,path.join(jobDir,id));
 const request=JSON.parse(await read('inputs/request.json')),fields=request.external_intake;
 const archived=await read('inputs/product-ir.json'),archivedDoc=JSON.parse(archived);
 const archivedReview=JSON.parse(await read('inputs/design-review.json'));
 if(request.run_id!==store.runId||request.revision_sha256!==r.input_revision_sha256||sha(archived)!==r.input_revision_sha256||!same(request.product_ir,archivedDoc.product_ir)||archivedReview.run_id!==store.runId||archivedReview.revision_sha256!==r.input_revision_sha256||archivedReview.confirmed!==true||archivedReview.scope!=='NOMINAL_DESIGN_ONLY'||!fields||fields.artifact_type!==contract.artifact_type)throw Error('external intake input/output binding mismatch');
 checkIntakeFiles(fields,contract);
 const data=[];
 for(const spec of specs){
  const source=await readRegular(store.root,path.join(jobDir,spec.sourceId),spec.maxBytes),output=await readRegular(store.root,path.join(jobDir,spec.outputId),spec.maxBytes);
  if(!source.equals(output)||sha(source)!==fields[spec.shaKey])throw Error('external intake input/output binding mismatch');
  const inputArtifact=r.inputs.find(a=>a.id===spec.sourceId),outputArtifact=r.outputs.find(a=>a.id===spec.outputId);
  if(inputArtifact.authority!=='EXTERNAL_REFERENCE'||inputArtifact.kind!=='external_source'||outputArtifact.authority!==spec.outputAuthority||outputArtifact.kind!==spec.outputKind)throw Error('external intake artifact kind/authority mismatch');
  data.push(source);
 }
 const report=await validateIntake(store,jobDir,r.input_revision_sha256,fields,contract,data,config,signal);
 if(report.blocked)throw Error(report.blocked);
 if(r.outputs.find(a=>a.id===reportId).authority!=='VERIFIED_DIGITAL_ARTIFACT')throw Error('external validation report authority mismatch');
 if(!bytes(report).equals(await read(reportId))||!same(r.checks,report.checks)||!same(r.warnings,report.warnings)||!bytes(indexFor(r,r.outputs.filter(a=>a.id!=='delivery-index.json'),request.plugin_version)).equals(await read('delivery-index.json')))throw Error('external validation report or delivery index mismatch');
}
async function verifyMachined(store,jobDir,r,request,config,signal){
 if(r.cad_mode!=='machined_joinery'||request.cad_mode!==r.cad_mode||r.provider.id!=='cadquery.assembly'||r.capability_id!=='geometry.assembly'||request.run_id!==store.runId||request.revision_sha256!==r.input_revision_sha256||typeof request.plugin_version!=='string')throw Error('machined STEP receipt binding mismatch');
 const configured={...config,pythonPath:config?.pythonPath||store.domainOptions?.configured};
 const result=await runConnector('verify_machined_step',{root:store.root,run_id:store.runId,job_id:path.basename(jobDir),revision_sha256:r.input_revision_sha256,configuration_values:configuration(configured)},options(configured,signal));
 if(result.blocked)throw Error(result.blocked);
 if(result.ok!==true||result.version!==r.provider.version||!Array.isArray(result.files)||!same(result.checks,r.checks)||!same(result.warnings,r.warnings))throw Error('machined STEP validation mismatch');
 const specs=[['inputs/product-ir.json','product_ir','ENGINEERING_DRAFT'],['inputs/request.json','provider_request','ENGINEERING_DRAFT'],['inputs/design-review.json','nominal_design_review','ENGINEERING_DRAFT']];
 const describeFiles=files=>Promise.all(files.map(([file,kind,authority])=>artifact(store.root,path.join(jobDir,file),file,kind,authority)));
 const inputs=await describeFiles(specs),outputs=await describeFiles(result.files);
 if(!same(inputs,r.inputs)||!same([...outputs,...await describeFiles([['delivery-index.json','delivery_index','ENGINEERING_DRAFT']])],r.outputs))throw Error('machined STEP receipt file inventory mismatch');
 if(!bytes(indexFor(r,outputs,request.plugin_version)).equals(await readRegular(store.root,path.join(jobDir,'delivery-index.json'))))throw Error('machined STEP delivery index mismatch');
}
async function verifyShelf(store,jobDir,r,rev,request,config,signal){
 if(r.cad_mode!==undefined||r.provider.id!=='cadquery.assembly'||r.capability_id!=='geometry.assembly'||
    request.job_id!==r.job_id||request.run_id!==store.runId||request.revision_sha256!==rev.revision||
    !same(request.product_ir,rev.doc.product_ir)||typeof request.plugin_version!=='string')
  throw Error('Shelf request or receipt binding mismatch');
 const read=id=>readRegular(store.root,path.join(jobDir,id));
 const review=JSON.parse(await read('inputs/design-review.json'));
 const snapshot=JSON.parse(await read('inputs/provider-capability.json'));
 if(snapshot.provider_id!==r.provider.id||snapshot.installed?.version!==r.provider.version||
    snapshot.installed.status!=='AVAILABLE'||snapshot.installed.mesh_validator!=='builtin-glb/1.0'||
    snapshot.production_release!=='NONE')throw Error('Shelf capability record mismatch');
 const configured={...config,pythonPath:config?.pythonPath||store.domainOptions?.configured};
 const result=await runConnector('verify_rotating_shelf',{root:store.root,run_id:store.runId,job_id:r.job_id,
  revision_sha256:rev.revision,configuration_values:configuration(configured)},{...options(configured,signal),shelfJoinery:Object.hasOwn(request,'joinery_spec'),shelfHub:Object.hasOwn(request,'hub_spec')});
 if(result.blocked)throw Error(result.blocked);
 if(result.ok!==true||result.version!==r.provider.version||!same(result.checks,r.checks)||!same(result.warnings,r.warnings))
  throw Error('Shelf check or runtime mismatch');
 const html=await cadViewerHtml({jobDir,rev:{...rev,review},articulated:Object.hasOwn(request,'motion_scenario'),
  prototype:result.channels?.print,pivotDimensions:result.channels?.engineering?.pivot_dimensions,
   stackStatus:result.channels?.engineering?.stack_dimensions,joineryStatus:result.channels?.engineering?.joinery_dimensions,
   stockStatus:result.channels?.engineering?.stock_dimensions,hubStatus:result.channels?.engineering?.hub_dimensions});
 if(!Buffer.from(html).equals(await read('web/index.html')))throw Error('Shelf preview changed');
 const specs=[['inputs/product-ir.json','product_ir','ENGINEERING_DRAFT'],['inputs/request.json','provider_request','ENGINEERING_DRAFT'],
  ['inputs/design-review.json','nominal_design_review','ENGINEERING_DRAFT'],['inputs/provider-capability.json','capability_snapshot','EXTERNAL_REFERENCE']];
 result.files.splice(1,0,['web/index.html','web_preview','CONCEPT']);
 const describeFiles=files=>Promise.all(files.map(([file,kind,authority])=>artifact(store.root,path.join(jobDir,file),file,kind,authority)));
 const inputs=await describeFiles(specs),outputs=await describeFiles(result.files);
 const index=await artifact(store.root,path.join(jobDir,'delivery-index.json'),'delivery-index.json','delivery_index','ENGINEERING_DRAFT');
 if(!same(inputs,r.inputs)||!same([...outputs,index],r.outputs)||
    !bytes(indexFor(r,outputs,request.plugin_version,result.channels)).equals(await read('delivery-index.json')))
  throw Error('Shelf file inventory or delivery index mismatch');
}
export async function providerResult(store,jobId,config,signal){
 if(typeof jobId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(jobId))throw Error('invalid job_id');
 const jobDir=path.join(store.dir,'jobs',jobId),payload=await readRegular(store.root,path.join(jobDir,'receipt.json')),saved=(await readRegular(store.root,path.join(jobDir,'receipt.sha256'))).toString().trim();
 if(sha(payload)!==saved)throw Error('receipt digest mismatch');
 const r=JSON.parse(payload);
 if(r.run_id!==store.runId||r.job_id!==jobId||r.schema_version!=='i2p-provider-result/1.0'||!digest(r.input_revision_sha256)||!Array.isArray(r.inputs)||!Array.isArray(r.outputs)||!r.provider?.id)throw Error('invalid receipt');
 let external=null;
 if(r.provider.transport==='file_exchange'){
  external=await intakeDescribe(store,signal,{provider_id:r.provider.id});
  if(!same(r.provider,external.provider)||r.capability_id!==external.capability_id)throw Error('invalid external intake receipt binding');
 }else{
  const declaration=await describe(r.provider.id,config,signal);
  if(!declaration.ok||declaration.provider.capability_id!==r.capability_id||declaration.provider.transport!==r.provider.transport)throw Error('invalid receipt provider binding');
 }
 let current=true,reason=null,rev;
 try{rev=await store.current(r.input_revision_sha256)}catch(e){current=false;reason=e.message}
 const mismatch=[];
 for(const a of [...r.inputs,...r.outputs]){
  try{if(typeof a.path!=='string'||path.isAbsolute(a.path)||!digest(a.sha256)||sha(await readRegular(store.root,path.resolve(store.root,a.path)))!==a.sha256)throw Error('artifact changed')}
  catch{mismatch.push(a.id)}
 }
 if(r.status==='SUCCEEDED'&&!rev&&mismatch.length===0){
  try{rev=await store.load(r.input_revision_sha256)}catch(e){mismatch.push('revision: '+e.message)}
 }
 // Dispatch by the rebuilt archived revision, never by a mutable request
 // or the presence of a check in the receipt.
 if(rev?.doc.product_ir.profile_id===shelf.id&&r.status==='SUCCEEDED'&&mismatch.length===0){
  try{
   const request=JSON.parse(await readRegular(store.root,path.join(jobDir,'inputs/request.json')));
   await verifyShelf(store,jobDir,r,rev,request,config,signal);
   try{
    const latest=await store.current(r.input_revision_sha256);
    if(latest.transition_sha256!==request.transition_sha256)throw Error('Shelf review is no longer current');
   }catch(e){current=false;reason=e.message}
  }catch(e){mismatch.push('shelf_validation: '+String(e.message||e).slice(0,500))}
 }else if(external&&mismatch.length===0){
  try{if(r.cad_mode!==undefined)throw Error('unexpected CAD mode on external receipt');await verifyExternal(store,jobDir,r,external,config,signal);try{await store.current(r.input_revision_sha256)}catch(e){current=false;reason=e.message}}catch(e){mismatch.push('external_validation: '+String(e.message||e).slice(0,500))}
 }else if(!external&&r.status==='SUCCEEDED'&&mismatch.length===0){
  try{
   const request=JSON.parse(await readRegular(store.root,path.join(jobDir,'inputs/request.json')));
   const machined=r.cad_mode!==undefined||request.cad_mode!==undefined||r.outputs.some(a=>a.id.startsWith('engineering/machined/')||a.id==='reports/machined-step-validation.json')||r.checks?.some(c=>c.id==='machined_step_roundtrip');
   if(machined){await verifyMachined(store,jobDir,r,request,config,signal);try{await store.current(r.input_revision_sha256)}catch(e){current=false;reason=e.message}}
  }catch(e){mismatch.push('cad_validation: '+String(e.message||e).slice(0,500))}
 }
 return {ok:true,run_dir:store.root,receipt:r,current_revision:current,current_error:reason,integrity_ok:mismatch.length===0,mismatches:mismatch,usable_as_draft:current&&mismatch.length===0&&r.status==='SUCCEEDED'&&r.outputs.length>0,production_release:'NONE'};
}
