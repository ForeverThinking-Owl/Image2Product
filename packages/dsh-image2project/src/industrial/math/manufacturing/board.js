import {mm} from '../units.js';
function panelBlank(finishedU,finishedV,bands){
  mm(finishedU,'finishedU',0.000001);mm(finishedV,'finishedV',0.000001);
  if(!bands||typeof bands!=='object'||Object.keys(bands).sort().join(',')!=='uMax,uMin,vMax,vMin')throw Error('four explicit additive edge thicknesses required');
  for(const [k,v] of Object.entries(bands))mm(v,k,0,20);
  const u=finishedU-bands.uMin-bands.uMax,v=finishedV-bands.vMin-bands.vMax;
  if(u<=0||v<=0)throw Error('edge bands consume panel');
  return {blank_u_mm:u,blank_v_mm:v,authority:'CALCULATED',assumption:'finished size includes additive bands, no trimming allowance; actual process profile required'};
}
export {panelBlank};
