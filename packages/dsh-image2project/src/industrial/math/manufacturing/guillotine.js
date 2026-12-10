import {finite,exact,identifier,positive} from '../contracts.js';

function validateStock(s){
 exact(s,["material_id","thickness_mm","u_mm","v_mm","kerf_mm","trim_mm","max_sheets"],"stock");
 identifier(s.material_id,"material_id");positive(s.thickness_mm,"thickness_mm");positive(s.u_mm,"u_mm");positive(s.v_mm,"v_mm");
 finite(s.kerf_mm,"kerf_mm",0,100);exact(s.trim_mm,["uMin","uMax","vMin","vMax"],"trim");
 for(const [k,v] of Object.entries(s.trim_mm))finite(v,k,0,10000);
 if(!Number.isInteger(s.max_sheets)||s.max_sheets<1||s.max_sheets>1000)throw Error("max_sheets invalid");
 const width=s.u_mm-s.trim_mm.uMin-s.trim_mm.uMax,height=s.v_mm-s.trim_mm.vMin-s.trim_mm.vMax;
 if(width<=0||height<=0)throw Error("trim consumes stock");
 return {x:s.trim_mm.uMin,y:s.trim_mm.vMin,w:width,h:height};
}

function validatePieces(pieces,s){
 if(!Array.isArray(pieces)||pieces.length<1||pieces.length>512)throw Error("piece count outside 1..512");
 const ids=new Set();
 for(const p of pieces){exact(p,["id","u_mm","v_mm","thickness_mm","material_id","allow_rotate"],"piece");identifier(p.id,"piece id");if(ids.has(p.id))throw Error("duplicate piece "+p.id);ids.add(p.id);
 positive(p.u_mm,"piece.u_mm");positive(p.v_mm,"piece.v_mm");if(p.material_id!==s.material_id||p.thickness_mm!==s.thickness_mm)throw Error("material/thickness mismatch");if(typeof p.allow_rotate!=="boolean")throw Error("allow_rotate requires explicit boolean");}
}

function guillotinePlan({stock,pieces}){
 const rect=validateStock(stock);validatePieces(pieces,stock);const EPS=1e-7,k=stock.kerf_mm,sheets=[];
 const leaf=r=>({...r,kind:"free"});
 const fit=(available,need)=>Math.abs(available-need)<=EPS||available-need>=k+EPS;
 function split(n,axis,at,first,second){
  const total=axis==="u"?n.w:n.h;
  if(Math.abs(total-at)<=EPS)return first;
  const a={...n,kind:"cut",axis,offset_mm:at,kerf_mm:k,children:[first,second]};return a;
 }
 function place(n,p,w,h,rotated){
   const piece={x:n.x,y:n.y,w,h,kind:"piece",piece_id:p.id,rotated};
   let left=piece;
   if(n.h-h>EPS)left=split({x:n.x,y:n.y,w,h:n.h},"v",h,piece,leaf({x:n.x,y:n.y+h+k,w,h:n.h-h-k}));
   if(n.w-w>EPS)return split({x:n.x,y:n.y,w:n.w,h:n.h},"u",w,left,leaf({x:n.x+w+k,y:n.y,w:n.w-w-k,h:n.h}));
   return left;
 }
 function candidates(n,p,sheet,parent,index,out){
   if(n.kind==="cut"){n.children.forEach((q,i)=>candidates(q,p,sheet,n,i,out));return;}
   if(n.kind!=="free")return;
   for(const rotated of p.allow_rotate&&p.u_mm!==p.v_mm?[false,true]:[false]){
    const w=rotated?p.v_mm:p.u_mm,h=rotated?p.u_mm:p.v_mm;
    if(w<=n.w+EPS&&h<=n.h+EPS&&fit(n.w,w)&&fit(n.h,h))out.push({sheet,parent,index,n,w,h,rotated,score:n.w*n.h-w*h});
   }
 }
 const ordered=[...pieces].sort((a,b)=>b.u_mm*b.v_mm-a.u_mm*a.v_mm||a.id.localeCompare(b.id,"en"));
 for(const p of ordered){
   let opts=[];for(const s of sheets)candidates(s.tree,p,s,null,0,opts);
   if(!opts.length){if(sheets.length>=stock.max_sheets)throw Error("stock limit: "+p.id);const s={sheet_id:sheets.length+1,tree:leaf(rect)};candidates(s.tree,p,s,null,0,opts);if(!opts.length)throw Error("piece cannot fit stock with declared kerf/orientation: "+p.id);sheets.push(s);}
   opts.sort((a,b)=>a.score-b.score||a.sheet.sheet_id-b.sheet.sheet_id||a.n.y-b.n.y||a.n.x-b.n.x||Number(a.rotated)-Number(b.rotated));
   const best=opts[0],node=place(best.n,p,best.w,best.h,best.rotated);if(best.parent)best.parent.children[best.index]=node;else best.sheet.tree=node;
 }
 const report=verifyGuillotine({stock,pieces,sheets});
 if(!report.ok)throw Error("invalid cut plan: "+report.error);
 return {schema_version:"i2p-guillotine/1.0",stock,pieces,sheets,report,authority:"ENGINEERING_DRAFT",production_release:"NONE",note:"Deterministic greedy full-length cuts inside trimmed stock; no optimality guarantee, saw handling/sequence, clamping, safety or machine execution validation."};
}

