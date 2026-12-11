// Thin host bridge; Python owns the source contract and parameter precedence.
import {runDomain,domainContracts} from '../python-domain.js';
export const sourceKinds=[...domainContracts.source_kinds];
export const normalizeParameterSources=(sources={},options)=>runDomain('normalize_sources',{sources},options);
export const fillFromSources=(known,sources={},options)=>runDomain('fill_sources',{known,sources},options);
export const parameterSourceRecord=(parameters,sources={},options)=>runDomain('source_record',{parameters,sources},options);
