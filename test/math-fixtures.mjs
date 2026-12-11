// Shared test helper for the explicit Python standard-library route.
import {executeStandardAlgorithm} from '../packages/dsh-image2project/src/industrial/math/native-execution.js';
export async function calculate(id,inputs){const r=await executeStandardAlgorithm(id,inputs);if(!r.ok)throw Error(r.error);return r.result}
export async function rejects(fn){try{await fn();return false}catch{return true}}
