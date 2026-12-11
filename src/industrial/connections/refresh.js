// Fixed public metadata sources; no keys, project uploads, costs or auto-upgrades.
import fs from 'node:fs/promises';
import path from 'node:path';
import {bytes,sha,safeDir,readRegular} from '../product/store.js';
import {runConnector} from '../python-domain.js';
export const connectionLock=(options={})=>runConnector('connection_lock',{},options);
async function readPublic(url,signal){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000),abort=()=>controller.abort();
 if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',abort,{once:true});
 try{
  const r=await fetch(url,{method:'GET',redirect:'error',headers:{'User-Agent':'Image2Project-capability-discovery'},signal:controller.signal});
  if(!r.ok)throw Error('HTTP '+r.status);
  let size=0;const chunks=[];
  for await(const c of r.body){size+=c.length;if(size>2097152)throw Error('public document too large');chunks.push(Buffer.from(c))}
  return {data:Buffer.concat(chunks),etag:r.headers.get('etag')};
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
}
export async function refreshConnection(providerId,{online=true,signal,probe=null,configured}={}){
 const lock=await connectionLock({configured,signal}),p=lock.providers.find(x=>x.id===providerId);
 if(!p)return {ok:false,error:'NO_REGISTERED_REFRESH_SOURCE',provider_id:providerId,known_providers:lock.providers.map(x=>x.id)};
 let upstream={status:'OFFLINE_NOT_CHECKED'};
 if(online&&process.env.I2P_OFFLINE!=='1'){
  try{
   const s=p.source;
   if(s.type==='github'){
    const r=await readPublic('https://api.github.com/repos/'+s.repo+'/commits/'+encodeURIComponent(s.branch),signal),v=JSON.parse(r.data.toString('utf8'));
    if(!/^[a-f0-9]{40}$/.test(v.sha))throw Error('invalid upstream revision');
    upstream={status:v.sha===s.reviewed_head?'MATCHES_REVIEWED_HEAD':'UPSTREAM_CHANGED_REVIEW_REQUIRED',observed_head:v.sha,reviewed_head:s.reviewed_head,document_sha256:sha(r.data)};
   }else{
    const r=await readPublic(s.url,signal),ids=p.model_id_pattern?[...new Set(r.data.toString('utf8').match(new RegExp(p.model_id_pattern,'g'))??[])].sort().slice(0,100):[];
    upstream={status:'PUBLIC_DOCUMENT_OBSERVED',document_sha256:sha(r.data),etag:r.etag,observed_model_id_hints:ids,new_id_hints:ids.filter(id=>!(p.reviewed_model_ids??[]).includes(id)),note:'Text hints only; not a live supported-model endpoint.'};
   }
  }catch(e){if(signal?.aborted)throw e;upstream={status:'SOURCE_UNAVAILABLE',reason:String(e.message||e).slice(0,300)}}
 }
 let installed={status:'NOT_PROBED'};
 if(probe){const a=await probe();installed={status:a.available?'AVAILABLE':'UNAVAILABLE',version:a.version??null,mesh_validator:a.mesh_validator??null,reason:a.reason??null}}
 const snapshot={schema_version:'i2p-capability-snapshot/1.0',provider_id:p.id,kind:p.kind,checked_at:new Date().toISOString(),lock_sha256:sha(bytes(lock)),reviewed_at:lock.reviewed_at,preferred_protocol:p.preferred,actual_protocol:p.actual,binding:p.binding,source:p.source,pinned_model:p.pinned_model??null,upstream,installed,policy:'Review changes before updating pins, code or tool mappings.',production_release:'NONE'};
 return {ok:true,snapshot_sha256:sha(bytes(snapshot)),snapshot};
}
export async function saveConnectionSnapshot(store,result){
 if(!result.ok)return result;
 const dir=await safeDir(store.root,path.join(store.dir,'connections','snapshots')),file=path.join(dir,result.snapshot_sha256+'.json'),data=bytes(result.snapshot);
 try{await fs.writeFile(file,data,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;if(sha(await readRegular(store.root,file))!==result.snapshot_sha256)throw Error('capability snapshot integrity mismatch')}
 return {...result,file};
}
