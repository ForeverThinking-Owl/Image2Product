// Typed transport adapter; all cutting geometry and verification run in C++.
// Material identity, thickness and rotation permission are checked at the boundary.
import {validateStock,validatePieces} from './guillotine.js';
const maxNodes=8192;
const number=v=>{if(typeof v!=='number'||!Number.isFinite(v))throw Error('finite cut-node number required');return v};
const scope='recursive geometry, exact piece inventory, material, orientation, kerf and area balance only';
const note='Deterministic greedy full-length cuts inside trimmed stock; no optimality guarantee, saw handling/sequence, clamping, safety or machine execution validation.';

export function planInput({stock,pieces}){
 validateStock(stock);validatePieces(pieces,stock);
 const order=pieces.map((p,i)=>({id:p.id,i})).sort((a,b)=>a.id.localeCompare(b.id,'en')||a.i-b.i);
 const ranks=new Map(order.map(({i},rank)=>[i,rank]));
 const t=stock.trim_mm;
 return [stock.u_mm,stock.v_mm,stock.kerf_mm,t.uMin,t.uMax,t.vMin,t.vMax,stock.max_sheets,pieces.length,
  ...pieces.flatMap((p,i)=>[p.u_mm,p.v_mm,Number(p.allow_rotate),ranks.get(i)])];
}
export function verifyInput(a){
 const values=planInput(a);
 const {stock,pieces,sheets}=a;
 if(!Array.isArray(sheets)||sheets.length<1||sheets.length>stock.max_sheets)throw Error('invalid sheet count');
 const ids=new Set(),visits=new Set(),indices=new Map(pieces.map((p,i)=>[p.id,i]));
 values.push(sheets.length);
 function walk(n,rows,depth){
  if(!n||typeof n!=='object'||visits.has(n)||visits.size>=maxNodes||depth>1024)throw Error('invalid or oversized cut tree');
  visits.add(n);const r=['x','y','w','h'].map(k=>number(n[k]));
  if(n.kind==='free'){rows.push([...r,0,0,0,0]);return}
  if(n.kind==='piece'){
   if(!indices.has(n.piece_id)||typeof n.rotated!=='boolean')throw Error('invalid piece id or rotation');
   rows.push([...r,1,indices.get(n.piece_id),Number(n.rotated),0]);return;
  }
  if(n.kind!=='cut'||!['u','v'].includes(n.axis)||!Array.isArray(n.children)||n.children.length!==2)throw Error('invalid cut');
  rows.push([...r,2,n.axis==='u'?0:1,number(n.offset_mm),number(n.kerf_mm)]);
  walk(n.children[0],rows,depth+1);walk(n.children[1],rows,depth+1);
 }
 for(const s of sheets){
  if(!s||!Number.isInteger(s.sheet_id)||ids.has(s.sheet_id))throw Error('invalid sheet id');
  ids.add(s.sheet_id);const rows=[];walk(s.tree,rows,0);values.push(rows.length,...rows.flat());
 }
 return values;
}
export function verifyOutput(r){
 if(r.ok!==true||!['sheets','pieces','cut_count'].every(k=>Number.isInteger(r[k])&&r[k]>=0)||!['part_area_mm2','kerf_area_mm2','free_area_mm2','trim_area_mm2','utilization'].every(k=>typeof r[k]==='number'&&Number.isFinite(r[k])&&r[k]>=0)||r.utilization>1+1e-7)throw Error('invalid native nesting report');
 return {...r,scope};
}
export function planOutput(r,a){
 if(!Array.isArray(r.sheets)||r.sheets.length<1||r.sheets.length>a.stock.max_sheets)throw Error('invalid native sheet count');
 let visited=0;
 const sheets=r.sheets.map((rows,i)=>{
  if(!Array.isArray(rows)||!rows.length)throw Error('invalid native cut tree');
  let cursor=0;
  function walk(depth){
   const row=rows[cursor++];
   if(++visited>maxNodes||depth>1024||!Array.isArray(row)||row.length!==8||!row.every(Number.isFinite))throw Error('invalid native cut node');
   const [x,y,w,h,kind,key,value,kerf]=row,rect={x,y,w,h};
   if(kind===0)return {...rect,kind:'free'};
   if(kind===1){
    if(!Number.isInteger(key)||key<0||key>=a.pieces.length||(value!==0&&value!==1))throw Error('invalid native piece');
    return {...rect,kind:'piece',piece_id:a.pieces[key].id,rotated:value===1};
   }
   if(kind!==2||(key!==0&&key!==1))throw Error('invalid native cut');
   return {...rect,kind:'cut',axis:key===0?'u':'v',offset_mm:value,kerf_mm:kerf,children:[walk(depth+1),walk(depth+1)]};
  }
  const tree=walk(0);if(cursor!==rows.length)throw Error('trailing native cut nodes');
  return {sheet_id:i+1,tree};
 });
 const report=verifyOutput(r.report);
 if(report.sheets!==sheets.length||report.pieces!==a.pieces.length)throw Error('native inventory mismatch');
 return {schema_version:'i2p-guillotine/1.0',stock:a.stock,pieces:a.pieces,sheets,report,authority:'ENGINEERING_DRAFT',production_release:'NONE',note};
}