function verifyGuillotine({stock,pieces,sheets}){
 try{
  const rect=validateStock(stock);validatePieces(pieces,stock);
  if(!Array.isArray(sheets)||sheets.length<1||sheets.length>stock.max_sheets)throw Error("invalid sheet count");
  const EPS=1e-7,near=(a,b)=>typeof a==="number"&&Number.isFinite(a)&&Math.abs(a-b)<=EPS*Math.max(1,Math.abs(b)),expected=new Map(pieces.map(p=>[p.id,p])),found=new Set(),sheetIds=new Set(),visits=new Set();
  let partArea=0,freeArea=0,kerfArea=0,cutCount=0;
  function walk(n,r){
   if(!n||visits.has(n))throw Error("invalid or cyclic cut tree");visits.add(n);
   for(const key of ["x","y","w","h"])if(!near(n[key],r[key]))throw Error("rectangle mismatch "+key);
   if(r.w<=0||r.h<=0)throw Error("nonpositive rectangle");
   if(n.kind==="free"){freeArea+=r.w*r.h;return;}
   if(n.kind==="piece"){const p=expected.get(n.piece_id);if(!p||found.has(p.id)||typeof n.rotated!=="boolean"||(n.rotated&&!p.allow_rotate))throw Error("invalid piece id or rotation");if(!near(r.w,n.rotated?p.v_mm:p.u_mm)||!near(r.h,n.rotated?p.u_mm:p.v_mm))throw Error("piece dimension mismatch");found.add(p.id);partArea+=r.w*r.h;return;}
   if(n.kind!=="cut"||!["u","v"].includes(n.axis)||!near(n.kerf_mm,stock.kerf_mm)||!Array.isArray(n.children)||n.children.length!==2)throw Error("invalid cut");
   const vertical=n.axis==="u",total=vertical?r.w:r.h,a=n.offset_mm,k=stock.kerf_mm;if(typeof a!=="number"||!Number.isFinite(a)||a<=0||total-a-k<=0)throw Error("invalid split");
   cutCount++;kerfArea+=k*(vertical?r.h:r.w);
   walk(n.children[0],vertical?{...r,w:a}:{...r,h:a});
   walk(n.children[1],vertical?{...r,x:r.x+a+k,w:r.w-a-k}:{...r,y:r.y+a+k,h:r.h-a-k});
  }
  for(const s of sheets){if(!Number.isInteger(s.sheet_id)||sheetIds.has(s.sheet_id))throw Error("invalid sheet id");sheetIds.add(s.sheet_id);walk(s.tree,rect);}
  if(found.size!==pieces.length)throw Error("missing piece");
  const usableArea=sheets.length*rect.w*rect.h;
  if(!near(partArea+freeArea+kerfArea,usableArea))throw Error("area conservation failed");
  return {ok:true,sheets:sheets.length,pieces:found.size,cut_count:cutCount,part_area_mm2:partArea,kerf_area_mm2:kerfArea,free_area_mm2:freeArea,trim_area_mm2:sheets.length*stock.u_mm*stock.v_mm-usableArea,utilization:partArea/(sheets.length*stock.u_mm*stock.v_mm),scope:"recursive geometry, exact piece inventory, material, orientation, kerf and area balance only"};
 }catch(e){return {ok:false,error:String(e.message||e)}}
}

export {validateStock,validatePieces,guillotinePlan,verifyGuillotine};
