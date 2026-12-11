// Explicit adapter registry. No forwarding of arbitrary MCP tools or shell commands.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PLUGIN_VERSION} from '../../manifest.js';
import {refreshConnection} from '../connections/refresh.js';
import {sha,bytes,digest,safeDir,readRegular,atomic} from '../product/store.js';
import {runConnector} from '../python-domain.js';
import {writeCadViewer} from '../connections/software/cadquery.js';
const options=(config,signal)=>({configured:config?.pythonPath,signal});
const configuration=config=>({pythonPath:config?.pythonPath??'',cadPythonPath:config?.cadPythonPath??'',blenderPath:config?.blenderPath??''});
export const providers=(config,signal)=>runConnector('providers',{},options(config,signal));
const describe=(id,config,signal)=>runConnector('describe',{provider_id:id},options(config,signal));
const probe=(id,config,signal)=>runConnector('probe',{provider_id:id,configuration_values:configuration(config)},options(config,signal));
export async function probeProvider(id,config,signal){
 const p=await probe(id,config,signal);if(!p.ok)return p;
 return {ok:true,provider_id:id,available:p.available,version:p.version,mesh_validator:p.mesh_validator??null,reason:p.reason??null,...(p.scope?{scope:p.scope}:{})};
}
async function artifact(root,file,id,kind,authority){
 const data=await readRegular(root,file);
 return {id,path:path.relative(root,file).split(path.sep).join('/'),sha256:sha(data),kind,authority};
}
export async function executeProvider(store,args,config,signal){
 const declaration=await describe(args.provider_id,config,signal);
 if(!declaration.ok)return declaration;
 const adapter=declaration.provider;
 if(adapter.capability_id!==args.capability_id)throw Error('provider/capability mismatch');
 const printScale=args.print_scale??0.1;
 if(typeof printScale!=='number'||!Number.isFinite(printScale)||printScale<0.01||printScale>1)throw Error('print_scale must be 0.01..1');
 return store.locked(async()=>{
  const rev=await store.current(args.revision_sha256),jobId=randomUUID(),jobs=await safeDir(store.root,path.join(store.dir,'jobs')),jobDir=path.join(jobs,jobId);
  await fs.mkdir(jobDir);
  const inputs=await safeDir(store.root,path.join(jobDir,'inputs'));
  const request=path.join(inputs,'request.json'),receiptFile=path.join(jobDir,'receipt.json');
  await fs.writeFile(request,bytes({run_id:store.runId,revision_sha256:rev.revision,product_ir:rev.doc.product_ir,print_scale:printScale,plugin_version:PLUGIN_VERSION}),{flag:'wx'});
  const reviewFile=path.join(inputs,'design-review.json');
  await fs.writeFile(reviewFile,bytes(rev.review),{flag:'wx'});
  const irFile=path.join(inputs,'product-ir.json');
  await fs.copyFile(rev.file,irFile,fs.constants.COPYFILE_EXCL);
  if(sha(await readRegular(store.root,irFile))!==rev.revision)throw Error('copied Product IR mismatch');
  const receipt={schema_version:'i2p-provider-result/1.0',run_id:store.runId,job_id:jobId,capability_id:args.capability_id,provider:{id:args.provider_id,version:'unknown',transport:adapter.transport},status:'UNKNOWN',input_revision_sha256:rev.revision,inputs:[await artifact(store.root,irFile,'inputs/product-ir.json','product_ir','ENGINEERING_DRAFT'),await artifact(store.root,request,'inputs/request.json','provider_request','ENGINEERING_DRAFT'),await artifact(store.root,reviewFile,'inputs/design-review.json','nominal_design_review','ENGINEERING_DRAFT')],outputs:[],checks:[],warnings:['Execution not confirmed; do not use partial outputs.']};
  async function save(){const data=bytes(receipt);await atomic(receiptFile,data);await atomic(path.join(jobDir,'receipt.sha256'),Buffer.from(sha(data)+'\n'))}
  await save();
  try{
   const environment=await probe(args.provider_id,config,signal);if(!environment.ok)throw Error(environment.error);receipt.provider.version=environment.version;
   const capabilitySnapshot=await refreshConnection(args.provider_id,{online:false,configured:config?.pythonPath,signal,probe:async()=>environment});
   if(capabilitySnapshot.ok){const file=path.join(inputs,'provider-capability.json');await fs.writeFile(file,bytes(capabilitySnapshot.snapshot),{flag:'wx'});receipt.inputs.push(await artifact(store.root,file,'inputs/provider-capability.json','capability_snapshot','EXTERNAL_REFERENCE'));}
   if(!environment.available){receipt.status='BLOCKED';receipt.warnings=[environment.reason]}
   else {
    const result=await runConnector('execute',{provider_id:args.provider_id,capability_id:args.capability_id,job_dir:jobDir,revision_sha256:rev.revision,configuration_values:configuration(config),environment},options(config,signal));
    if(signal?.aborted)throw Error('cancelled');
    await writeCadViewer({jobDir,rev});
    result.files.splice(1,0,['web/index.html','web_preview','CONCEPT']);
    if(signal?.aborted)throw Error('cancelled');
    await store.current(rev.revision);
    receipt.outputs=await Promise.all(result.files.map(([file,kind,authority])=>artifact(store.root,path.join(jobDir,file),file,kind,authority)));
    receipt.checks=result.checks;receipt.warnings=result.warnings;
    const categories=Object.fromEntries(['web','print','engineering','scripts','reports','logs','inputs'].map(k=>[k,[...receipt.inputs,...receipt.outputs].filter(a=>a.id.startsWith(k+'/'))]));
    const index=path.join(jobDir,'delivery-index.json');
    await fs.writeFile(index,bytes({schema_version:'i2p-delivery-index/1.0',run_id:store.runId,job_id:jobId,revision_sha256:rev.revision,plugin_version:PLUGIN_VERSION,provider:receipt.provider,categories,checks:receipt.checks,warnings:receipt.warnings,production_release:'NONE'}),{flag:'wx'});
    receipt.outputs.push(await artifact(store.root,index,'delivery-index.json','delivery_index','ENGINEERING_DRAFT'));
    receipt.status='SUCCEEDED';
   }
  }catch(e){receipt.status=signal?.aborted?'CANCELLED':'FAILED';receipt.outputs=[];receipt.checks=[];receipt.warnings=[String(e.message||e).slice(0,2000),'Partial output is not a validated delivery.']}
  await save();
  return {ok:receipt.status==='SUCCEEDED',job_dir:jobDir,delivery_index:receipt.status==='SUCCEEDED'?path.join(jobDir,'delivery-index.json'):null,...(receipt.status==='SUCCEEDED'?{}:{error:receipt.warnings[0]}),run_dir:store.root,receipt_file:receiptFile,receipt,production_release:'NONE'};
 });
}
export async function providerResult(store,jobId,config,signal){
 if(typeof jobId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(jobId))throw Error('invalid job_id');
 const jobDir=path.join(store.dir,'jobs',jobId),payload=await readRegular(store.root,path.join(jobDir,'receipt.json')),saved=(await readRegular(store.root,path.join(jobDir,'receipt.sha256'))).toString().trim();
 if(sha(payload)!==saved)throw Error('receipt digest mismatch');
 const r=JSON.parse(payload);
 if(r.run_id!==store.runId||r.job_id!==jobId||r.schema_version!=='i2p-provider-result/1.0'||!digest(r.input_revision_sha256)||!Array.isArray(r.inputs)||!Array.isArray(r.outputs)||!r.provider?.id)throw Error('invalid receipt');
 const declaration=await describe(r.provider.id,config,signal);
 if(!declaration.ok||declaration.provider.capability_id!==r.capability_id||declaration.provider.transport!==r.provider.transport)throw Error('invalid receipt provider binding');
 let current=true,reason=null;
 try{await store.current(r.input_revision_sha256)}catch(e){current=false;reason=e.message}
 const mismatch=[];
 for(const a of [...r.inputs,...r.outputs]){
  try{if(typeof a.path!=='string'||path.isAbsolute(a.path)||!digest(a.sha256)||sha(await readRegular(store.root,path.resolve(store.root,a.path)))!==a.sha256)throw Error('artifact changed')}
  catch{mismatch.push(a.id)}
 }
 return {ok:true,run_dir:store.root,receipt:r,current_revision:current,current_error:reason,integrity_ok:mismatch.length===0,mismatches:mismatch,usable_as_draft:current&&mismatch.length===0&&r.status==='SUCCEEDED'&&r.outputs.length>0,production_release:'NONE'};
}
