// Compatibility entry points; Python owns proposal validation and decisions.
import {runDomain} from '../python-domain.js';
export const normalizeDesignProposals=(proposals={},options)=>runDomain('normalize_proposals',{proposals},options);
export const completeDesignParameters=(known,proposals={},options)=>runDomain('complete_design',{known,proposals},options);
export const designCompletionRecord=(parameters,proposals={},options)=>runDomain('design_record',{parameters,proposals},options);
