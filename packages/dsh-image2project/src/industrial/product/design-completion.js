// Design proposals are choices for a new design, not observations or measurements.
import {cabinetParameterFields} from '../industries/furniture/parameter-solver.js';
export function normalizeDesignProposals(proposals={}){
 if(!proposals||typeof proposals!=='object'||Array.isArray(proposals))throw Error('design_proposals must be an object');
 const domains=new Map(cabinetParameterFields().map(([id,,unit,min,max])=>[id,{min,max,unit}]));
 const result={};
 for(const id of Object.keys(proposals).sort()){
  const d=domains.get(id),p=proposals[id];
  if(!d||!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='reason,value')throw Error('invalid design proposal: '+id);
  if(typeof p.value!=='number'||!Number.isFinite(p.value)||p.value<d.min||p.value>d.max||(d.unit==='count'&&!Number.isInteger(p.value)))throw Error('invalid nominal design proposal: '+id);
  if(typeof p.reason!=='string'||!p.reason.trim()||p.reason.length>800)throw Error('concise design rationale required: '+id);
  result[id]={value:p.value,reason:p.reason.trim()};
 }
 return result;
}
export function completeDesignParameters(known,proposals={}){
 if(!known||typeof known!=='object'||Array.isArray(known))throw Error('known parameters must be an object');
 const normalized=normalizeDesignProposals(proposals),candidate={...known},filled=[];
 for(const [id,p] of Object.entries(normalized))if(!Object.hasOwn(candidate,id)||candidate[id]===null||candidate[id]===undefined){candidate[id]=p.value;filled.push(id)}
 return {candidate_parameters:candidate,proposals:normalized,filled_fields:filled,authority:'AGENT_DESIGN_PROPOSALS_NOT_OBSERVATIONS',production_release:'NONE'};
}
export function designCompletionRecord(parameters,proposals={}){
 const normalized=normalizeDesignProposals(proposals);
 if(!Object.keys(normalized).length)return null;
 return {scope:'USER_CONFIRMED_NOMINAL_DESIGN_ONLY',authority:'AGENT_PROPOSAL_NOT_MEASUREMENT',proposals:normalized,
  decisions:Object.entries(normalized).map(([id,p])=>({id,proposed_value:p.value,confirmed_nominal_value:parameters[id],matches_proposed_value:parameters[id]===p.value})),production_release:'NONE'};
}
