// Partial, deterministic cabinet parameter analysis. Missing inputs are never fabricated.
import {evenOpenings} from '../../math/geometry/planar.js';
import {deriveCabinet} from './cabinet.js';
const fields=[
  [
    "width_mm",
    "Overall width",
    "mm",
    0.000001,
    100000
  ],
  [
    "height_mm",
    "Overall height",
    "mm",
    0.000001,
    100000
  ],
  [
    "depth_mm",
    "Overall depth (including back)",
    "mm",
    0.000001,
    100000
  ],
  [
    "panel_mm",
    "Common panel thickness",
    "mm",
    0.000001,
    100000
  ],
  [
    "back_mm",
    "Applied back thickness (0 means none)",
    "mm",
    0,
    100000
  ],
  [
    "shelf_count",
    "Fixed equally spaced shelves",
    "count",
    0,
    50
  ]
];

function inspectCabinetParameters(parameters){
 if(!parameters||typeof parameters!=='object'||Array.isArray(parameters))throw Error('parameters must be an object');
 const allowed=new Set(fields.map(f=>f[0]));
 for(const key of Object.keys(parameters))if(!allowed.has(key))throw Error('unknown cabinet parameter: '+key);
 const known={},missing=[],conflicts=[],derived={};
 for(const [id,label,unit,min,max] of fields){
  const v=parameters[id];
  if(!Object.hasOwn(parameters,id)||v===null||v===undefined){missing.push({id,label,unit});continue}
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(unit==='count'&&!Number.isInteger(v))){
   conflicts.push({code:'INVALID_PARAMETER',fields:[id],message:label+' requires '+(unit==='count'?'an integer':'a finite number')+', range '+min+'–'+max+' '+unit});continue;
  }
  known[id]=v;
 }
 const has=(...ids)=>ids.every(id=>Object.hasOwn(known,id));
 const conflict=(code,ids,message)=>conflicts.push({code,fields:ids,message});
 if(has('width_mm','panel_mm')){
  const value=known.width_mm-2*known.panel_mm;
  if(value<=0)conflict('NO_INTERNAL_WIDTH',['width_mm','panel_mm'],'Width must exceed twice the panel thickness.');
  else derived.internal_width_mm=value;
 }
 if(has('depth_mm','back_mm')){
  const value=known.depth_mm-known.back_mm;
  if(value<=0)conflict('NO_BODY_DEPTH',['depth_mm','back_mm'],'Depth must exceed the applied back thickness.');
  else derived.body_depth_mm=value;
 }
 if(has('height_mm','panel_mm')){
  const span=known.height_mm-2*known.panel_mm;
  if(span<0.000001)conflict('NO_INTERNAL_HEIGHT',['height_mm','panel_mm'],'Height must accommodate top, bottom and positive interior clearance.');
  else if(has('shelf_count')){
   try{derived.clear_opening_mm=evenOpenings(span,known.panel_mm,known.shelf_count)}
   catch{conflict('NO_SHELF_CLEARANCE',['height_mm','panel_mm','shelf_count'],'Height must accommodate top, bottom, shelves and positive openings.')}
  }
 }
 if(has('shelf_count'))derived.opening_count=known.shelf_count+1;
 if(has('shelf_count','back_mm'))derived.part_count=4+known.shelf_count+(known.back_mm>0?1:0);
 const state=conflicts.length?'CONFLICT':missing.length?'NEED_PARAMETERS':'READY_FOR_GEOMETRY_CHECK';
 return {schema_version:'i2p-cabinet-solve/1.0',state,known_parameters:known,missing_parameters:missing,conflicts,derived,
  request_fields:[...new Set([...missing.map(x=>x.id),...conflicts.flatMap(x=>x.fields)])],
  next_action:state==='CONFLICT'?'CORRECT_ONLY_CONFLICTING_OR_MISSING_FIELDS':state==='NEED_PARAMETERS'?'COLLECT_ONLY_MISSING_FIELDS':'CHECK_NOMINAL_GEOMETRY',
  authority:'NOMINAL_DESIGN_CALCULATION',user_confirmation:'REQUIRED',manufacturing_validation:'NOT_EVALUATED',production_release:'NONE'};
}

function solveOpenCabinet(parameters){
 const preflight=inspectCabinetParameters(parameters);
 if(preflight.state!=='READY_FOR_GEOMETRY_CHECK')return preflight;
 try{
  const geometry=deriveCabinet(preflight.known_parameters);
  return {...preflight,state:'MATH_SOLVED',derived:geometry.derived,geometry_checks:['registered cabinet envelope and panel geometry','positive clearances','nominal panel non-overlap','part inventory'],engineering_blockers:geometry.engineering_blockers,next_action:'REVIEW_AND_CONFIRM_NOMINAL_TARGETS'};
 }catch(e){
  return {...preflight,state:'CONFLICT',conflicts:[{code:'GEOMETRY_CHECK_FAILED',fields:[],message:String(e.message||e)}],next_action:'REVIEW_GEOMETRY_ERROR_DO_NOT_GUESS'};
 }
}

export const cabinetParameterFields=()=>fields.map(f=>[...f]);
export {inspectCabinetParameters,solveOpenCabinet};
