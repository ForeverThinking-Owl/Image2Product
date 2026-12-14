// Host boundary for archived media, run state verification.
import fs from 'node:fs/promises';
import path from 'node:path';
import {digest,sha,safeDir,readRegular,intents} from './store.js';
import {sniffImage,MAX_IMAGE_BYTES} from '../../image.js';
const maxBytes=64*1024*1024;

// A digest attests to bytes only. The host/user reports what happens at each
// timestamp. Never synthesize a video hash or treat timestamps as measured angles.
export async function shelfMedia(root,references,items,poses,archive) {
  if(!Array.isArray(items)||items.length>32)throw Error('Invalid motion media list');
  if(!items.length)return [];
  const dir=await safeDir(root,path.join(references,'media'));
  const staging=archive?await safeDir(root,path.join(root,'work','external')):null;
  const result=[],seen=new Set();
  let remaining=maxBytes;
  for(const item of items){
    const {kind,filename,sha256,time_s}=item;
    const keys=['kind','sha256',archive?'filename':'bytes',...(kind==='FRAME'?['time_s']:[])];
    if(!digest(sha256)||!Object.keys(item).every(k=>keys.includes(k))||
       (archive&&(typeof filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(filename))))
      throw Error('Invalid motion media binding');
    const file=path.join(dir,sha256);
    const data=await readRegular(root,archive?path.join(staging,filename):file,remaining);
    if(sha(data)!==sha256||(!archive&&data.length!==item.bytes))throw Error('Motion media hash or length mismatch');
    remaining-=data.length;
    if(kind==='FRAME'){
      const info=data.length<=MAX_IMAGE_BYTES?sniffImage(data):null;
      if(!info||!info.width||!info.height||seen.has(time_s)||!poses.some(p=>p.time_s===time_s))
        throw Error('Each frame needs a unique reported pose timestamp and supported raster');
      seen.add(time_s);
    }else if(kind!=='VIDEO'||items.length!==1||!poses.length||data.length<16||
             data.toString('ascii',4,8)!=='ftyp'||data.readUInt32BE(0)<16||data.readUInt32BE(0)>data.length){
      throw Error('Expected one MP4 with reported pose timestamps or timestamped frames');
    }
    if(archive){
      try{await fs.writeFile(file,data,{flag:'wx'})}
      catch(e){if(e.code!=='EEXIST'||sha(await readRegular(root,file,maxBytes))!==sha256)throw e}
    }
    result.push({kind,sha256,bytes:data.length,...(kind==='FRAME'?{time_s}:{})});
  }
  return result;
}
