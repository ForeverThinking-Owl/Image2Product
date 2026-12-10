// Perspective geometry. All pixel coordinates refer to the archived image's pixel raster.

function imageSize(w,h){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w>100000||h>100000)throw Error('invalid image dimensions (16..100000 px)');
 return [w,h];
}

function point(p,w,h){
 if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<0||p[0]>w-1||p[1]<0||p[1]>h-1)throw Error('point outside original image pixel coordinates');
 return p;
}

function solveLinear(A,b){
 const m=A.map((r,i)=>[...r,b[i]]),n=b.length;
 for(let j=0;j<n;j++){
  let p=j;for(let i=j+1;i<n;i++)if(Math.abs(m[i][j])>Math.abs(m[p][j]))p=i;
  if(Math.abs(m[p][j])<1e-11)throw Error('degenerate homography');
  [m[p],m[j]]=[m[j],m[p]];
  const q=m[j][j];for(let k=j;k<=n;k++)m[j][k]/=q;
  for(let i=0;i<n;i++)if(i!==j){const q=m[i][j];for(let k=j;k<=n;k++)m[i][k]-=q*m[j][k]}
 }
 return m.map(r=>r[n]);
}

function invert3(m){
 const [a,b,c,d,e,f,g,h,i]=m;
 const cof=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d];
 const det=a*cof[0]+b*cof[3]+c*cof[6];
 if(!Number.isFinite(det)||Math.abs(det)<1e-10)throw Error('singular homography');
 return cof.map(x=>x/det);
}

function project(m,[x,y]){
 const z=m[6]*x+m[7]*y+m[8];
 if(!Number.isFinite(z)||Math.abs(z)<1e-10)throw Error('point at projective infinity');
 const v=[(m[0]*x+m[1]*y+m[2])/z,(m[3]*x+m[4]*y+m[5])/z];
 if(!v.every(Number.isFinite))throw Error('nonfinite projective coordinate');
 return v;
}

function rectifier({image_width_px:w,image_height_px:h,quad_px:q}){
 imageSize(w,h);
 if(!Array.isArray(q)||q.length!==4)throw Error('four ordered corners TL,TR,BR,BL required');
 q=q.map(p=>point(p,w,h));
 const xs=q.map(p=>p[0]),ys=q.map(p=>p[1]),cx=xs.reduce((a,b)=>a+b,0)/4,cy=ys.reduce((a,b)=>a+b,0)/4;
 const scale=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
 if(scale<8)throw Error('front face too small');
 const normalized=q.map(([x,y])=>[(x-cx)/scale,(y-cy)/scale]);
 for(let k=0;k<4;k++){
  const a=normalized[k],b=normalized[(k+1)%4],c=normalized[(k+2)%4];
  const cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
  if(cross<=1e-5||Math.hypot(b[0]-a[0],b[1]-a[1])*scale<8)throw Error('corners must form a sufficiently large, convex clockwise quadrilateral');
 }
 const corners=[[0,0],[1,0],[1,1],[0,1]],A=[],b=[];
 for(let k=0;k<4;k++){
  const [u,v]=corners[k],[x,y]=normalized[k];
  A.push([u,v,1,0,0,0,-x*u,-x*v],[0,0,0,u,v,1,-y*u,-y*v]);b.push(x,y);
 }
 const H=[...solveLinear(A,b),1],inv=invert3(H);
 if(corners.some(([u,v])=>H[6]*u+H[7]*v+1<=1e-5))throw Error('unstable face crossing camera horizon');
 const pixels=[scale*H[0]+cx*H[6],scale*H[1]+cx*H[7],scale*H[2]+cx,scale*H[3]+cy*H[6],scale*H[4]+cy*H[7],scale*H[5]+cy,H[6],H[7],1];
 const toUnit=p=>project(inv,[(point(p,w,h)[0]-cx)/scale,(p[1]-cy)/scale]);
 const toImage=p=>project(pixels,p);
 const corner_error_px=Math.max(...corners.map((p,i)=>Math.hypot(...toImage(p).map((v,k)=>v-q[i][k]))));
 if(corner_error_px>1e-5*scale)throw Error('homography corner mapping failed');
 return {toUnit,toImage,matrix_px:pixels,corner_error_px};
}

