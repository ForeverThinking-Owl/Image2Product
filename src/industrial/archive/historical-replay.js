// Rebuild archived revisions for comparison only. No new profile selection or save.
import {runDomain} from '../python-domain.js';
import {executePreferredAlgorithm} from '../math/native-execution.js';

const cabinet = Object.freeze({
  id: 'frameless_open_equal_shelves',
  geometrySchema: 'i2p-furniture-cabinet/1.0',
  plans: Object.freeze(['material_plan','joinery_plan','tolerance_plan','gdt_plan','surface_plan','bore_plan']),
  referenceAlgorithm: 'furniture.open_cabinet_reference_fit',
  geometry: (parameters,options) => executePreferredAlgorithm('furniture.open_cabinet',parameters,options),
  contacts: (parts,options) => executePreferredAlgorithm('geometry.face_contacts',{parts},options),
  build: buildCabinet
});

export const shelf = Object.freeze({
  id:'rotating_corner_shelf',
  geometrySchema:'i2p-rotating-corner-shelf/1.0',
  referenceAlgorithm:'i2p_domain.rotating_shelf_reference',
  geometry:(parameters,options)=>executePreferredAlgorithm('furniture.rotating_corner_shelf',{parameters},options),
  build:buildShelf
});

async function buildShelf({parameters,name,intent,proposals={},sources={},motion_intent},options) {
  const solved=await shelf.geometry(parameters,options);
  if(!solved.ok)return {ok:false,error:'ROTATING_SHELF_COMPUTE_BLOCKED',detail:solved.error};
  const ir=await runDomain('build_rotating_shelf_ir',{parameters,name,intent,proposals,sources,solved,motion_intent},options);
  requireSameProfile(shelf,ir);
  return {ok:true,ir,backends:{geometry:solved.execution_backend}};
}

export function profileForIR(ir) {
  if(typeof ir?.profile_id!=='string')throw Error('Missing product profile');
  const profile=ir.profile_id===cabinet.id?cabinet:ir.profile_id===shelf.id?shelf:null;
  if(!profile)throw Error('Unknown archived revision');
  if(ir.nominal_geometry?.profile_id!==profile.id||ir.nominal_geometry.schema_version!==profile.geometrySchema)
    throw Error('Product profile and nominal geometry disagree');
  return profile;
}

export function requireSameProfile(profile,ir) {
  if(profileForIR(ir)!==profile)throw Error('Use a new run to change furniture profile');
}

// Archived revision replay. Python validates the six fields and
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
