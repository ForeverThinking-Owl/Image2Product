// Offline form for every host. No server, no network and no direct approval bypass.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeDir,intents} from './store.js';
import {runDomain} from '../python-domain.js';
import {shelfParameterForm} from './rotating-shelf.js';
import {furnitureProfile,requireSameProfile,requestProfile,shelf} from './profiles.js';
import {executePreferredAlgorithm} from '../math/native-execution.js';
import {normalizeDesignProposals,completeDesignParameters} from './design-completion.js';
import {normalizeParameterSources,fillFromSources} from './parameter-sources.js';
import {formatEngineeringNumber} from './display-number.js';
import {evaluateShape,browserShapeRefresh} from './shape-reference.js';
// Only serialized into offline HTML. Authoritative suggestions are recomputed by Python.
function browserReferenceSuggestions(geometry,known={}){
 const result={},provenance={},warnings=[];
 const value=id=>known[id]!==undefined&&known[id]!==null?known[id]:result[id];
 const valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
 const propose=(id,v,basis,limit=.06)=>{
  if(!Number.isFinite(v)||v<0||v>100000)return;
  if(id!=='back_mm'&&id!=='shelf_count'&&v<=0)return;
  if(known[id]!==undefined&&known[id]!==null){
   if(typeof known[id]==='number'&&Number.isFinite(known[id])&&Math.abs(known[id]-v)>Math.max(id==='shelf_count'?0:1,Math.abs(v)*limit))warnings.push({field:id,provided:known[id],photo_suggestion:Number(v.toPrecision(3)),reason:'Provided design target differs from photo estimate. Preserve the target; review intent.'});
   return;
  }
  result[id]=Number(v.toPrecision(3));
  provenance[id]={source:basis,authority:'UNCONFIRMED_REFERENCE_SUGGESTION',measured:false};
 };
 const aspect=geometry.width_height_ratio;
 if(valid(aspect)){
  if(valid(value('width_mm')))propose('height_mm',value('width_mm')/aspect,'front_metric_aspect');
  else if(valid(value('height_mm')))propose('width_mm',value('height_mm')*aspect,'front_metric_aspect');
 }
 if(valid(geometry.depth_height_ratio)&&valid(value('height_mm')))propose('depth_mm',value('height_mm')*geometry.depth_height_ratio,'calibrated_right_face');
 const estimates=[];
 for(const f of geometry.thickness_fractions||[]){
  const extent=f.axis==='u'?value('width_mm'):value('height_mm');
  if(valid(extent)&&valid(f.fraction))estimates.push(extent*f.fraction);
 }
 if(estimates.length){
  const ordered=[...estimates].sort((a,b)=>a-b),median=(ordered[Math.floor((ordered.length-1)/2)]+ordered[Math.floor(ordered.length/2)])/2;
  if(ordered[ordered.length-1]-ordered[0]<=Math.max(1,median*.25))propose('panel_mm',median,'coplanar_visible_panel_edges',.2);
  else warnings.push({field:'panel_mm',reason:'Visible thickness estimates disagree; do not infer a uniform panel thickness.'});
 }
 if(Number.isInteger(geometry.shelf_count)&&geometry.shelf_count>=0&&geometry.shelf_count<=50)propose('shelf_count',geometry.shelf_count,'all_shelf_edges_visible',0);
 if(geometry.back_absent_observed===true)propose('back_mm',0,'explicitly_visible_absence_of_back',0);
 const candidate={...known};
 for(const [id,v] of Object.entries(result))if(candidate[id]===undefined||candidate[id]===null)candidate[id]=v;
 return {suggestions:result,provenance,warnings,candidate_parameters:candidate};
}

async function referenceEstimate(profile,ref,known_parameters,options){
 const r=await executePreferredAlgorithm(profile.referenceAlgorithm,{...ref.input,known_parameters},options);
 if(!r.ok||r.result?.status!=='CANDIDATE_NEEDS_CONFIRMATION')throw Error('reference suggestion calculation blocked: '+(r.error??r.result?.status));
 return r.result;
}
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export async function parameterForm(store,args={},options={}){
 const profile=requestProfile(args);
 if(profile===shelf)return shelfParameterForm(store,args,options);
 return cabinetForm(store,args,options);
}

