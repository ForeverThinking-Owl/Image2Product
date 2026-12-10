import {imageSize,rectifier,cameraColumns,fitMetricAspect} from '../../math/geometry/projective.js';

function edgeCoordinate(edge,axis,rect){
 if(!Array.isArray(edge)||edge.length!==2)throw Error('edge requires two original-image endpoints');
 const [a,b]=edge.map(rect.toUnit),k=axis==='u'?0:1,other=1-k;
 if([a,b].some(p=>p.some(v=>v<-.03||v>1.03)))throw Error('edge outside rectified front face');
 if(Math.abs(a[k]-b[k])>.015||Math.abs(a[other]-b[other])<.05)throw Error('edge is slanted, too short, or not coplanar');
 return (a[k]+b[k])/2;
}

function suggestFromReference(geometry,known={}){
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

function fitCabinetReference({image_width_px:w,image_height_px:h,observation,known_parameters={}}){
 imageSize(w,h);
 if(!observation||typeof observation!=='object'||Array.isArray(observation))throw Error('observation object required');
 const allowed=['front_quad_px','right_quad_px','camera','features','inner_edges','shelves'];
 if(Object.keys(observation).some(k=>!allowed.includes(k)))throw Error('unrecognized observation field');
 if(!known_parameters||typeof known_parameters!=='object'||Array.isArray(known_parameters))throw Error('known_parameters object required');
 const paramIds=['width_mm','height_mm','depth_mm','panel_mm','back_mm','shelf_count'];
 if(Object.keys(known_parameters).some(k=>!paramIds.includes(k))||Object.values(known_parameters).some(v=>v!==null&&!Number.isFinite(v)))throw Error('known parameters must be numeric cabinet inputs or null');
 const f=observation.features;
 const bools=['open_front','rectangular','full_height_sides','inset_horizontal_panels','doors','drawers','vertical_dividers','all_shelves_visible','coplanar_front_edges'];
 if(!f||typeof f!=='object'||Array.isArray(f)||Object.keys(f).some(k=>!bools.includes(k)&&k!=='back')||bools.some(k=>f[k]!==undefined&&f[k]!==null&&typeof f[k]!=='boolean')||!['present','absent','unknown',undefined].includes(f.back))throw Error('invalid profile evidence flags; unknown is null/omitted');
 const blockers=[],assumptions=[],warnings=[];
 for(const k of ['open_front','rectangular','full_height_sides','inset_horizontal_panels']){
  if(f[k]===false)blockers.push('Unsupported structure: '+k);
  else if(f[k]!==true)assumptions.push('Confirm '+k);
 }
 for(const k of ['doors','drawers','vertical_dividers']){
  if(f[k]===true)blockers.push('Unsupported feature: '+k);
  else if(f[k]!==false)assumptions.push('Confirm absence of '+k);
 }
 assumptions.push('Fixed rather than adjustable shelves; optional externally applied full-size back, not a recessed/grooved back.');
 const front=rectifier({image_width_px:w,image_height_px:h,quad_px:observation.front_quad_px});
 const camera=observation.camera??{mode:'unknown'};
 const metric=fitMetricAspect(observation.front_quad_px,front,camera,w,h);
 if(!metric.aspect)warnings.push(metric.reason);
 let depthRatio=null;
 if(observation.right_quad_px!==undefined&&observation.right_quad_px!==null){
  const sq=observation.right_quad_px;
  if(!Array.isArray(sq)||sq.length!==4)throw Error('right face requires front-top, back-top, back-bottom, front-bottom');
  const fq=observation.front_quad_px;
  // Shared edge must refer to the same annotated pixels. This is not a second independent measurement.
  if(!Array.isArray(sq[0])||!Array.isArray(sq[3])||sq[0].some((v,i)=>v!==fq[1][i])||sq[3].some((v,i)=>v!==fq[2][i]))throw Error('right face must share the exact front-right edge endpoints');
  // Viewed right face may be clockwise or counterclockwise depending on visibility.
  // The supported order for a visible right face is clockwise (front top to back top).
  const side=rectifier({image_width_px:w,image_height_px:h,quad_px:sq});
  if(metric.method==='CALIBRATED_RECTANGLE'){
   const sm=cameraColumns(side.matrix_px,camera),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
   if(Math.abs(sm.axis_dot)<=.05&&Math.abs(dot(metric.axes.u,sm.u))<=.08&&dot(metric.axes.v,sm.v)>=.995)depthRatio=sm.aspect;
   else warnings.push('Right-face calibrated axes do not fit an orthogonal cabinet; depth remains unknown.');
  }else warnings.push('Right-face annotation without calibrated camera: depth remains unknown.');
 }
 const inner=observation.inner_edges??{},shelves=observation.shelves??[];
 if(!inner||typeof inner!=='object'||Array.isArray(inner)||Object.keys(inner).some(k=>!['left','right','top','bottom'].includes(k)))throw Error('invalid inner edge keys');
 if(!Array.isArray(shelves)||shelves.length>50||shelves.some(s=>!s||typeof s!=='object'||Array.isArray(s)||!Object.hasOwn(s,'top')||Object.keys(s).some(k=>!['top','bottom'].includes(k))))throw Error('shelves must be up to 50 annotated top/bottom edges');
 const uv={},bands=[],shelfRows=[];
 let completeEdges=f.coplanar_front_edges===true;
 if(!completeEdges&&(Object.keys(inner).length||shelves.length))warnings.push('Shelf/panel edges are not confirmed coplanar; no thickness or spacing is inferred.');
 if(completeEdges){
  try{
   for(const [k,e] of Object.entries(inner))if(e!==null)uv[k]=edgeCoordinate(e,['left','right'].includes(k)?'u':'v',front);
   for(const [k,a,frac] of [['left','u',uv.left],['right','u',1-uv.right],['top','v',uv.top],['bottom','v',1-uv.bottom]])if(Number.isFinite(frac)){
    if(frac<=0||frac>=.25)throw Error('implausible visible panel strip: '+k);
    bands.push({axis:a,fraction:frac,edge:k});
   }
   for(const s of shelves){
    const top=edgeCoordinate(s.top,'v',front),bottom=s.bottom===undefined||s.bottom===null?null:edgeCoordinate(s.bottom,'v',front);
    if(top<=0||top>=1||bottom!==null&&(bottom<=top||bottom>=1||bottom-top>=.25))throw Error('invalid shelf edge ordering');
    shelfRows.push({top,bottom});
    if(bottom!==null)bands.push({axis:'v',fraction:bottom-top,edge:'shelf'});
   }
   shelfRows.sort((a,b)=>a.top-b.top);
   for(let i=0;i<shelfRows.length;i++){
    const s=shelfRows[i];
    if(s.top<=(uv.top??0)|| (s.bottom??s.top)>=(uv.bottom??1)||i&&s.top<=(shelfRows[i-1].bottom??shelfRows[i-1].top)+1e-5)throw Error('duplicate, overlapping or out-of-opening shelf annotation');
   }
  }catch(e){completeEdges=false;warnings.push('Front edge evidence rejected: '+e.message);}
 }
 let gaps=null;
 if(completeEdges&&Array.isArray(observation.shelves)&&f.all_shelves_visible===true&&uv.top!==undefined&&uv.bottom!==undefined&&shelfRows.every(s=>s.bottom!==null)){
  gaps=[];let prev=uv.top;
  for(const s of shelfRows){gaps.push(s.top-prev);prev=s.bottom}
  gaps.push(uv.bottom-prev);
  const mean=gaps.reduce((s,v)=>s+v,0)/gaps.length;
  if(mean<=0||gaps.some(g=>g<=0))blockers.push('Invalid or nonpositive opening.');
  else if(gaps.some(g=>Math.abs(g-mean)>Math.max(.015,mean*.12)))blockers.push('Observed openings are inconsistent with the equal-clearance shelf profile.');
 }else assumptions.push('Equal clear shelf openings not established by complete coplanar edge annotations.');
 const geometry={width_height_ratio:metric.aspect,depth_height_ratio:depthRatio,thickness_fractions:completeEdges?bands:[],shelf_count:completeEdges&&Array.isArray(observation.shelves)&&f.all_shelves_visible===true?shelfRows.length:null,back_absent_observed:f.back==='absent'};
 const status=blockers.length?'UNSUPPORTED_PROFILE':f.open_front!==true||f.rectangular!==true?'NEED_PROFILE_EVIDENCE':'CANDIDATE_NEEDS_CONFIRMATION';
 const estimate=status==='CANDIDATE_NEEDS_CONFIRMATION'?suggestFromReference(geometry,known_parameters):{suggestions:{},provenance:{},warnings:[],candidate_parameters:{...known_parameters}};
 const unknown=paramIds.filter(k=>estimate.candidate_parameters[k]===undefined||estimate.candidate_parameters[k]===null);
 return {schema_version:'i2p-cabinet-reference-fit/1.0',profile_id:'frameless_open_equal_shelves',status,blockers,assumptions,metric,geometry,rectified_shelf_rows:completeEdges?shelfRows:[],rectified_clear_openings:gaps,corner_mapping_error_px:front.corner_error_px,...estimate,warnings:[...warnings,...estimate.warnings],missing_parameters:unknown,recommended_next_input:metric.aspect&&unknown.includes('width_mm')&&unknown.includes('height_mm')?'One real or desired width/height anchor; then recompute before requesting other dimensions.':unknown.length?'Only unresolved independent dimensions; no guessed scale or hidden structure.':'Review all nominal targets and the cabinet profile.',authority:'REFERENCE_SUGGESTIONS_ONLY',production_release:'NONE'};
}

export {suggestFromReference,fitCabinetReference};
