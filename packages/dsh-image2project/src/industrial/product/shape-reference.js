// Bind a generated-shape proposal to actual archived candidate evidence.
import path from 'node:path';
import {currentContext} from '../../guard.js';
import {bytes,sha,digest,canonical,readRegular} from './store.js';
import {exact} from '../math/contracts.js';
import {executeAlgorithm} from '../math/registry.js';
import {executePreferredAlgorithm} from '../math/native-execution.js';
export const shapeDimensions=['width_mm','height_mm','depth_mm'];
const axisIndex={x:0,y:1,z:2};
const algorithm='geometry.shape_ratio_scale';
const inRange=v=>typeof v==='number'&&Number.isFinite(v)&&v>=1e-6&&v<=100000;
const close=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b));

export function normalizeShapeReference(request){
 exact(request,['preview_id','receipt_sha256','axis_map','axis_review','anchor_field'],'shape reference');
 if(typeof request.preview_id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(request.preview_id)||!digest(request.receipt_sha256))throw Error('invalid shape preview identity');
 exact(request.axis_map,shapeDimensions,'shape semantic axes');
 const axes=shapeDimensions.map(id=>request.axis_map[id]);
 if(!axes.every(axis=>Object.hasOwn(axisIndex,axis))||new Set(axes).size!==3)throw Error('shape axes must be a permutation of x/y/z');
 exact(request.axis_review,['confirmed','user_answer'],'shape axis review');
 if(request.axis_review.confirmed!==true||typeof request.axis_review.user_answer!=='string'||!request.axis_review.user_answer.trim()||request.axis_review.user_answer.length>4000)throw Error('explicit orientation review required');
 if(!shapeDimensions.includes(request.anchor_field))throw Error('shape anchor must be width, height or depth');
 return {preview_id:request.preview_id,receipt_sha256:request.receipt_sha256,axis_map:Object.fromEntries(shapeDimensions.map(id=>[id,request.axis_map[id]])),axis_review:{confirmed:true,user_answer:request.axis_review.user_answer},anchor_field:request.anchor_field};
}

export async function readShapeEvidence({root,runsRoot,repoRoot,runId},request,sourceBinding,{current=true}={}){
 const ref=normalizeShapeReference(request);
 const dir=path.join(root,'industrial','shape-candidates',ref.preview_id);
 const raw=await readRegular(root,path.join(dir,'receipt.json'),2*1024*1024);
 if(sha(raw)!==ref.receipt_sha256)throw Error('shape preview receipt digest mismatch');
 const receipt=JSON.parse(raw),source=receipt.source_binding,p=receipt.proportions;
 if(receipt.schema_version!=='i2p-shape-preview/1.0'||receipt.run_id!==runId||receipt.preview_id!==ref.preview_id||receipt.authority!=='UNAPPROVED_SHAPE_CANDIDATE'||receipt.production_release!=='NONE'||!source||!digest(receipt.model_sha256)||!digest(receipt.html_sha256)||!digest(source.prompt_sha256))throw Error('invalid shape preview receipt');
 if(source.image_sha256!==sourceBinding.image_sha256||!sourceBinding.recognition_sha256||source.recognition_sha256!==sourceBinding.recognition_sha256)throw Error('shape candidate belongs to another source revision');
 if(current){
  const context=await currentContext(runsRoot,repoRoot,runId);
  const expected={image_sha256:context.inputSha,recognition_sha256:context.recognitionSha,prompt_sha256:context.manifest.prompt.text_sha256,selected_subject_ids:context.selection,mode:context.mode};
  if(canonical(source)!==canonical(expected))throw Error('shape candidate recognition, prompt or selection is stale');
 }
 const model=path.join(dir,'web','model.glb'),html=path.join(dir,'web','index.html');
 const mesh=await readRegular(root,model,256*1024*1024);
 if(mesh.length!==receipt.model_bytes||sha(mesh)!==receipt.model_sha256||sha(await readRegular(root,html))!==receipt.html_sha256)throw Error('shape preview artifact digest mismatch');
 const valid=a=>Array.isArray(a)&&a.length===3&&a.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0);
 if(p?.status!=='AVAILABLE'||p.authority!=='GENERATED_SHAPE_PROPORTIONS_ONLY'||p.absolute_scale!=='UNCONFIRMED'||p.method!=='STATIC_REFERENCED_VERTEX_SCENE_AABB'||!valid(p.extent_model_units)||!valid(p.normalized_to_largest))throw Error('verified static shape proportions are unavailable');
 const largest=Math.max(...p.extent_model_units);
 if(!p.normalized_to_largest.every((v,i)=>v>=1e-6&&v<=1&&close(v,p.extent_model_units[i]/largest)))throw Error('invalid or unsupported shape ratios');
 return {request:ref,model_sha256:receipt.model_sha256,provider_id:receipt.provider_id,source_binding:source,proportions:p,ratios:Object.fromEntries(shapeDimensions.map(id=>[id,p.normalized_to_largest[axisIndex[ref.axis_map[id]]]])),web_file:html};
}

