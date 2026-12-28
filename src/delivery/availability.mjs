import {createRequire} from 'node:module'
import pkg from '../../package.json' with {type:'json'}
const require=createRequire(import.meta.url)
function available(key){
  try{require.resolve(key);return true}catch{return false}
}
export const occt=available('replicad-opencascadejs')
export const optional=Object.fromEntries(Object.keys(pkg.optionalDependencies).map(k=>[k,available(k)]))
export const formats=occt?['step','stl','glb','3mf',...Object.values(optional).every(Boolean)?['pdf']:[]]:[]
