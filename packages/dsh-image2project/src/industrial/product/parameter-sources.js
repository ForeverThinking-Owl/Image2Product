// Host-retrieved public specifications are references, not measurements.
// No network, scraping, executable code, or verification of host assertions here.
import {cabinetParameterFields} from '../industries/furniture/parameter-solver.js';
const domains=new Map(cabinetParameterFields().map(([id,,unit,min,max])=>[id,{unit,min,max}]));
export const sourceKinds=['EXACT_MODEL_SPEC','REFERENCE_PRODUCT_SPEC','MATERIAL_OR_COMPONENT_SPEC','ENGINEERING_REFERENCE'];
const string=(v,n,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('invalid '+n);return v.trim()};
export function normalizeParameterSources(sources={}){
 if(!sources||typeof sources!=='object'||Array.isArray(sources))throw Error('parameter_sources must be an object');
 const result={};
 const required=['value','unit','kind','url','title','publisher','locator','accessed_on','applicability'];
 for(const id of Object.keys(sources).sort()){
  const p=sources[id],d=domains.get(id);
  if(!d||!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!required.includes(k))||required.some(k=>!Object.hasOwn(p,k)))throw Error('invalid parameter source: '+id);
  if(typeof p.value!=='number'||!Number.isFinite(p.value)||p.value<d.min||p.value>d.max||(d.unit==='count'&&!Number.isInteger(p.value))||p.unit!==d.unit)throw Error('invalid source value or unit: '+id);
  if(!sourceKinds.includes(p.kind))throw Error('invalid source kind: '+id);
  const url=string(p.url,'source URL',2000),parsed=new URL(url);
  if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password||!parsed.hostname||parsed.hostname==='localhost')throw Error('public HTTP(S) source URL required');
  const date=string(p.accessed_on,'access date',10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('invalid access date');
  result[id]={value:p.value,unit:p.unit,kind:p.kind,url,title:string(p.title,'title',300),publisher:string(p.publisher,'publisher',300),locator:string(p.locator,'page/table/section',300),accessed_on:date,applicability:string(p.applicability,'model match/applicability',1000)};
 }
 return result;
}
export function fillFromSources(known,sources={}){
 if(!known||typeof known!=='object'||Array.isArray(known))throw Error('known parameters must be an object');
 const normalized=normalizeParameterSources(sources),candidate={...known},filled=[],conflicts=[];
 for(const [id,p] of Object.entries(normalized)){
  if(candidate[id]===undefined||candidate[id]===null){candidate[id]=p.value;filled.push(id)}
  else if(candidate[id]!==p.value)conflicts.push({field:id,retained_value:candidate[id],source_value:p.value,reason:'Source reference differs from existing target or photo-derived suggestion; preserve existing input and review applicability.'});
 }
 return {candidate_parameters:candidate,sources:normalized,filled_fields:filled,conflicts,authority:'HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED',production_release:'NONE'};
}
export function parameterSourceRecord(parameters,sources={}){
 const normalized=normalizeParameterSources(sources);
 if(!Object.keys(normalized).length)return null;
 return {authority:'HOST_REPORTED_SOURCE_REFERENCE_NOT_VERIFIED',scope:'NOMINAL_DESIGN_REFERENCE_ONLY',sources:normalized,
 decisions:Object.entries(normalized).map(([id,p])=>({id,source_value:p.value,confirmed_nominal_value:parameters[id],matches_source_value:parameters[id]===p.value})),production_release:'NONE'};
}
