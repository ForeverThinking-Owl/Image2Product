// Planar geometry, not a measurement device.
import {mm,count} from '../units.js';
function scalePlanarRatio(anchorMm,observedPx,anchorPx){
  mm(anchorMm,'anchorMm',0.000001);mm(observedPx,'observedPx',0.000001,1e7);mm(anchorPx,'anchorPx',0.000001,1e7);
  return {value_mm:anchorMm*observedPx/anchorPx,authority:'INFERRED',assumptions:['same plane','perspective corrected','uniform scale'],release:'NONE'};
}

function evenOpenings(spanMm,thicknessMm,dividerCount){
  mm(spanMm,'spanMm',0.000001);mm(thicknessMm,'thicknessMm',0.000001);count(dividerCount,'dividerCount');
  const clear=(spanMm-dividerCount*thicknessMm)/(dividerCount+1);
  if(clear<=0)throw Error('dividers consume available span');
  return clear;
}

function centeredRow(spanMm,pitchMm,number){
  mm(spanMm,'spanMm',0.000001);mm(pitchMm,'pitchMm',0.000001);count(number,'number',1,1000);
  const first=(spanMm-(number-1)*pitchMm)/2;
  if(first<0)throw Error('hole row does not fit span');
  return Array.from({length:number},(_,i)=>first+i*pitchMm);
}
export {scalePlanarRatio,evenOpenings,centeredRow};
