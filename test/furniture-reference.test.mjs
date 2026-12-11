import test from 'node:test';
import {calculate,rejects} from './math-fixtures.mjs';

const rectifyPlane=a=>calculate('vision.rectify_plane',a);
const fitCabinetReference=a=>calculate('furniture.open_cabinet_reference_fit',{known_parameters:{},...a});

async function fixture(){
 let n=0;const check=(ok,label)=>{if(!ok)throw Error(label);n++};
 const near=(a,b,tol=1e-8)=>Math.abs(a-b)<tol;
 const W=800,H=1200,D=350,T=18,N=3, dims={image_width_px:2000,image_height_px:1600};
 const baseFeatures={open_front:true,rectangular:true,full_height_sides:true,inset_horizontal_panels:true,doors:false,drawers:false,vertical_dividers:false,all_shelves_visible:true,coplanar_front_edges:true,back:'unknown'};
 function observations(p,cam,side=null){
  const x=T/W,y=T/H,g=(H-(N+2)*T)/(N+1)/H;
  const horizontal=v=>[p(x,v),p(1-x,v)];
  const vertical=u=>[p(u,y),p(u,1-y)];
  return {front_quad_px:[p(0,0),p(1,0),p(1,1),p(0,1)],...(side?{right_quad_px:side}:{}),camera:cam,features:{...baseFeatures},inner_edges:{left:vertical(x),right:vertical(1-x),top:horizontal(y),bottom:horizontal(1-y)},shelves:Array.from({length:N},(_,i)=>{const top=(i+1)*(y+g);return {top:horizontal(top),bottom:horizontal(top+y)}})};
 }
 const front=(u,v)=>[300+W*u,150+H*v],unknown=observations(front,{mode:'unknown'});
 let o=(await fitCabinetReference({...dims,observation:unknown,known_parameters:{}}));
 check(o.metric.aspect===null&&!('width_mm'in o.suggestions)&&!('height_mm'in o.suggestions),'no uncalibrated aspect or scale');
 check(o.suggestions.shelf_count===3&&o.rectified_clear_openings.length===4,'visible shelf count');
 check(!('depth_mm'in o.suggestions)&&!('back_mm'in o.suggestions),'no hidden dimensions');
 const par=observations(front,{mode:'front_parallel',reference:'synthetic orthographic photo',square_pixels:true,undistorted:true});
 o=(await fitCabinetReference({...dims,observation:par,known_parameters:{width_mm:800}}));
 check(o.status==='CANDIDATE_NEEDS_CONFIRMATION'&&o.suggestions.height_mm===1200,'one anchor gives height');
 check(o.suggestions.panel_mm===18&&!('width_mm'in o.suggestions),'visible thickness estimate and preserve anchor');
 check(o.provenance.panel_mm.measured===false,'not measurement');
 o=(await fitCabinetReference({...dims,observation:par,known_parameters:{width_mm:800,height_mm:1000,panel_mm:25}}));
 check(o.candidate_parameters.height_mm===1000&&o.candidate_parameters.panel_mm===25&&o.warnings.some(x=>x.field==='height_mm'),'retain changed design target');
 const fx=1100,fy=1050,cx=1000,cy=800,theta=.36,phi=.14;
 // Orthonormal camera axes: x to the right and nearer as x increases;
 // y down; z to the back/right. Visible right face uses shared edge.
 const a=[Math.cos(theta),0,-Math.sin(theta)],b=[Math.sin(theta)*Math.sin(phi),Math.cos(phi),Math.cos(theta)*Math.sin(phi)],c=[Math.sin(theta)*Math.cos(phi),-Math.sin(phi),Math.cos(theta)*Math.cos(phi)],origin=[-480,-650,2500];
 const pin=(x,y,z)=>{const q=origin.map((v,i)=>v+x*a[i]+y*b[i]+z*c[i]);return [cx+fx*q[0]/q[2],cy+fy*q[1]/q[2]]};
 const pp=(u,v)=>pin(u*W,v*H,0);
 const side=[pp(1,0),pin(W,0,D),pin(W,H,D),pp(1,1)];
 const cam={mode:'calibrated',reference:'synthetic calibration',fx,fy,cx,cy,undistorted:true},obs=observations(pp,cam,side);
 o=(await fitCabinetReference({...dims,observation:obs,known_parameters:{height_mm:1200}}));
 check(near(o.metric.aspect,W/H),'calibrated perspective aspect');
 check(near(o.geometry.depth_height_ratio,D/H),'right face depth ratio');
 check(o.suggestions.width_mm===800&&o.suggestions.depth_mm===350&&o.suggestions.panel_mm===18,'one anchor calibrated three axes');
 const rect=(await rectifyPlane({...dims,quad_px:obs.front_quad_px,points_px:[pp(.2,.7)]}));
 check(near(rect.rectified_uv[0][0],.2)&&near(rect.rectified_uv[0][1],.7),'perspective rectification');
 const uncal={...obs,camera:{mode:'unknown'}};
 o=(await fitCabinetReference({...dims,observation:uncal,known_parameters:{height_mm:1200}}));
 check(o.metric.aspect===null&&o.geometry.depth_height_ratio===null,'uncalibrated oblique no metric recovery');
 const bad={...obs,camera:{mode:'front_parallel',reference:'assertion contradicted by quad',undistorted:true,square_pixels:true}};
 check((await fitCabinetReference({...dims,observation:bad})).metric.aspect===null,'reject false front parallel assertion');
 const unequal=JSON.parse(JSON.stringify(par));unequal.shelves[1]={top:[front(T/W,.42),front(1-T/W,.42)],bottom:[front(T/W,.435),front(1-T/W,.435)]};
 check((await fitCabinetReference({...dims,observation:unequal,known_parameters:{width_mm:800}})).status==='UNSUPPORTED_PROFILE','unequal shelf gaps block equal model');
 const doors={...par,features:{...par.features,doors:true}};
 check((await fitCabinetReference({...dims,observation:doors})).status==='UNSUPPORTED_PROFILE','unsupported doors');
 const occluded={...par,features:{...par.features,all_shelves_visible:false}};
 check(!('shelf_count'in (await fitCabinetReference({...dims,observation:occluded})).suggestions),'occlusion count unknown');
 const inset={...par,features:{...par.features,coplanar_front_edges:false}};
 check(!('panel_mm'in (await fitCabinetReference({...dims,observation:inset,known_parameters:{width_mm:800}})).suggestions),'noncoplanar edges not measured');
 check(await rejects(()=>rectifyPlane({...dims,quad_px:[[1,1],[3,3],[5,5],[6,6]],points_px:[]})),'degenerate quad');
 check(await rejects(()=>rectifyPlane({...dims,quad_px:obs.front_quad_px,points_px:[[2000,0]]})),'outside image');
 const dup=JSON.parse(JSON.stringify(par));dup.shelves[1]=dup.shelves[0];
 check(!('shelf_count'in (await fitCabinetReference({...dims,observation:dup})).suggestions),'duplicate annotation rejected');
 const open={...par,features:{...par.features,back:'absent'}};
 check((await fitCabinetReference({...dims,observation:open})).suggestions.back_mm===0,'explicit absent back only');
 check(await rejects(()=>fitCabinetReference({...dims,observation:{...obs,right_quad_px:side.map((x,i)=>i===0?[x[0]+1,x[1]]:x)}})),'side edge mismatch');
 return {passed:n,calibrated_fixture:{width_mm:W,height_mm:H,depth_mm:D,panel_mm:T,shelves:N},ordinary_photo_metric:'NOT_IDENTIFIABLE'};
}

test('projective reference fit synthetic known geometry and rejection cases',async()=>console.log(JSON.stringify(await fixture())));
