// Host-provided visual annotations. No vision inference or external image transfer.
import {exact} from '../math/contracts.js';

export function normalizeHostAnnotations(value,binding,info){
 if(value===undefined)return null; // Preserve the historical annotation contract.
 exact(value,['origin','image_sha256','image_width_px','image_height_px','coordinate_space','limitations'],'host annotation context');
 if(!['HOST_MODEL','USER'].includes(value.origin))throw Error('annotation origin must be HOST_MODEL or USER');
 if(value.image_sha256!==binding.image_sha256||value.image_width_px!==info.width||value.image_height_px!==info.height)throw Error('host annotation image identity or raster dimensions mismatch');
 if(value.coordinate_space!=='ORIGINAL_RASTER_PIXELS')throw Error('annotations must use original raster pixel coordinates');
 if(!Array.isArray(value.limitations)||value.limitations.length>32||value.limitations.some(s=>typeof s!=='string'||!s.trim()||s.length>1000))throw Error('invalid annotation limitations');
 return {origin:value.origin,image_sha256:value.image_sha256,image_width_px:value.image_width_px,image_height_px:value.image_height_px,coordinate_space:value.coordinate_space,limitations:[...value.limitations]};
}
