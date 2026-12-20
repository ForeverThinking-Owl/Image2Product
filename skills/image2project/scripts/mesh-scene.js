const gl=canvas.getContext('webgl',{antialias:true})
if(!gl){canvas.hidden=true;put('hint','WebGL unavailable. Check browser settings.','无法启用 WebGL，请检查浏览器设置。')}
else{
 const program=gl.createProgram()
 for(const [type,source] of [[gl.VERTEX_SHADER,`attribute vec3 p,n; uniform mat3 basis,pose; uniform vec3 center,scale,pivot,shift; uniform vec2 pan; varying float light;
 void main(){vec3 q=basis*(pose*(p-pivot)+pivot+shift-center); gl_Position=vec4(q.xy*scale.xy+pan,-q.z*scale.z,1.);light=.48+.52*max(0.,dot(basis*pose*n,normalize(vec3(-.4,.7,.6))));}`],
 [gl.FRAGMENT_SHADER,`precision mediump float; uniform vec3 tint; varying float light; void main(){gl_FragColor=vec4(tint*light,1.);}`]]){
  const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);gl.attachShader(program,shader)
 }
 gl.linkProgram(program);gl.useProgram(program);gl.enable(gl.DEPTH_TEST)
 const loc=k=>gl.getUniformLocation(program,k)
 const bytes=Uint8Array.from(atob(data.mesh),c=>c.charCodeAt(0))
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,bytes,gl.STATIC_DRAW)
 for(const [name,offset] of [['p',0],['n',12]]){const i=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,offset)}
 let yaw,pitch,zoom,pan,drag
 function draw(){
  const w=canvas.width,h=canvas.height, list=rows.filter(r=>!$('focus').value||r.id===$('focus').value)
  const min=[0,1,2].map(i=>Math.min(...list.map(r=>r.bounds[i]))), max=[0,1,2].map(i=>Math.max(...list.map(r=>r.bounds[i+3])))
  const radius=Math.hypot(...max.map((x,i)=>x-min[i]))/2, s=.94*zoom*Math.min(w,h)/radius
  const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch)
  gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
  gl.uniformMatrix3fv(loc('basis'),false,[a,-b*d,b*c,b,a*d,-a*c,0,c,d])
  gl.uniform3fv(loc('center'),max.map((x,i)=>(x+min[i])/2));gl.uniform3f(loc('scale'),s/w,s/h,.95/radius);gl.uniform2fv(loc('pan'),pan)
  const move=data.motions?.find(m=>m.id===$('motion').value), t=Number($('travel')?.value||0)/100
  const zero=[0,0,0],identity=[1,0,0,0,1,0,0,0,1]
  const delta=move?.delta_mm?.map(v=>v*t)||zero
  let rotation=identity
  if(move?.axis){
   const [x,y,z]=move.axis.map(v=>v/Math.hypot(...move.axis))
   const theta=move.angle_deg*t*Math.PI/180, u=Math.cos(theta), v=Math.sin(theta), q=1-u
   rotation=[u+x*x*q,x*y*q+z*v,x*z*q-y*v,x*y*q-z*v,u+y*y*q,y*z*q+x*v,x*z*q+y*v,y*z*q-x*v,u+z*z*q]
  }
  for(const row of list){
   const active=move?.parts.includes(row.id)
   gl.uniformMatrix3fv(loc('pose'),false,active?rotation:identity)
   gl.uniform3fv(loc('pivot'),active&&move.pivot_mm||zero)
   gl.uniform3fv(loc('shift'),active?delta:zero)
   gl.uniform3fv(loc('tint'),row.tint);gl.drawArrays(gl.TRIANGLES,row.start,row.triangles*3)
  }
 }
 function view(y=.53,p=.34){yaw=y;pitch=p;zoom=1;pan=[0,0];draw()}
 $('front').onclick=()=>view(0,0);$('side').onclick=()=>view(Math.PI/2,0);$('top').onclick=()=>view(0,Math.PI/2)
 if($('motion'))$('motion').onchange=()=>{$('travel').value=0;$('amount').value='0%';draw()}
 if($('travel'))$('travel').oninput=()=>{$('amount').value=$('travel').value+'%';$('focus').value='';draw()}
 $('iso').onclick=()=>view()
 $('reset').onclick=()=>{$('focus').value='';$('motion')?.onchange();view()}
 $('focus').onchange=()=>{$('motion')?.onchange();view(yaw,pitch)}
 canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)}
 canvas.onlostpointercapture=()=>drag=null
 canvas.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag[0],dy=e.clientY-drag[1];drag=[e.clientX,e.clientY]
  if(e.shiftKey){pan[0]+=dx*2/canvas.clientWidth;pan[1]-=dy*2/canvas.clientHeight}else{yaw-=dx*.01;pitch+=dy*.01}draw()}
 canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.1,Math.min(15,zoom*Math.exp(-e.deltaY*.001)));draw()}
 new ResizeObserver(()=>{canvas.width=canvas.clientWidth*devicePixelRatio;canvas.height=canvas.clientHeight*devicePixelRatio;draw()}).observe(canvas)
 view()
}