// Pure browser helper; it fills only empty fields from the chosen independent anchor.
// The actual import/save recalculates using the registered native-preferred algorithm.
export function browserShapeSuggestions(ratios,anchorField,known){
 const a=known[anchorField],r=ratios[anchorField],suggestions={};
 if(typeof a!=='number'||!Number.isFinite(a)||a<1e-6||a>100000||!(r>=1e-6&&r<=1))return suggestions;
 for(const id of ['width_mm','height_mm','depth_mm']){
  if(id===anchorField||known[id]!==undefined&&known[id]!==null)continue;
  const v=a*ratios[id]/r;
  if(Number.isFinite(v)&&v>=1e-6&&v<=100000)suggestions[id]=v;
 }
 return suggestions;
}

// Recompute only untouched shape-generated fields and blanks; preserve user edits,
// sourced values and previous reviewed revisions. Self-contained for offline HTML.
export function browserShapeRefresh(ratios,anchorField,known,tracked={}){
 const updates={},nextTracked={},stale=[];
 const a=known[anchorField],r=ratios[anchorField];
 const anchorValid=typeof a==='number'&&Number.isFinite(a)&&a>=1e-6&&a<=100000&&r>=1e-6&&r<=1;
 for(const id of ['width_mm','height_mm','depth_mm']){
  if(id===anchorField)continue;
  const old=known[id],owned=Object.hasOwn(tracked,id)&&old===tracked[id];
  if(!owned&&old!==null&&old!==undefined)continue;
  const v=anchorValid?a*ratios[id]/r:null;
  const valid=typeof v==='number'&&Number.isFinite(v)&&v>=1e-6&&v<=100000;
  if(valid){updates[id]=v;nextTracked[id]=v;if(owned&&Math.abs(v-old)>1e-12*Math.max(1,Math.abs(old)))stale.push(id);}
  else if(owned){updates[id]=null;stale.push(id);}
 }
 return {updates,tracked:nextTracked,stale};
}

export async function evaluateShape(evidence,known,{signal,configured,execute=executePreferredAlgorithm}={}){
 const anchor_field=evidence.request.anchor_field,anchor_mm=known[anchor_field];
 const result={state:'NEED_ANCHOR',anchor_field,anchor_mm:inRange(anchor_mm)?anchor_mm:null,nominal_predictions:{},suggestions:{},filled_fields:[],conflicts:[],warnings:[],calculations:[],candidate_parameters:{...known}};
 if(!inRange(anchor_mm))return result;
 result.state='SCALED_NOMINAL_CANDIDATE';
 for(const id of shapeDimensions.filter(id=>id!==anchor_field)){
  const input={anchor_mm,target_ratio:evidence.ratios[id],anchor_ratio:evidence.ratios[anchor_field]};
  const c=await execute(algorithm,input,{signal,configured});
  if(!c.ok||c.result?.authority!=='GENERATED_SHAPE_NOMINAL_SUGGESTION')throw Error('shape ratio calculation blocked: '+(c.error??'invalid result'));
  const v=c.result.value_mm;
  result.nominal_predictions[id]=v;
  result.calculations.push({parameter_id:id,algorithm_id:c.algorithm_id,algorithm_version:c.algorithm_version,inputs:input,result_mm:v,execution_backend:c.execution_backend??{kind:'js_historical_verification'}});
  if(!inRange(v)){result.warnings.push({field:id,reason:'Scaled candidate exceeds the cabinet parameter domain; review design without adopting it.'});continue}
  if(known[id]===undefined||known[id]===null){result.suggestions[id]=v;result.filled_fields.push(id);result.candidate_parameters[id]=v}
  else if(!close(known[id],v))result.conflicts.push({field:id,retained_value:known[id],shape_value:v,reason:'Existing target differs from generated-shape proportion; preserve it and review intent.'});
 }
 return result;
}

export async function buildShapeBinding(evidence,parameters,options={}){
 const result=await evaluateShape(evidence,parameters,options);
 if(result.state!=='SCALED_NOMINAL_CANDIDATE')throw Error('confirmed independent shape anchor required');
 return {schema_version:'i2p-shape-parameter-binding/1.0',request:evidence.request,model_sha256:evidence.model_sha256,provider_id:evidence.provider_id,source_binding:evidence.source_binding,ratios:evidence.ratios,
  authority:'USER_REVIEWED_GENERATED_SHAPE_REFERENCE',scope:'NOMINAL_DESIGN_ONLY_NOT_ORIGINAL_MEASUREMENT',anchor:{field:result.anchor_field,value_mm:result.anchor_mm,authority:'CONFIRMED_NOMINAL_TARGET'},
  nominal_predictions:result.nominal_predictions,calculations:result.calculations,
  decisions:shapeDimensions.filter(id=>id!==result.anchor_field).map(id=>({id,shape_nominal_mm:result.nominal_predictions[id],confirmed_nominal_mm:parameters[id],matches_shape_proportion:close(parameters[id],result.nominal_predictions[id])})),
  production_release:'NONE'};
}

export async function verifyHistoricalShapeBinding(evidence,parameters,record){
 const expected=await buildShapeBinding(evidence,parameters,{execute:executeAlgorithm});
 const stripBackend=r=>({...r,calculations:r.calculations.map(({execution_backend,...c})=>c)});
 if(canonical(stripBackend(record))!==canonical(stripBackend(expected)))throw Error('shape parameter binding differs from registered math and receipt');
}
