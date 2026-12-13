// Browser delivery adapter only; Python owns the CAD process and engineering validation.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadViewerAssets,buildWebPage,INLINE_MODEL_LIMIT} from '../../../web.js';
import {readRegular,sha} from '../../product/store.js';
const assetsDir=fileURLToPath(new URL('../../../../assets/three/',import.meta.url));
export async function cadViewerHtml({jobDir,rev}){
 const ir=rev.doc.product_ir,model=await readRegular(jobDir,path.join(jobDir,'web','model.glb'));
 if(model.length<20||model.toString('ascii',0,4)!=='glTF'||model.readUInt32LE(4)!==2||model.readUInt32LE(8)!==model.length||model.length>INLINE_MODEL_LIMIT)throw Error('GLB framing or size invalid');
 const assets=await loadViewerAssets(assetsDir);
 const html=buildWebPage({assets,model:{inline:true,base64:model.toString('base64')},sheet:null,materials:[],meta:{title:ir.product.name,runId:rev.doc.run_id,variant:rev.revision.slice(0,12),viewer:assets.version,sha256:sha(model),file:'model.glb',bytes:model.length,mode:'CAD nominal appearance preview',lockedAt:rev.review.reviewed_at,acceptance:rev.review.user_answer,note:ir.profile_id==='rotating_corner_shelf'?'Static 180° shelf preview. Pivot parts are placeholders. No motion, hardware or production approval.':'Nominal cabinet geometry and illustrative colors; no manufacturing or physical acceptance.'}}).replace('Lock time','Parameter review time').replace('Acceptance words','Review statement');
 return html;
}
export async function writeCadViewer({jobDir,rev}){
 const html=await cadViewerHtml({jobDir,rev});
 await fs.writeFile(path.join(jobDir,'web','index.html'),html,{flag:'wx'});
}
