// An omitted context preserves historical reference records.
import {runDomain} from '../python-domain.js';
export async function normalizeHostAnnotations(value,binding,info,options){
 if(value===undefined)return null;
 return runDomain('normalize_annotations',{value,binding,info},options);
}
