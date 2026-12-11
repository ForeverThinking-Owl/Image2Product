// Host schema discovery shares the Python planner's packaged rules.
import {runDomain,domainContracts} from '../python-domain.js';
export const planIteration=(args,options)=>runDomain('plan_iteration',args,options);
export const iterationKinds=()=>Object.keys(domainContracts.feedback);
export const iterationStages=()=>[...domainContracts.stages];
