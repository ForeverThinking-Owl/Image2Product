// Resolve before scaling in the part's local frame. Explicit full-depth through
// holes are also the canonical representation consumed by the solid worker.
export function holeDepth(h,thickness,path){
  const fail=key=>{throw Error('INVALID_HOLE '+path+'.'+key)}
  if(!h||typeof h!=='object'||Array.isArray(h))fail('declaration')
  for(const key of ['depth','depth_mm'])if(Object.hasOwn(h,key)&&(!Number.isFinite(h[key])||h[key]<=0))fail(key)
  if(h.depth!==undefined&&h.depth_mm!==undefined&&h.depth!==h.depth_mm)fail('depth_mm')
  if(Object.hasOwn(h,'through')&&typeof h.through!=='boolean')fail('through')
  if(Object.hasOwn(h,'face')&&!['A','B'].includes(h.face))fail('face')
  const depth=h.depth??h.depth_mm,through=h.through??(depth===undefined)
  if(through?depth!==undefined&&depth!==thickness:!(depth<thickness))fail(h.depth_mm===undefined?'depth':'depth_mm')
  return {through,depth:through?thickness:depth,face:h.face??'A'}
}
