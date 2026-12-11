// Thin transport for the fixed Python domain operations.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {pythonCandidates} from '../engine.js';

const exec=promisify(execFile);
const script=fileURLToPath(new URL('../../engine/domain/core.py',import.meta.url));
export const domainContracts=JSON.parse(readFileSync(new URL('../../engine/domain/src/i2p_domain/contracts.json',import.meta.url),'utf8'));
const protocol='i2p-python-domain/1.0';
const operations=new Set(['probe','normalize_proposals','complete_design','design_record','normalize_sources','fill_sources','source_record','normalize_annotations','plan_iteration','build_cabinet_ir']);

function checkSourceUrls(operation,result){
 const records=operation==='normalize_sources'?result:
   ['fill_sources','source_record'].includes(operation)?result?.sources:
   operation==='build_cabinet_ir'?result?.parameter_research?.sources:null;
 for(const entry of Object.values(records??{})){
  const url=new URL(entry.url);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname||url.hostname==='localhost')throw Error('public HTTP(S) source URL required');
 }
}
export async function runDomain(operation,args={},options={}){
 if(!operations.has(operation))throw Error('unknown Python domain operation');
 if(options.signal?.aborted)throw Error('domain call cancelled');
 const payload=JSON.stringify({protocol,operation,arguments:args},(_key,value)=>{
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('nonfinite domain input');
  return value;
 });
 if(Buffer.byteLength(payload,'utf8')>2*1024*1024)throw Error('domain request exceeds size limit');
 const explicit=options.configured||process.env.I2P_PYTHON;
 for(const python of explicit?[explicit]:pythonCandidates()){
  if(options.signal?.aborted)throw Error('domain call cancelled');
  let output;
  try{
   const running=exec(python,['-I','-B',script],{signal:options.signal,timeout:15000,maxBuffer:4*1024*1024+4096,windowsHide:true,encoding:'utf8'});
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
  if(!reply||reply.protocol!==protocol||typeof reply.ok!=='boolean')throw Error('invalid Python domain protocol response');
  if(!reply.ok)throw Error(typeof reply.error==='string'?reply.error:'Python domain validation failed');
  if(!Object.hasOwn(reply,'result'))throw Error('missing Python domain result');
  checkSourceUrls(operation,reply.result);
  return reply.result;
 }
 throw Error('Python domain unavailable; install Python 3.8+ or configure I2P_PYTHON or pythonPath');
}