function rectifyPlane({image_width_px,image_height_px,quad_px,points_px}){
 if(!Array.isArray(points_px)||points_px.length>1024)throw Error('points_px must be an array of at most 1024 points');
 const r=rectifier({image_width_px,image_height_px,quad_px});
 return {rectified_uv:points_px.map(r.toUnit),unit_to_image_matrix:r.matrix_px,corner_mapping_error_px:r.corner_error_px,authority:'PROJECTIVE_COORDINATES_ONLY',note:'Maps an annotated plane to unit coordinates. Four-corner residual is a numerical check, not measurement accuracy. No metric aspect or physical scale is implied.'};
}

function cameraColumns(H,camera){
 const {fx,fy,cx,cy}=camera;
 const u=[(H[0]-cx*H[6])/fx,(H[3]-cy*H[6])/fy,H[6]],v=[(H[1]-cx*H[7])/fx,(H[4]-cy*H[7])/fy,H[7]];
 const nu=Math.hypot(...u),nv=Math.hypot(...v);
 if(nu<=1e-10||nv<=1e-10||!Number.isFinite(nu/nv))throw Error('degenerate calibrated axes');
 const a=u.map(x=>x/nu),b=v.map(x=>x/nv),dot=a.reduce((s,x,i)=>s+x*b[i],0);
 return {aspect:nu/nv,u:a,v:b,axis_dot:dot};
}

function fitMetricAspect(quad,rect,camera,w,h){
 if(!camera||camera.mode==='unknown')return {method:'NONE',aspect:null,reason:'Ordinary perspective view: unknown metric aspect.'};
 if(!['front_parallel','calibrated'].includes(camera.mode)||typeof camera.reference!=='string'||!camera.reference.trim()||camera.reference.length>1000)throw Error('camera mode requires explicit evidence reference');
 if(camera.mode==='calibrated'){
  if(camera.undistorted!==true||!['fx','fy','cx','cy'].every(k=>typeof camera[k]==='number'&&Number.isFinite(camera[k]))||camera.fx<=0||camera.fy<=0||camera.fx>1e7||camera.fy>1e7||Math.abs(camera.cx)>10*w||Math.abs(camera.cy)>10*h)throw Error('calibrated mode requires undistorted pixel coordinates and valid zero-skew intrinsics');
  const m=cameraColumns(rect.matrix_px,camera);
  if(Math.abs(m.axis_dot)>.05)return {method:'REJECTED_CALIBRATION_FIT',aspect:null,orthogonality_residual:Math.abs(m.axis_dot),reason:'Calibrated face axes are not sufficiently orthogonal for a rectangular front.'};
  return {method:'CALIBRATED_RECTANGLE',aspect:m.aspect,orthogonality_residual:Math.abs(m.axis_dot),axes:{u:m.u,v:m.v},authority:'ESTIMATED',reference:camera.reference};
 }
 if(camera.square_pixels!==true||camera.undistorted!==true)throw Error('front_parallel mode requires explicitly confirmed square pixels and negligible/corrected distortion');
 const es=quad.map((p,i)=>[quad[(i+1)%4][0]-p[0],quad[(i+1)%4][1]-p[1]]);
 const lens=es.map(e=>Math.hypot(...e)),units=es.map((e,i)=>e.map(x=>x/lens[i]));
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
 const lenResidual=Math.max(Math.abs(lens[0]-lens[2])/Math.max(lens[0],lens[2]),Math.abs(lens[1]-lens[3])/Math.max(lens[1],lens[3]));
 const angleResidual=Math.max(...units.map((a,i)=>Math.abs(dot(a,units[(i+1)%4]))),Math.abs(units[0][0]+units[2][0]),Math.abs(units[0][1]+units[2][1]),Math.abs(units[1][0]+units[3][0]),Math.abs(units[1][1]+units[3][1]));
 if(lenResidual>.025||angleResidual>.04)return {method:'REJECTED_FRONT_PARALLEL_FIT',aspect:null,length_residual:lenResidual,angle_residual:angleResidual,reason:'Annotated face does not fit the asserted front-parallel view.'};
 return {method:'ASSERTED_FRONT_PARALLEL',aspect:(lens[0]+lens[2])/(lens[1]+lens[3]),length_residual:lenResidual,angle_residual:angleResidual,authority:'ESTIMATED',reference:camera.reference};
}

export {imageSize,rectifier,rectifyPlane,cameraColumns,fitMetricAspect};
