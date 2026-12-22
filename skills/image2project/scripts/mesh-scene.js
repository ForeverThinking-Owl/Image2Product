const gl=canvas.getContext('webgl',{antialias:true})
if(!gl){canvas.hidden=true;put('hint',...(renderWarning=['WebGL unavailable. Check browser settings.','无法启用 WebGL，请检查浏览器设置。']))}
else renderScene()
function renderScene(){
 function build(material){
  const program=gl.createProgram()
  const vertex=`attribute vec3 p,n; uniform mat3 basis,pose; uniform vec4 plane; uniform vec3 center,scale,pivot,shift; uniform vec2 pan; varying float light; varying highp float clipDist;
  ${material?'uniform vec3 along,across; varying highp vec2 wood; varying float sheen;':''}
  void main(){
   clipDist=dot(p,plane.xyz)-plane.w;
   vec3 q=basis*(pose*(p-pivot)+pivot+shift-center),N=basis*pose*n;
   gl_Position=vec4(q.xy*scale.xy+pan,-q.z*scale.z,1.);
   light=.48+.52*max(0.,dot(N,normalize(vec3(-.4,.7,.6))));
   ${material?'wood=vec2(dot(p,along),dot(p,across));sheen=.2+.8*abs(dot(N,normalize(vec3(-.24,.34,.91))));':''}
  }`
  const fragment=`precision mediump float; uniform vec3 tint; uniform float opacity; varying float light; varying highp float clipDist;
  ${material?'varying highp vec2 wood; varying float sheen; uniform float kind,gloss;':''}
  void main(){
   if(clipDist>0.)discard;
   vec3 color=tint*light;
   ${material?`if(kind>0.){
    if(kind==2.||kind==3.){
     highp float t=wood.y*(kind==2.?.64:.41)+sin(wood.x*.026)+1.6*sin(wood.y*.042+wood.x*.006);
     color*=.96+.09*sin(t)+.045*sin(3.2*t)+.055*sin(.26*t);
    }
    if(kind==4.)color*=.76+.48*sheen;
    color+=vec3((kind==4.?.22:.025)+gloss*.26)*(.12+.88*pow(sheen,5.+gloss*6.));
   }`:''}
   gl_FragColor=vec4(color,opacity);
  }`
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
   const shader=gl.createShader(type)
   gl.shaderSource(shader,source);gl.compileShader(shader);gl.attachShader(program,shader);gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(gl.getProgramParameter(program,gl.LINK_STATUS))return program
  gl.deleteProgram(program)
 }
 const materialProgram=typeof createAppearance==='function'&&build(true)
 const program=materialProgram||build(false)
 if(!program){put('hint',...(renderWarning=['Renderer unavailable','无法启用渲染器']));return}
 gl.useProgram(program);gl.enable(gl.DEPTH_TEST)
 const loc=k=>gl.getUniformLocation(program,k)
 const bytes=Uint8Array.from(atob(data.mesh),c=>c.charCodeAt(0))
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,bytes,gl.STATIC_DRAW)
 for(const [name,offset] of [['p',0],['n',12]]){const i=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,offset)}
 let yaw,pitch,zoom,pan,drag,sharedBox
 const inspect=typeof createInspector==='function'?createInspector(new Float32Array(bytes.buffer),draw,view):null
 const appearance=materialProgram&&inspect?createAppearance(inspect,draw):null
 if(inspect&&!materialProgram)put('hint',...(renderWarning=['Appearance unavailable. Original shading only.','外观着色不可用，已回退到原着色。']))
 // A comparison uses one exported frame, with synchronized projection and camera.
 if(inspect&&parent!==window)window.addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==location.origin)return
  const m=event.data
  if(m?.project!==data.project_id||m?.pin!==data.revision_sha256)return
  if(m?.type==='i2p-frame'){
   if(m.box!==null&&!(Array.isArray(m.box)&&m.box.length===6&&m.box.every(Number.isFinite)))return
   sharedBox=m.box
   view()
  }else if(sharedBox&&m?.type==='i2p-camera'&&Array.isArray(m.camera)&&m.camera.length===5&&m.camera.every(Number.isFinite)){
   const [y,p,z,x,v]=m.camera
   yaw=y;pitch=p;zoom=z;pan=[x,v];draw()
  }
 })
 function camera(){
  draw()
  if(sharedBox)parent.postMessage({type:'i2p-camera',project:data.project_id,pin:data.revision_sha256,camera:[yaw,pitch,zoom,...pan]},location.origin)
 }
 function draw(){
  const split=appearance?.split(),w=split?Math.floor(canvas.width/2):canvas.width,h=canvas.height
  const list=rows.filter(r=>(appearance?.active()||!$('focus').value||r.id===$('focus').value)&&!inspect?.hidden.has(r.id))
  if(!list.length)return
  const min=sharedBox?sharedBox.slice(0,3):[0,1,2].map(i=>Math.min(...list.map(r=>r.bounds[i]))), max=sharedBox?sharedBox.slice(3):[0,1,2].map(i=>Math.max(...list.map(r=>r.bounds[i+3])))
  const span=max.map((x,i)=>x-min[i]),radius=Math.hypot(...span)/2
  const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch)
  const [x,y,z]=span,width=Math.abs(a)*x+Math.abs(b)*y,height=Math.abs(b*d)*x+Math.abs(a*d)*y+Math.abs(c)*z
  const fit=inspect?1.8*Math.min(w/width,h/height):.94*Math.min(w,h)/radius
  const s=zoom*fit
  inspect?.project({a,b,c,d,s,w,h,pan,list,center:max.map((x,i)=>(x+min[i])/2)})
  gl.uniform4fv(loc('plane'),inspect?.plane()||[0,0,0,0])
  const transparent=inspect&&$('xray').checked
  gl.uniform1f(loc('opacity'),transparent ? .29 : 1)
  if(transparent){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.DEPTH_TEST)}
  else{gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST)}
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
  for(const original of split?[true,false]:[appearance?.original()]){
   gl.viewport(split&&!original?w:0,0,w,h)
   for(const row of list){
   const active=move?.parts.includes(row.id)
   gl.uniformMatrix3fv(loc('pose'),false,active?rotation:identity)
   gl.uniform3fv(loc('pivot'),active&&move.pivot_mm||zero)
   gl.uniform3fv(loc('shift'),active?delta:zero)
   const style=!original&&appearance?.style(row)
   if(materialProgram){
    gl.uniform1f(loc('kind'),style?['solid','oak','walnut','metal'].indexOf(style.kind)+1:0)
    if(style){
     const axes=data.frames?.[row.part]?.axes||[[1,0,0],[0,1,0]]
     gl.uniform3fv(loc('along'),axes[style.grain?1:0])
     gl.uniform3fv(loc('across'),axes[style.grain?0:1])
     gl.uniform1f(loc('gloss'),['matte','satin','gloss'].indexOf(style.gloss))
    }
   }
   gl.uniform3fv(loc('tint'),style?style.hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255):row.tint);gl.drawArrays(gl.TRIANGLES,row.start,row.triangles*3)
   if(inspect&&!appearance?.active()){
    gl.depthFunc(gl.LEQUAL);gl.uniform3f(loc('tint'),1,.42,.08)
    for(const hit of inspect.picks)if(hit.mesh===row.id)gl.drawArrays(gl.TRIANGLES,row.start+hit.triangle*3,3)
    gl.depthFunc(gl.LESS)
   }
  }
 }
 }
 function view(y=.53,p=.34){yaw=y;pitch=p;zoom=1;pan=[0,0];camera()}
 $('front').onclick=()=>view(0,0);$('side').onclick=()=>view(Math.PI/2,0);$('top').onclick=()=>view(0,Math.PI/2)
 if($('motion'))$('motion').onchange=()=>{$('travel').value=0;$('amount').value='0%';draw()}
 if($('travel'))$('travel').oninput=()=>{$('amount').value=$('travel').value+'%';$('focus').value='';draw()}
 $('iso').onclick=()=>view()
 $('reset').onclick=()=>{inspect?.reset();$('focus').value='';$('motion')?.onchange();view()}
 $('focus').onchange=()=>{inspect?.focus();$('motion')?.onchange();view(yaw,pitch)}
 canvas.onpointerdown=e=>{inspect?.down(e);drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)}
 canvas.onpointerup=e=>inspect?.pick(e)
 canvas.onlostpointercapture=()=>drag=null
 canvas.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag[0],dy=e.clientY-drag[1];drag=[e.clientX,e.clientY]
  if(e.shiftKey){pan[0]+=dx*2/canvas.clientWidth;pan[1]-=dy*2/canvas.clientHeight}else{yaw-=dx*.01;pitch+=dy*.01}camera()}
 canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.1,Math.min(15,zoom*Math.exp(-e.deltaY*.001)));camera()}
 new ResizeObserver(()=>{canvas.width=canvas.clientWidth*devicePixelRatio;canvas.height=canvas.clientHeight*devicePixelRatio;draw()}).observe(canvas)
 view()
}
