// Fixed host routing. Only reviewed product profiles belong here. A registered
// calculation alone does not enable a product form, a revision or a CAD job.
import {domainContracts,runDomain} from '../python-domain.js';
import {executePreferredAlgorithm} from '../math/native-execution.js';

const cabinet = Object.freeze({
  id: 'frameless_open_equal_shelves',
  geometrySchema: 'i2p-furniture-cabinet/1.0',
  fields: domainContracts.cabinet_fields,
  plans: Object.freeze(['material_plan','joinery_plan','tolerance_plan','gdt_plan','surface_plan','bore_plan']),
  referenceAlgorithm: 'furniture.open_cabinet_reference_fit',
  preflight: (parameters,options) => executePreferredAlgorithm('furniture.open_cabinet_preflight',{parameters},options),
  geometry: (parameters,options) => executePreferredAlgorithm('furniture.open_cabinet',parameters,options),
  contacts: (parts,options) => executePreferredAlgorithm('geometry.face_contacts',{parts},options),
  build: buildCabinet
});

export const shelf = Object.freeze({
  id:'rotating_corner_shelf',
  geometrySchema:'i2p-rotating-corner-shelf/1.0',
  fields:[
    ['height_mm','Overall height'],['opening_count','Openings per wing'],
    ['wing_depth_mm','Wing depth'],['pivot_to_divider_mm','Pivot to divider'],
    ['panel_mm','Panel thickness'],['level_offset_mm','Level offset'],
    ['shaft_diameter_mm','Shaft diameter'],['bore_diameter_mm','Bore diameter']
  ].map(([key,label])=>key==='opening_count'?[key,label,'count',1,8]:[key,label,'mm',0.000001,100000]),
  plans:Object.freeze([]),
  referenceAlgorithm:'i2p_domain.rotating_shelf_reference',
  preflight:(parameters,options)=>executePreferredAlgorithm('furniture.rotating_corner_shelf_preflight',{parameters},options),
  geometry:(parameters,options)=>executePreferredAlgorithm('furniture.rotating_corner_shelf',{parameters},options),
  motion:(parameters,scenario,options)=>executePreferredAlgorithm('furniture.rotating_corner_shelf_motion',{parameters,scenario},options),
  stock:(parameters,stock_spec,options)=>executePreferredAlgorithm(
    'furniture.rotating_shelf_stock',{parameters,stock_spec},options),
  hub:(parameters,hub_spec,options)=>executePreferredAlgorithm(
    'furniture.rotating_shelf_hub',{parameters,hub_spec},options),
  shelfJoinery:(parameters,joinery_spec,options)=>executePreferredAlgorithm(
    'furniture.rotating_shelf_joinery',{parameters,joinery_spec},options),
  pivotStack:(parameters,pivot_spec,stack_spec,options)=>executePreferredAlgorithm(
    'furniture.rotating_shelf_pivot_stack',{parameters,pivot_spec,stack_spec},options),
  pivot:(parameters,pivot_spec,options)=>executePreferredAlgorithm('furniture.rotating_shelf_pivot_fit',{parameters,pivot_spec},options),
  build:buildShelf
});

async function buildShelf({parameters,name,intent,proposals={},sources={},motion_intent},options) {
  const solved=await shelf.geometry(parameters,options);
  if(!solved.ok)return {ok:false,error:'ROTATING_SHELF_COMPUTE_BLOCKED',detail:solved.error};
  const ir=await runDomain('build_rotating_shelf_ir',{parameters,name,intent,proposals,sources,solved,motion_intent},options);
  requireSameProfile(shelf,ir);
  return {ok:true,ir,backends:{geometry:solved.execution_backend}};
}

const profiles = new Map([[cabinet.id,cabinet],[shelf.id,shelf]]);

// The public tools expose a union of field names. Reject a mix before
// reading evidence or silently discarding unsupported declarations.
export function requestProfile(args) {
  const profile=furnitureProfile(args.profile_id);
  const forbidden=profile===shelf?[...cabinet.plans,'shape_reference']:['motion_intent','motion_media'];
  for(const key of forbidden)if(Object.hasOwn(args,key))throw Error('Unsupported '+key+' for '+profile.id);
  if(Object.hasOwn(args,'motion_intent')&&(typeof args.motion_intent!=='string'||!args.motion_intent.trim()||args.motion_intent.length>1000))
    throw Error('Explicit user motion intent required');
  const allowed=new Set(profile.fields.map(([key])=>key));
  for(const group of ['parameters','suggestions','known_parameters','design_proposals','parameter_sources']){
    if(!Object.hasOwn(args,group))continue;
    const record=args[group];
    if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).some(key=>!allowed.has(key)))
      throw Error('Invalid '+group+' for '+profile.id);
  }
  return profile;
}
export const furnitureProfileIds = Object.freeze([...profiles.keys()]);

// Only a missing request field selects the historical default. A stored IR
// must identify its own profile independently at both levels.
export function furnitureProfile(id=cabinet.id) {
  const profile=profiles.get(id);
  if(!profile)throw Error('UNSUPPORTED_FURNITURE_PROFILE');
  return profile;
}

export function profileForIR(ir) {
  if(typeof ir?.profile_id!=='string')throw Error('Missing product profile');
  const profile=furnitureProfile(ir.profile_id);
  if(ir.nominal_geometry?.profile_id!==profile.id||ir.nominal_geometry.schema_version!==profile.geometrySchema)
    throw Error('Product profile and nominal geometry disagree');
  return profile;
}

export function requireSameProfile(profile,ir) {
  if(profileForIR(ir)!==profile)throw Error('Use a new run to change furniture profile');
}

// Save and read use this same pipeline. Python validates the six fields and
// optional plans. Backend metadata stays outside the canonical Product IR.
async function buildCabinet({parameters,name,intent,proposals={},sources={},plans},options) {
  const solved=await cabinet.geometry(parameters,options);
  if(!solved.ok)return {ok:false,error:'CABINET_COMPUTE_BLOCKED',detail:solved.error};
  const contacts=await cabinet.contacts(solved.result.parts,options);
  if(!contacts.ok)return {ok:false,error:'CABINET_CONTACT_CHECK_BLOCKED',detail:contacts.error};
  const declared=Object.fromEntries(cabinet.plans.filter(key=>plans[key]!=null).map(key=>[key,plans[key]]));
  const ir=await runDomain('build_cabinet_ir',{parameters,name,intent,proposals,sources,solved,contacts,...declared},options);
  requireSameProfile(cabinet,ir);
  return {ok:true,ir,backends:{geometry:solved.execution_backend,contacts:contacts.execution_backend}};
}
