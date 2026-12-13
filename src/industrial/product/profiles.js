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

const profiles = new Map([[cabinet.id,cabinet]]);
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