async function cabinetForm(store,{profile_id,suggestions={},intent='replicate',reference_sha256=null,shape_reference,design_proposals,parameter_sources,material_plan,joinery_plan,tolerance_plan,gdt_plan,surface_plan,bore_plan}={},{signal}={}){
 if(!intents.includes(intent)||!suggestions||typeof suggestions!=='object'||Array.isArray(suggestions))throw Error('invalid suggestions/intent');
 const domainOptions={...store.domainOptions,signal:signal??store.domainOptions?.signal};
 const profile=furnitureProfile(profile_id),{fields}=profile;
 const allowed=new Set(fields.map(f=>f[0]));
 for(const [k,v] of Object.entries(suggestions))if(!allowed.has(k)||(v!==null&&(typeof v!=='number'||!Number.isFinite(v))))throw Error('invalid parameter suggestion '+k);
 return store.locked(async()=>{
  const state=await store.get(),initial=state.product_ir?.nominal_geometry?.nominal_inputs??{};
  if(state.product_ir)requireSameProfile(profile,state.product_ir);
  const referenceId=reference_sha256??(state.status==='CURRENT'?state.reference_binding?.reference_sha256:null);
  const ref=referenceId?await store.loadReference(referenceId,state.source_binding,profile):null;
  if(ref&&ref.analysis.status!=='CANDIDATE_NEEDS_CONFIRMATION')return {ok:false,error:'CABINET_REFERENCE_NOT_MATCHED',reference_sha256:referenceId,analysis:ref.analysis};
  const shapeRequest=shape_reference===undefined?(state.status==='CURRENT'?state.shape_binding?.request??null:null):shape_reference;
  const shape=shapeRequest?await store.loadShapeReference(shapeRequest,state.source_binding):null;
  const proposals=await normalizeDesignProposals(design_proposals??(state.status==='CURRENT'?state.product_ir?.design_completion?.proposals??{}:{}),domainOptions);
  const sources=await normalizeParameterSources(parameter_sources??(state.status==='CURRENT'?state.product_ir?.parameter_research?.sources??{}:{}),domainOptions);
  const reviewedPlan=material_plan===undefined?state.product_ir?.material_plan:material_plan;
  if(reviewedPlan!==undefined&&reviewedPlan!==null&&(typeof reviewedPlan!=='object'||Array.isArray(reviewedPlan)||Buffer.byteLength(JSON.stringify(reviewedPlan),'utf8')>512*1024))throw Error('invalid or oversized material plan');
  const planBlock=reviewedPlan===undefined?'':reviewedPlan===null?'<section><h2>Material plan removal</h2><p>Confirm removal of the previous material declaration; full BOM validation will be blocked.</p></section>':'<section><h2>Material declaration (review required)</h2><p>Review every material, quantity, part association and unresolved category. A change in panel geometry may require an updated plan. Return corrections to the agent before confirming; no manufacturing approval.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(JSON.stringify(reviewedPlan,null,2))+'</pre></section>';
  const reviewedJoinery=joinery_plan===undefined?state.product_ir?.joinery_plan:joinery_plan;
  if(reviewedJoinery!==undefined&&reviewedJoinery!==null&&(typeof reviewedJoinery!=='object'||Array.isArray(reviewedJoinery)||Buffer.byteLength(JSON.stringify(reviewedJoinery),'utf8')>512*1024))throw Error('invalid or oversized joinery plan');
  const reviewedTolerance=tolerance_plan===undefined?state.product_ir?.tolerance_plan:tolerance_plan;
  if(reviewedTolerance!==undefined&&reviewedTolerance!==null&&(typeof reviewedTolerance!=='object'||Array.isArray(reviewedTolerance)||Buffer.byteLength(JSON.stringify(reviewedTolerance),'utf8')>512*1024))throw Error('invalid or oversized tolerance plan');
  if(reviewedTolerance!==undefined&&reviewedTolerance!==null&&!reviewedJoinery)return {ok:false,error:'REVIEWED_JOINERY_REQUIRED',production_release:'NONE'};
  const reviewedGdt=gdt_plan===undefined?state.product_ir?.gdt_plan:gdt_plan;
  if(reviewedGdt!==undefined&&reviewedGdt!==null&&(typeof reviewedGdt!=='object'||Array.isArray(reviewedGdt)||Buffer.byteLength(JSON.stringify(reviewedGdt),'utf8')>512*1024))throw Error('invalid or oversized GD&T plan');
  if(reviewedGdt!==undefined&&reviewedGdt!==null&&!reviewedJoinery)return {ok:false,error:'REVIEWED_JOINERY_REQUIRED',production_release:'NONE'};
  const reviewedSurface=surface_plan===undefined?state.product_ir?.surface_plan:surface_plan;
  if(reviewedSurface!==undefined&&reviewedSurface!==null&&(typeof reviewedSurface!=='object'||Array.isArray(reviewedSurface)||Buffer.byteLength(JSON.stringify(reviewedSurface),'utf8')>512*1024))throw Error('invalid or oversized surface plan');
  const reviewedBore=bore_plan===undefined?state.product_ir?.bore_plan:bore_plan;
  if(reviewedBore!==undefined&&reviewedBore!==null&&(typeof reviewedBore!=='object'||Array.isArray(reviewedBore)||Buffer.byteLength(JSON.stringify(reviewedBore),'utf8')>512*1024))throw Error('invalid or oversized bore plan');
  if(reviewedBore!==undefined&&reviewedBore!==null&&!reviewedGdt)return {ok:false,error:'REVIEWED_GDT_PLAN_REQUIRED',production_release:'NONE'};
  const seed={profile_id:profile.id,...(reviewedBore!==undefined?{bore_plan:reviewedBore}:{}),...(reviewedSurface!==undefined?{surface_plan:reviewedSurface}:{}),...(reviewedGdt!==undefined?{gdt_plan:reviewedGdt}:{}),...(reviewedTolerance!==undefined?{tolerance_plan:reviewedTolerance}:{}),...(reviewedJoinery!==undefined?{joinery_plan:reviewedJoinery}:{}),...(reviewedPlan!==undefined?{material_plan:reviewedPlan}:{}),run_id:store.runId,expected_revision:state.head_revision,source_binding_sha256:state.source_binding_sha256,...(ref?{reference_sha256:referenceId}:{}),...(shape?{shape_reference:shape.request}:{}),...(Object.keys(proposals).length?{design_proposals:proposals}:{}),...(Object.keys(sources).length?{parameter_sources:sources}:{})};
  const supplied={...(ref?.input.known_parameters??{}),...initial,...suggestions};
  const estimate=ref?await referenceEstimate(profile,ref,supplied,domainOptions):{suggestions:{},candidate_parameters:supplied,warnings:[]};
  const researched=await fillFromSources(estimate.candidate_parameters,sources,domainOptions);
  const extraEstimate=ref?await referenceEstimate(profile,ref,researched.candidate_parameters,domainOptions):{suggestions:{},candidate_parameters:researched.candidate_parameters,warnings:[]};
  const shapeFit=shape?await evaluateShape(shape,extraEstimate.candidate_parameters,domainOptions):null;
  const completion=await completeDesignParameters(shapeFit?.candidate_parameters??extraEstimate.candidate_parameters,proposals,domainOptions);
  const candidate=completion.candidate_parameters;
  const researchBlock=Object.keys(sources).length?'<section><h2>Retrieved parameter references (review required)</h2><p>Public specifications, reference products and standard parts are not measurements of this object. Existing inputs and image-derived results take priority.</p><ul>'+Object.entries(sources).map(([id,p])=>'<li>'+escape(fields.find(f=>f[0]===id)?.[1]??id)+': '+escape(formatEngineeringNumber(p.value))+' '+escape(p.unit)+' · '+escape(p.kind)+' ('+(researched.filled_fields.includes(id)?'Prefilled':'Existing value retained')+')<br>'+escape(p.publisher)+' / '+escape(p.title)+' / '+escape(p.locator)+' · '+escape(p.accessed_on)+'<br>'+escape(p.applicability)+'<br><a href="'+escape(p.url)+'" target="_blank" rel="noopener noreferrer">View source</a></li>').join('')+'</ul>'+(researched.conflicts.length?'<p>Differences: '+researched.conflicts.map(x=>escape(x.field+': retained '+x.retained_value+', reference '+x.source_value)).join('; ')+'</p>':'')+'<small>The host retrieved these references; the plugin has not independently verified them. Approval adopts nominal design targets only.</small></section>':'';
  const proposalBlock=Object.keys(proposals).length?'<section><h2>Agent design proposals (review required)</h2><p>Proposals are not observations, measurements or manufacturing verification. They fill missing values only.</p><ul>'+Object.entries(proposals).map(([id,p])=>'<li>'+escape(fields.find(f=>f[0]===id)?.[1]??id)+': '+escape(formatEngineeringNumber(p.value))+' '+escape(fields.find(f=>f[0]===id)?.[2]??'')+' — '+escape(p.reason)+' ('+(completion.filled_fields.includes(id)?'Prefilled':'Existing value retained')+')</li>').join('')+'</ul><small>Edit any proposal; approved values are nominal targets only.</small></section>':'';
  const shapeBlock=shape?'<section><h2>Reviewed generated-shape proportions</h2><p><a href="../shape-candidates/'+escape(shape.request.preview_id)+'/web/index.html" target="_blank" rel="noopener">Open candidate Web preview</a></p><p>Width : height : depth (normalized to largest scene axis) = '+['width_mm','height_mm','depth_mm'].map(id=>escape(formatEngineeringNumber(shape.ratios[id]))).join(' : ')+'</p><p>Semantic axes: '+Object.entries(shape.request.axis_map).map(([id,axis])=>escape(id+' = '+axis)).join('; ')+'</p><p>Anchor: '+escape(fields.find(f=>f[0]===shape.request.anchor_field)?.[1]??shape.request.anchor_field)+(shapeFit.anchor_mm===null?' (enter an independent desired or measured-reference dimension)':' = '+escape(formatEngineeringNumber(shapeFit.anchor_mm))+' mm')+'</p><p>Candidate proportions are nominal design suggestions, not measurements of the original. Existing and sourced dimensions take priority. Do not infer panel thickness, back thickness or shelf count from the bounding box.</p>'+Object.entries(shapeFit.nominal_predictions).map(([id,v])=>'<p>'+escape(id)+' shape proposal: '+escape(formatEngineeringNumber(v))+' mm</p>').join('')+shapeFit.conflicts.map(c=>'<p>Difference: '+escape(c.field)+' retains '+escape(formatEngineeringNumber(c.retained_value))+' mm; shape suggests '+escape(formatEngineeringNumber(c.shape_value))+' mm.</p>').join('')+shapeFit.warnings.map(w=>'<p>'+escape(w.reason)+'</p>').join('')+'<small>Receipt '+escape(shape.request.receipt_sha256)+'; model '+escape(shape.model_sha256)+'.</small></section>':'';
  let photoBlock='';
  if(ref){
   const {data,info}=await store.referenceImage(state.source_binding);
   const observation=ref.input.observation;
   const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<info.width&&p[1]>=0&&p[1]<info.height;
   const poly=(points,closed,color)=>Array.isArray(points)&&points.length>=2&&points.every(valid)?'<polyline points="'+[...points,...(closed?[points[0]]:[])].map(p=>p.join(',')).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.5" vector-effect="non-scaling-stroke"/>':'';
   const edges=Object.values(observation.inner_edges??{}).map(e=>poly(e,false,'#ffd166')).join('')+(observation.shelves??[]).map(s=>poly(s.top,false,'#fff')+poly(s.bottom,false,'#fff')).join('');
   photoBlock='<section><h2>Reference image and annotations</h2><div style="position:relative;max-width:100%;background:#253238"><img style="width:100%;display:block;image-orientation:none" src="data:'+info.mime+';base64,'+data.toString('base64')+'" alt="Archived original"><svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 '+info.width+' '+info.height+'" preserveAspectRatio="none">'+poly(observation.front_quad_px,true,'#00e0b5')+poly(observation.right_quad_px,true,'#88b5ff')+edges+'</svg></div><small>Host/user annotations are not automatic detections or measurements. Review the cabinet and annotations: light blue is the side face; yellow/white marks inner edges and shelves.</small>'+ (ref.annotation_context?'<p>Annotation origin: '+escape(ref.annotation_context.origin)+'; original raster '+escape(ref.annotation_context.image_width_px)+' × '+escape(ref.annotation_context.image_height_px)+' px. '+escape(ref.annotation_context.limitations.join('; '))+'</p>':'')+(ref.rectification_checks?.length?'<p>Rectification numerical checks: '+ref.rectification_checks.map(c=>escape(c.face+': '+c.execution_backend.kind)).join('; ')+'. These checks do not verify semantic edge labels.</p>':'')+'<p>Model assumptions: '+ref.analysis.assumptions.map(escape).join('; ')+'</p><p>'+escape(ref.analysis.recommended_next_input)+'</p>'+(ref.analysis.warnings.length?'<p>Fit notes: '+ref.analysis.warnings.map(x=>escape(typeof x==='string'?x:x.reason)).join('; ')+'</p>':'')+'</section>';
  }
  const checked=await profile.preflight(candidate,domainOptions);
  if(!checked.ok)return {ok:false,error:'CABINET_PREFLIGHT_BLOCKED',detail:checked.error,candidate_parameters:candidate,production_release:'NONE'};
  const preflight=checked.result;
  let joineryPreview=null,joineryBlock='',fitPreview=null,fitBlock='',gdtPreview=null,gdtBlock='',surfacePreview=null,surfaceBlock='',borePreview=null,boreBlock='';
  if(reviewedBore===null)boreBlock='<section><h2>Bore inspection requirement removal</h2><p>Review explicit removal; no physical inspection acceptance.</p></section>';
  if(reviewedGdt===null)gdtBlock='<section><h2>Datum and hole-group requirement removal</h2><p>Review explicit removal; no inspection acceptance is established.</p></section>';
  if(reviewedTolerance===null)fitBlock='<section><h2>Tolerance plan removal</h2><p>Review explicit removal. No declared fit result will be established.</p></section>';
  if(reviewedJoinery===null)joineryBlock='<section><h2>Joinery plan removal</h2><p>Review explicit removal of the previous joinery declaration. No drilling or manufacturing approval.</p></section>';
  else if(reviewedJoinery!==undefined){
   if(preflight.state!=='MATH_SOLVED')return {ok:false,error:'JOINERY_NEEDS_SOLVED_GEOMETRY',preflight,candidate_parameters:candidate,joinery_plan:reviewedJoinery,production_release:'NONE'};
   if(!reviewedPlan)return {ok:false,error:'REVIEWED_MATERIAL_PLAN_REQUIRED',preflight,candidate_parameters:candidate,joinery_plan:reviewedJoinery,production_release:'NONE'};
   const geometry=await profile.geometry(preflight.known_parameters,domainOptions);
   if(!geometry.ok)return {ok:false,error:'JOINERY_GEOMETRY_BLOCKED',detail:geometry.error,production_release:'NONE'};
   const contacts=await profile.contacts(geometry.result.parts,domainOptions);
   if(!contacts.ok)return {ok:false,error:'JOINERY_CONTACT_CHECK_BLOCKED',detail:contacts.error,production_release:'NONE'};
   try{joineryPreview=await runDomain('build_joinery_model',{geometry:geometry.result,contacts:contacts.result.contacts,material_plan:reviewedPlan,joinery_plan:reviewedJoinery},domainOptions)}
   catch(e){return {ok:false,error:'JOINERY_PLAN_REJECTED',detail:String(e.message||e),preflight,candidate_parameters:candidate,nominal_contacts:contacts.result.contacts,joinery_plan:reviewedJoinery,production_release:'NONE'}}
   seed.joinery_plan=joineryPreview.plan;
   if(reviewedGdt!==undefined&&reviewedGdt!==null){
    try{gdtPreview=await runDomain('build_gdt_model',{geometry:geometry.result,joinery_model:joineryPreview,gdt_plan:reviewedGdt},domainOptions)}
    catch(e){return {ok:false,error:'GDT_PLAN_REJECTED',detail:String(e.message||e),preflight,candidate_parameters:candidate,joinery_plan:joineryPreview.plan,gdt_plan:reviewedGdt,production_release:'NONE'}}
    seed.gdt_plan=gdtPreview.plan;
    if(reviewedBore!==undefined&&reviewedBore!==null){
     try{borePreview=await runDomain('build_bore_model',{gdt_model:gdtPreview,bore_plan:reviewedBore},domainOptions)}
     catch(e){return {ok:false,error:'BORE_PLAN_REJECTED',detail:String(e.message||e),preflight,candidate_parameters:candidate,gdt_plan:gdtPreview.plan,bore_plan:reviewedBore,production_release:'NONE'}}
     seed.bore_plan=borePreview.plan;
     boreBlock='<section><h2>Nominal bore form and sampled-axis requirements</h2><p>Requirements: '+escape(borePreview.status)+' · Controlled holes: '+escape(borePreview.controlled_count)+' / '+escape(borePreview.hole_count)+' · Measurements: NOT_RUN</p><p>'+escape(borePreview.scope)+'</p><p>Review section-plane, radial form and axial sample-span limits, sources and the existing GD&amp;T requirements. Optional zone_search declares independent center and axis-endpoint search offsets, proof gap, computational budget, domain source/applicability and optional sample diameter limits. Bounded search is not unrestricted or physical conformity. Import actual wall points and endpoint error evidence separately after saving.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(JSON.stringify(borePreview,null,2))+'</pre></section>';
    }
    gdtBlock='<section><h2>Nominal datum and hole-group requirements</h2><p>Requirements: '+escape(gdtPreview.status)+' · Controlled holes: '+escape(gdtPreview.controlled_count)+' / '+escape(gdtPreview.hole_count)+' · Measurements: NOT_RUN</p><p>'+escape(gdtPreview.scope)+'</p><p>Review A/B/C face selection, every hole group, the nominal inspection sections and declared diameter limits. This is design review, not measured conformity. Supply actual measurement evidence separately after saving.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(JSON.stringify(gdtPreview,null,2))+'</pre></section>';
   }
   if(reviewedTolerance!==undefined&&reviewedTolerance!==null){
    try{fitPreview=await runDomain('build_fit_model',{geometry:geometry.result,joinery_plan:joineryPreview.plan,joinery_model:joineryPreview,tolerance_plan:reviewedTolerance},domainOptions)}
    catch(e){return {ok:false,error:'TOLERANCE_PLAN_REJECTED',detail:String(e.message||e),preflight,candidate_parameters:candidate,joinery_plan:joineryPreview.plan,tolerance_plan:reviewedTolerance,production_release:'NONE'}}
    seed.tolerance_plan=fitPreview.plan;
    fitBlock='<section><h2>Declared worst-case fit review</h2><p>Result: '+escape(fitPreview.status)+' · Evaluated: '+escape(fitPreview.evaluated_count)+' · Failing: '+escape(fitPreview.failed_connector_ids.length)+' · Missing: '+escape(fitPreview.missing_connector_ids.length)+'</p><p>'+escape(fitPreview.scope)+'</p><p>Review the exact declared decimal strings and computed limits below. Optional size_inspection declares local sampling span, source, position material modifiers and first-side offset limit for separately imported actual size evidence. Measurements are NOT_RUN; the original nominal fit and GD&amp;T checks remain separate. A FAIL or INCOMPLETE plan can be retained as an unresolved engineering draft, not a fit approval. Regenerate review after any geometry, joinery or tolerance change.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(JSON.stringify(fitPreview,null,2))+'</pre></section>';
   }
   const display=JSON.stringify(joineryPreview,(_k,v)=>typeof v==='number'?formatEngineeringNumber(v):v,2);
   joineryBlock='<section><h2>Nominal connector and drilling review</h2><p>Status: '+escape(joineryPreview.status)+' · Connectors: '+escape(joineryPreview.connector_count)+' · Blind holes: '+escape(joineryPreview.hole_count)+'</p><p>'+escape(joineryPreview.scope)+'</p><p>Review each contact decision, specification, hardware allocation and derived hole. This display is rounded only for reading. If dimensions or intent change, regenerate the form to recompute and review the joinery. Do not export stale hole coordinates.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(display)+'</pre></section>';
  }
  if(reviewedSurface===null)surfaceBlock='<section><h2>Surface inspection requirement removal</h2><p>Review explicit removal; no physical inspection acceptance.</p></section>';
  else if(reviewedSurface!==undefined){
   if(preflight.state!=='MATH_SOLVED')return {ok:false,error:'SURFACE_PLAN_NEEDS_SOLVED_GEOMETRY',preflight,candidate_parameters:candidate,surface_plan:reviewedSurface,production_release:'NONE'};
   const geometry=await profile.geometry(preflight.known_parameters,domainOptions);
   if(!geometry.ok)return {ok:false,error:'SURFACE_GEOMETRY_BLOCKED',detail:geometry.error,production_release:'NONE'};
   try{surfacePreview=await runDomain('build_surface_model',{geometry:geometry.result,surface_plan:reviewedSurface},domainOptions)}
   catch(e){return {ok:false,error:'SURFACE_PLAN_REJECTED',detail:String(e.message||e),preflight,candidate_parameters:candidate,surface_plan:reviewedSurface,production_release:'NONE'}}
   seed.surface_plan=surfacePreview.plan;
   surfaceBlock='<section><h2>Nominal surface and fitted-datum requirements</h2><p>Requirements: '+escape(surfacePreview.status)+' · Controlled faces: '+escape(surfacePreview.controlled_count)+' / '+escape(surfacePreview.face_count)+' · Measurements: NOT_RUN</p><p>'+escape(surfacePreview.scope)+'</p><p>Review source, A/B/C method, minimum sample spans, flatness and fixed-direction zone limits. Actual labelled point clouds and error evidence are imported separately after saving. Geometry or intent changes require a fresh review.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(JSON.stringify(surfacePreview,null,2))+'</pre></section>';
  }
  const dlabels={internal_width_mm:'Internal width (mm)',body_depth_mm:'Body depth (mm)',clear_opening_mm:'Equal clear opening (mm)',opening_count:'Opening count',part_count:'Panel count',solid_volume_mm3:'Panel volume (mm³)'};
  const statusText={NEED_PARAMETERS:'Missing parameters',CONFLICT:'Conflicting parameters',MATH_SOLVED:'Nominal geometry solved (review required)'}[preflight.state]||preflight.state;
  const summary='<section><h2>Current math preflight: '+escape(statusText)+'</h2>'+
   (preflight.missing_parameters.length?'<p>Missing: '+preflight.missing_parameters.map(x=>escape(x.label)).join(', ')+'</p>':'')+
   (preflight.conflicts.length?'<p>Resolve: '+preflight.conflicts.map(x=>escape(x.message)).join('; ')+'</p>':'')+
   (Object.keys(preflight.derived).length?'<p>Derived: '+Object.entries(preflight.derived).map(([k,v])=>escape(dlabels[k]||k)+' = '+escape(formatEngineeringNumber(v))).join('; ')+'</p>':'')+
   (['replicate','redesign'].includes(intent)&&!state.source_binding.recognition_sha256?'<p>Replication/redesign requires an image-bound recognition record before execution.</p>':'')+
   '<p><small>This is the calculation snapshot before editing. The plugin recalculates on import and does not save a new revision if checks fail.</small></p></section>';
  const rows=fields.map(([id,label,unit,min,max])=>{
   const value=candidate[id];
   const hint=value===null||value===undefined?'Unknown':researched.filled_fields.includes(id)?'Sourced reference, not measured; review':(Object.hasOwn(estimate.suggestions,id)||Object.hasOwn(extraEstimate.suggestions,id))?'Mathematical suggestion, not measured; review':shapeFit?.filled_fields.includes(id)?'Generated-shape proportion suggestion, not measured; review':completion.filled_fields.includes(id)?'Agent design proposal, not measured; review':Object.hasOwn(suggestions,id)?'Supplied this round; review':Object.hasOwn(initial,id)?(state.status==='STALE_SOURCE'?'Previous revision (source changed; review)':'Previous design revision'):'Reference input; review';
   return '<label>'+escape(label)+' <small>'+escape(unit)+' · '+escape(hint)+'</small><input required type="number" id="'+id+'" step="'+(id==='shelf_count'?'1':'any')+'" min="'+min+'" max="'+max+'" value="'+(value===undefined||value===null?'':escape(value))+'"></label>'
  }).join('');
  const page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Image2Project parameter review</title><style>body{margin:0 auto;max-width:760px;padding:24px;font:16px/1.6 system-ui;background:#f5f5f2;color:#182829}form{display:grid;grid-template-columns:1fr 1fr;gap:16px}label{display:block;font-weight:600}small{display:block;color:#68736d;font-weight:400}input:not([type=checkbox]),select{box-sizing:border-box;width:100%;padding:10px;border:1px solid #aaa;border-radius:6px;background:white;font:inherit}button{padding:12px;background:#163f35;color:white;border:0;border-radius:8px;font:inherit}section{padding:16px;background:white;border-radius:10px;margin-bottom:16px}section h2{font-size:17px;margin-top:0}#apply{background:#e1ebe3;color:#183e33} .full{grid-column:1/-1}@media(max-width:500px){form{grid-template-columns:1fr}}</style><h1>Open cabinet - design parameters</h1><p>Review six independent variables; the registered solver derives parts and shelf positions. This page does not measure the photo. Suggestions and design proposals may be prefilled; review them.</p><p>Full-height sides; inset top, bottom and fixed shelves; optional applied back. Doors, drawers, hardware and materials require separate design.</p>' +shapeBlock+photoBlock +researchBlock+proposalBlock +planBlock +joineryBlock +fitBlock +gdtBlock +surfaceBlock+boreBlock+summary+'<form id="f">'+rows+'<label class="full">Design intent<select id="intent">'+intents.map(i=>'<option value="'+i+'"'+(i===intent?' selected':'')+'>'+({replicate:'Replicate reference',redesign:'Redesign',new_design:'New design',concept:'Concept'}[i])+'</option>').join('')+'</select></label>'+(ref?'<button class="full" type="button" id="apply">Fill missing suggestions from scale anchor</button><p class="full" id="fit-note"><small>Fill empty fields only. Review the suggestions.</small></p>':'')+(shape?'<button class="full" type="button" id="apply-shape">Refresh shape-generated suggestions from anchor</button><button class="full" type="button" id="keep-shape">Keep current values as manual nominal targets</button><p class="full" id="shape-note"><small>Enter the reviewed anchor first. User-entered and sourced values are preserved.</small></p>':'')+'<label class="full"><input type="checkbox" id="confirm" required> I confirm these values and the displayed material, nominal joinery, tolerance, datum/hole-group, surface and bore declarations or removals (if any) for this nominal revision, not unverified measurements or manufacturing release.</label><button class="full">Export confirmed parameters JSON</button></form><p id="result">Return the JSON to the agent. The core rechecks calculations and revision. This page does not call devices or paid tools.</p><script id="data" type="application/json">'+JSON.stringify({seed,joinery:(joineryPreview||surfacePreview)?{parameters:preflight.known_parameters,intent}:null,geometry:ref?.analysis.geometry??null,shape:shape?{ratios:shape.ratios,anchor_field:shape.request.anchor_field,tracked:shapeFit.suggestions}:null}).replace(/</g,'\\u003c')+'</script><script>const payload=JSON.parse(document.getElementById("data").textContent);const seed=payload.seed;const ids='+JSON.stringify(fields.map(f=>f[0]))+';const propose='+browserReferenceSuggestions.toString()+';const shapeRefresh='+browserShapeRefresh.toString()+';let shapeTracked=payload.shape?.tracked??{};const f=document.getElementById("f"),confirm=document.getElementById("confirm");const read=()=>Object.fromEntries(ids.map(id=>{const el=document.getElementById(id);return [id,el.value===""?null:el.valueAsNumber]}));const shapePending=()=>payload.shape?shapeRefresh(payload.shape.ratios,payload.shape.anchor_field,read(),shapeTracked).stale:[];f.addEventListener("input",e=>{if(e.target!==confirm){confirm.checked=false;if(payload.shape){delete shapeTracked[e.target.id];const stale=shapePending();if(stale.length)document.getElementById("shape-note").textContent="Anchor changed. Refresh "+stale.join(", ")+" or explicitly keep current targets before export.";}}});if(payload.geometry){document.getElementById("apply").addEventListener("click",()=>{const r=propose(payload.geometry,read());for(const [id,v] of Object.entries(r.suggestions)){const el=document.getElementById(id);if(el.value==="")el.value=v}confirm.checked=false;document.getElementById("fit-note").textContent="Suggestions filled: "+Object.keys(r.suggestions).length+" fields. "+r.warnings.map(x=>x.reason).join("; ")+"Review all nominal targets.";});}if(payload.shape){document.getElementById("apply-shape").addEventListener("click",()=>{const r=shapeRefresh(payload.shape.ratios,payload.shape.anchor_field,read(),shapeTracked);for(const [id,v] of Object.entries(r.updates))document.getElementById(id).value=v===null?"":v;shapeTracked=r.tracked;confirm.checked=false;document.getElementById("shape-note").textContent="Refreshed "+Object.keys(r.updates).length+" generated or empty fields. Other targets were preserved; review the values.";});document.getElementById("keep-shape").addEventListener("click",()=>{shapeTracked={};confirm.checked=false;document.getElementById("shape-note").textContent="Current values kept as manual nominal targets. Review the resulting differences.";});}f.addEventListener("submit",e=>{e.preventDefault();if(shapePending().length){confirm.checked=false;document.getElementById("shape-note").textContent="Resolve stale shape-generated values before export: refresh or keep as manual targets.";return}const parameters=Object.fromEntries(ids.map(id=>[id,document.getElementById(id).valueAsNumber]));if(Object.values(parameters).some(v=>!Number.isFinite(v))||!document.getElementById("confirm").checked)return;if(payload.joinery&&(ids.some(id=>parameters[id]!==payload.joinery.parameters[id])||document.getElementById("intent").value!==payload.joinery.intent)){confirm.checked=false;document.getElementById("result").textContent="Geometry or intent changed. Regenerate this review to recompute nominal engineering requirements before export.";return}const output={...seed,intent:document.getElementById("intent").value,parameters,approval:{confirmed:true,user_answer:"I confirm these values and the displayed material, nominal joinery, tolerance, datum/hole-group, surface and bore declarations or removals (if any) for this nominal revision, not unverified measurements or manufacturing release."}};const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(output,null,2)],{type:"application/json"}));a.download="cabinet-parameters.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);document.getElementById("result").textContent="Exported. Return the JSON for revision and math checks."});</script></html>';
  const dir=await safeDir(store.root,path.join(store.dir,'forms')),file=path.join(dir,randomUUID()+'.html');
  await fs.writeFile(file,page,{flag:'wx'});
  return {ok:true,file,profile_id:profile.id,expected_revision:seed.expected_revision,source_binding_sha256:seed.source_binding_sha256,fields:fields.map(([id,label,unit])=>({id,label,unit})),reference_sha256:referenceId??null,shape_reference:shape?.request??null,shape_proportions:shape?.ratios??null,shape_fit:shapeFit,reference_suggestions:{...estimate.suggestions,...extraEstimate.suggestions},parameter_sources:sources,source_filled_fields:researched.filled_fields,source_conflicts:researched.conflicts,design_proposals:proposals,...(reviewedPlan!==undefined?{material_plan:reviewedPlan}:{}),...(reviewedJoinery!==undefined?{joinery_plan:seed.joinery_plan,joinery_preview:joineryPreview}:{}),...(reviewedTolerance!==undefined?{tolerance_plan:seed.tolerance_plan,fit_preview:fitPreview}:{}),...(reviewedGdt!==undefined?{gdt_plan:seed.gdt_plan,gdt_preview:gdtPreview}:{}),...(reviewedSurface!==undefined?{surface_plan:seed.surface_plan,surface_preview:surfacePreview}:{}),...(reviewedBore!==undefined?{bore_plan:seed.bore_plan,bore_preview:borePreview}:{}),design_filled_fields:completion.filled_fields,preflight,preflight_backend:checked.execution_backend,note:'User exports nominal targets; re-run the same preflight after edits. Missing/conflicting inputs require correction; never forge confirmation.'};
 });
}
