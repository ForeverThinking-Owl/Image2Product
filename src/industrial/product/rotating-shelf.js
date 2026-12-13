// Host boundary for archived media, run state and the offline review form.
import fs from 'node:fs/promises';
import path from 'node:path';
import {digest,sha,safeDir,readRegular,intents} from './store.js';
import {sniffImage,MAX_IMAGE_BYTES} from '../../image.js';
import {runDomain} from '../python-domain.js';
import {shelf,requireSameProfile} from './profiles.js';
import {writeShelfForm} from './rotating-shelf-form.js';

const maxBytes=64*1024*1024;

// A digest attests to bytes only. The host/user reports what happens at each
// timestamp. Never synthesize a video hash or treat timestamps as measured angles.
export async function shelfMedia(root,references,items,poses,archive) {
  if(!Array.isArray(items)||items.length>32)throw Error('Invalid motion media list');
  if(!items.length)return [];
  const dir=await safeDir(root,path.join(references,'media'));
  const staging=archive?await safeDir(root,path.join(root,'work','external')):null;
  const result=[],seen=new Set();
  let remaining=maxBytes;
  for(const item of items){
    const {kind,filename,sha256,time_s}=item;
    const keys=['kind','sha256',archive?'filename':'bytes',...(kind==='FRAME'?['time_s']:[])];
    if(!digest(sha256)||!Object.keys(item).every(k=>keys.includes(k))||
       (archive&&(typeof filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(filename))))
      throw Error('Invalid motion media binding');
    const file=path.join(dir,sha256);
    const data=await readRegular(root,archive?path.join(staging,filename):file,remaining);
    if(sha(data)!==sha256||(!archive&&data.length!==item.bytes))throw Error('Motion media hash or length mismatch');
    remaining-=data.length;
    if(kind==='FRAME'){
      const info=data.length<=MAX_IMAGE_BYTES?sniffImage(data):null;
      if(!info||!info.width||!info.height||seen.has(time_s)||!poses.some(p=>p.time_s===time_s))
        throw Error('Each frame needs a unique reported pose timestamp and supported raster');
      seen.add(time_s);
    }else if(kind!=='VIDEO'||items.length!==1||!poses.length||data.length<16||
             data.toString('ascii',4,8)!=='ftyp'||data.readUInt32BE(0)<16||data.readUInt32BE(0)>data.length){
      throw Error('Expected one MP4 with reported pose timestamps or timestamped frames');
    }
    if(archive){
      try{await fs.writeFile(file,data,{flag:'wx'})}
      catch(e){if(e.code!=='EEXIST'||sha(await readRegular(root,file,maxBytes))!==sha256)throw e}
    }
    result.push({kind,sha256,bytes:data.length,...(kind==='FRAME'?{time_s}:{})});
  }
  return result;
}

export function needsStructure(ref) {
  return ref.analysis.blockers.length>0||ref.analysis.missing_evidence.some(k=>k!=='motion');
}

export async function shelfParameterForm(store,args,{signal}={}) {
  const options={...store.domainOptions,signal:signal??store.domainOptions.signal};
  return store.locked(async()=>{
    const state=await store.get();
    if(state.product_ir)requireSameProfile(shelf,state.product_ir);
    const current=state.status==='CURRENT'?state.product_ir:null;
    const intent=args.intent??current?.product.intent??'replicate';
    if(!intents.includes(intent))throw Error('Invalid furniture intent');
    const priorId=current?state.reference_binding?.reference_sha256:null;
    const referenceId=args.reference_sha256??priorId;
    if(!referenceId&&['replicate','redesign'].includes(intent))throw Error('Shelf reference_sha256 required');
    const ref=referenceId?await store.loadReference(referenceId,state.source_binding,shelf):null;
    if(ref&&needsStructure(ref))return {ok:false,error:'ROTATING_SHELF_REFERENCE_NOT_MATCHED',analysis:ref.analysis,production_release:'NONE'};
    const previous=priorId===referenceId?current:null;
    const known=previous?.nominal_geometry.nominal_inputs??{};
    const parameters={...ref?.analysis.candidate_parameters,...known,...args.suggestions};
    const filled=await runDomain('rotating_shelf_inputs',{parameters,
      proposals:args.design_proposals??previous?.design_completion?.proposals??{},
      sources:args.parameter_sources??previous?.parameter_research?.sources??{}},options);
    const {candidate_parameters:candidate,proposals,sources,source_conflicts}=filled;
    const check=await shelf.preflight(candidate,options);
    if(!check.ok)return {ok:false,error:'ROTATING_SHELF_PREFLIGHT_BLOCKED',detail:check.error,production_release:'NONE'};
    const preflight=check.result;
    const solved=preflight.state==='MATH_SOLVED'?await shelf.geometry(candidate,options):null;
    if(solved&&!solved.ok)return {ok:false,error:'ROTATING_SHELF_COMPUTE_BLOCKED',detail:solved.error,production_release:'NONE'};
    const origins={};
    for(const [id,value] of Object.entries(candidate)){
      if(value==null)continue;
      origins[id]=filled.design_filled_fields.includes(id)?'Design proposal':
        filled.source_filled_fields.includes(id)?'Specification reference':
        args.suggestions?.[id]!=null?'Supplied target':known[id]!=null?'Previous revision':
        ref?.input.known_parameters[id]!=null?'Supplied with reference':'Reported observation';
    }
    return writeShelfForm({store,state,intent,profile:shelf,referenceId,ref,proposals,sources,preflight,
      geometry:solved?.result,candidate,origins,motionConfirmed:args.motion_intent??previous?.motion_intent??ref?.analysis.observation.motion_intent,source_conflicts});
  });
}
