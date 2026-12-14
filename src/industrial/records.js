// Shared run-file primitives. No product profiles or provider dependencies.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function canonical(v){
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 if(v===undefined||(typeof v==='number'&&!Number.isFinite(v)))throw Error('non-JSON value');
 return JSON.stringify(v);
}
export const bytes=v=>Buffer.from(canonical(v)+'\n','utf8');
function inside(root,file){const r=path.relative(root,file);return !!r&&!r.startsWith('..')&&!path.isAbsolute(r)}
export async function safeDir(root,dir){
 if(!inside(root,dir))throw Error('directory escapes run');
 let current=root;
 for(const name of path.relative(root,dir).split(path.sep)){
  current=path.join(current,name);await fs.mkdir(current).catch(e=>{if(e.code!=='EEXIST')throw e});
  const st=await fs.lstat(current);if(!st.isDirectory()||st.isSymbolicLink())throw Error('unsafe directory '+name);
 }
 return dir;
}
export async function readRegular(root,file,max=64*1024*1024){
 const real=await fs.realpath(file),st=await fs.lstat(file);
 if(!inside(root,real)||!st.isFile()||st.isSymbolicLink()||st.size>max)throw Error('unsafe/oversized file '+path.basename(file));
 return fs.readFile(file);
}
export async function atomic(file,data){
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{await fs.writeFile(tmp,data,{flag:'wx'});await fs.rename(tmp,file)}finally{await fs.rm(tmp,{force:true})}
}
