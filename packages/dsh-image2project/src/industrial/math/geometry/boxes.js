import {finite,exact,identifier,positive} from '../contracts.js';

function orthographicBox({origin_mm,size_mm}){
 exact(origin_mm,["x","y","z"],"origin");exact(size_mm,["x","y","z"],"size");
 for(const k of ["x","y","z"]){finite(origin_mm[k],k,-100000,100000);positive(size_mm[k],k)}
 const face=(u,v)=>({u_mm:origin_mm[u],v_mm:origin_mm[v],width_mm:size_mm[u],height_mm:size_mm[v]});
 return {front:face("x","z"),right:face("y","z"),top:face("x","y"),authority:"CALCULATED",note:"Axis-aligned orthographic projected bounds, not hidden-line removal or a released drawing."};
}

function contactRectangles({parts}){
 if(!Array.isArray(parts)||parts.length<1||parts.length>512)throw Error("invalid part array");
 const ids=new Set(),axes=["x","y","z"];
 for(const p of parts){identifier(p.id,"part id");if(ids.has(p.id))throw Error("duplicate part id");ids.add(p.id);orthographicBox(p)}
 const contacts=[],EPS=1e-7;
 for(let i=0;i<parts.length;i++)for(let k=i+1;k<parts.length;k++){
   const a=parts[i],b=parts[k];
   const spans=axes.map(axis=>{const low=Math.max(a.origin_mm[axis],b.origin_mm[axis]),high=Math.min(a.origin_mm[axis]+a.size_mm[axis],b.origin_mm[axis]+b.size_mm[axis]);return {axis,low,high,length:high-low}});
   if(spans.every(s=>s.length>EPS))throw Error("interfering parts "+a.id+" / "+b.id);
   const flat=spans.filter(s=>Math.abs(s.length)<=EPS),open=spans.filter(s=>s.length>EPS);
   if(flat.length===1&&open.length===2)contacts.push({from:a.id,to:b.id,normal_axis:flat[0].axis,coordinate_mm:(flat[0].low+flat[0].high)/2,area_mm2:open[0].length*open[1].length,face_bounds:open.map(s=>({axis:s.axis,min_mm:s.low,max_mm:s.high}))});
 }
 return {contacts,authority:"CALCULATED",note:"Nominal contact surfaces only. No fastener design, physical contact or load rating is established."};
}

export {orthographicBox,contactRectangles};
