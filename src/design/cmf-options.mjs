import {resolveAnyMaterial,visualFields} from '../engineering/materials.mjs'

export function validateOptions(options,g,intent,scope){
  if(!Array.isArray(options)||!options.length)throw Error('EMPTY_CMF_OPTIONS')
  const checked=options.map(item=>{
    const {part_ids,reason,source,assumptions,preserve,verify,image_sha256,subject,region,method,material_id}=item
    if(!Array.isArray(part_ids)||!part_ids.length||part_ids.some(id=>!Object.hasOwn(g.inputs.parts,id))||
        new Set(part_ids).size!==part_ids.length||[reason,source,assumptions,preserve,verify].some(x=>typeof x!=='string'||!x.trim()))
      throw Error('INVALID_CMF_OPTION')
    if(scope&&part_ids.some(id=>!scope.includes(id)))throw Error('OUTSIDE_SELECTION')
    if(scope&&!['image_estimate','user','catalog','proposal'].includes(source))throw Error('INVALID_CMF_SOURCE')
    if(source==='image_estimate'&&!image_sha256||scope&&source!=='image_estimate'&&image_sha256)throw Error('INVALID_COLOR_SOURCE')
    if(image_sha256&&(!(intent?.media_attachments??[]).some(r=>r.sha256===image_sha256)||
        [subject,region,method].some(x=>typeof x!=='string'||!x.trim())))throw Error('INVALID_COLOR_SOURCE')
    if(material_id!==undefined){
      if(typeof material_id!=='string'||!material_id)throw Error('UNKNOWN_MATERIAL')
      resolveAnyMaterial(material_id)
    }
    const cmf=visualFields(item.cmf)
    if(!material_id&&!Object.keys(cmf).length)throw Error('MISSING_CMF_FIELDS')
    return {part_ids,reason,source,assumptions,preserve,verify,material_id,cmf,
      ...(image_sha256?{image_sha256,subject,region,method}:{}),kind:material_id?'PHYSICAL':'VISUAL'}
  })
  return checked
}
