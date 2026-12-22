// Use the renderer's orthographic basis for both visible-point picking and annotations.
function createInspector(buffer,draw,view){
 const picks=[],hidden=new Set(),marks=$('marks'),ctx=marks.getContext('2d')
 const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0), sub=(a,b)=>a.map((x,i)=>x-b[i])
 const fmt=x=>Number(x.toFixed(4)), axis=['x','y','z']
 const live=!!data.revision_sha256&&location.protocol==='http:'&&location.hostname==='127.0.0.1'&&/^\/.*\/[a-f0-9]{32}\/[a-f0-9]{64}\/review\/index.html$/.test(location.pathname)
 let frame,start,normal=null,reverse=1,serial=0,notice='',pending
 function plane(){return normal?[...normal.map(x=>reverse*x),reverse*Number($('offset').value)]:[0,0,0,0]}
 function projectPoint(p){
  const {a,b,c,d,s,w,h,pan,center}=frame,[x,y,z]=sub(p,center)
  return [(w*(1+pan[0])+s*(x*a+y*b))/2,(h*(1-pan[1])-s*(-b*d*x+a*d*y+c*z))/2,b*c*x-a*c*y+d*z]
 }
 function project(state){
  frame=state
  marks.width=state.w;marks.height=state.h
  ctx.scale(devicePixelRatio,devicePixelRatio)
  ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.fillStyle='#083d38';ctx.font='bold 12px system-ui'
  let previous
  for(const [i,hit] of picks.entries()){
   const [x,y]=projectPoint(hit.point).map(n=>n/devicePixelRatio)
   if(previous){
    ctx.beginPath();ctx.moveTo(...previous);ctx.lineTo(x,y)
    ctx.lineWidth=5;ctx.strokeStyle='white';ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle='#096356';ctx.stroke()
   }
   ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.stroke()
   ctx.fillStyle='#fff';ctx.fillText('ABC'[i],x-4,y+4);ctx.fillStyle='#083d38'
   previous=[x,y]
  }
 }
 function pick(e){
  if(!start||e.button!==0||Math.hypot(e.clientX-start[0],e.clientY-start[1])>4)return
  const rect=canvas.getBoundingClientRect(),x=(e.clientX-rect.left)*frame.w/rect.width,y=(e.clientY-rect.top)*frame.h/rect.height
  let best=null
  for(const row of frame.list){
   for(let i=0;i<row.triangles;i++){
    const off=(row.start+3*i)*6
    const pts=[0,6,12].map(k=>[buffer[off+k],buffer[off+k+1],buffer[off+k+2]])
    const [a,b,c]=pts.map(projectPoint)
    const u=sub(b,a),v=sub(c,a),det=u[0]*v[1]-u[1]*v[0]
    if(Math.abs(det)<1e-10)continue
    const p=((x-a[0])*v[1]-(y-a[1])*v[0])/det,q=(u[0]*(y-a[1])-u[1]*(x-a[0]))/det
    if(p<0||q<0||p+q>1)continue
    const z=a[2]+p*u[2]+q*v[2]
    if(best&&z<=best.z)continue
    const weights=[1-(p+q),p,q],point=axis.map((_,j)=>dot(weights,pts.map(pt=>pt[j])))
    if(normal&&reverse*(dot(normal,point)-Number($('offset').value))>1e-7)continue
    best={z,point,mesh:row.id,triangle:i,weights}
   }
  }
  if(!best)return
  if(finishUI?.active()){finishUI.select(best.mesh);return}
  if(picks.length>=Number($('mode').value))picks.length=0
  picks.push(best);changed()
 }
 function measurement(){
  if(picks.length)return {operation:'measure',picks:picks.map(({mesh,triangle,weights})=>({mesh,triangle,weights,revision_sha256:data.revision_sha256}))}
  if(normal)return {operation:'section',normal,offset_mm:Number($('offset').value),...($('focus').value?{mesh:$('focus').value}:{})}
 }
 function update(){
  const parts=[],last=picks.at(-1),key=last?.mesh||$('focus').value,row=rows.find(r=>r.id===key)
  const box=row?.bounds||data.observed.bounds_mm
  $('size').textContent=box.slice(3).map((x,i)=>fmt(x-box[i])).join(' × ')+' mm'
  if(row){
   parts.push(row.id+' · '+fmt(row.surface_mm2)+' mm²')
   if(row.signed_volume_mm3!=null)parts.push((zh?'有向体积 ':'Signed volume ')+fmt(row.signed_volume_mm3)+' mm³')
  }
  if(last){
   parts.push('△ '+last.triangle+' · '+last.point.map(fmt).join(', ')+' mm')
   if(picks.length>1){
    const u=sub(picks[0].point,picks[1].point)
    parts.push(picks.map(h=>rows.find(r=>r.id===h.mesh)?.part||h.mesh).join(' → '))
    parts.push('AB '+fmt(Math.hypot(...u))+' mm')
    if(picks.length===3){
     const v=sub(picks[2].point,picks[1].point),m=Math.hypot(...v)*Math.hypot(...u)
     parts.push('∠ABC '+(m?fmt(Math.acos(Math.max(-1,Math.min(1,dot(u,v)/m)))*180/Math.PI)+'°':'—'))
    }
   }
  }else if(normal)parts.push((zh?'剖面位置 ':'Section ')+fmt(Number($('offset').value))+' mm')
  if(!parts.length)parts.push(zh?'点击表面选择测量点，选择网格查看局部尺寸。':'Click surfaces to measure or isolate a mesh for local dimensions.')
  if(notice)parts.push(notice)
  if(finishUI?.active()){finishUI.update();return}
  $('report').textContent=parts.join('   ·   ')
  if(parent!==window&&location.protocol==='http:')parent.postMessage({
   type:'i2p-part',project:data.project_id,pin:data.revision_sha256,part:row?.part||'',
   size:$('size').textContent
  },location.origin)
  $('isolate').disabled=!last
  $('hide').disabled=!key||hidden.size>=rows.length-1
  $('share').hidden=!live
  $('share').disabled=!measurement()||(!picks.length&&hidden.size>0&&!$('focus').value)
 }
 async function observe(share,token){
  const observation=measurement()
  if(!observation||!live||token!==serial||$('share').disabled)return
  try{
   const url=new URL('../../../'+(share?'share-picks':'observe'),location.href)
   const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({project_id:data.project_id,expected_revision:data.revision,expected_revision_sha256:data.revision_sha256,observation})})
   if(!response.ok)throw Error()
   const {observation:r}=await response.json()
   if(token!==serial)return
   if(share)notice=zh?'Agent 可读取本次选择':'Available to the agent'
   else if(r.operation==='section')notice=(zh?'截线长度 ':'Cut lines ')+fmt(r.line_length_mm)+' mm'
   else notice=(zh?'已复测 ':'Verified pick ')+(r.angle_deg!=null?fmt(r.angle_deg)+'°':r.distance_mm!=null?fmt(r.distance_mm)+' mm':fmt(r.points[0].area_mm2)+' mm²')
  }catch{
   if(token!==serial)return
   notice=zh?'仅本地显示，请切至最新版本重试':'Local view only. Refresh the latest revision.'
  }
  update()
 }
 function changed(clear=false){
  if(clear&&!finishUI?.active())picks.length=0
  notice='';serial++;clearTimeout(pending);update();draw()
  if(!finishUI?.active()&&live&&measurement())pending=setTimeout(()=>observe(false,serial),350)
 }
 function cut(){
  const choice=$('cut').value
  $('vector').hidden=choice!=='custom'
  const dir=axis.map(k=>choice==='custom'?Number($('n'+k).value):Number(choice===k)),norm=Math.hypot(...dir)
  normal=norm?dir.map(x=>x/norm):null
  $('plane').hidden=!normal
  if(normal){
   const box=data.observed.bounds_mm
   const ends=normal.map((n,i)=>[n*box[i],n*box[i+3]])
   const low=ends.reduce((v,p)=>v+Math.min(...p),0),high=ends.reduce((v,p)=>v+Math.max(...p),0)
   $('slide').min=low;$('slide').max=high;$('offset').value=$('slide').value=(low+high)/2
  }
  changed(true)
 }
 $('share').onclick=()=>{clearTimeout(pending);observe(true,++serial)}
 $('slide').oninput=()=>{$('offset').value=$('slide').value;changed(true)}
 $('offset').onchange=()=>{$('slide').value=$('offset').value;$('offset').value=$('slide').value;changed(true)}
 $('cut').onchange=cut
 for(const k of axis)$('n'+k).onchange=cut
 $('flip').onclick=()=>{reverse*=-1;changed(true)}
 $('xray').onchange=draw
 $('back').onclick=()=>view(Math.PI,0);$('left').onclick=()=>view(-Math.PI/2,0);$('bottom').onclick=()=>view(0,-Math.PI/2)
 $('mode').onchange=$('clear').onclick=()=>changed(true)
 $('isolate').onclick=()=>{if(finishUI?.active())return finishUI.isolate();$('focus').value=picks.at(-1).mesh;$('focus').onchange()}
 $('hide').onclick=()=>{
  if(finishUI?.active())return finishUI.hide()
  hidden.add(picks.at(-1)?.mesh||$('focus').value);$('focus').value='';changed(true)
 }
 $('show').onclick=()=>{hidden.clear();$('focus').value='';changed(true)}
 function reset(){hidden.clear();$('focus').value='';$('cut').value='';$('xray').checked=false;reverse=1;cut()}
 update()
 inspector={update,plane,hidden,project,picks,pick,down:e=>{start=[e.clientX,e.clientY]},reset,
  snapshot:()=>({normal,reverse,notice,hidden:[...hidden],values:['focus','mode','cut','slide','offset','nx','ny','nz'].map(id=>[id,$(id).value]),xray:$('xray').checked,min:$('slide').min,max:$('slide').max}),
  restore:s=>{
   normal=s.normal;reverse=s.reverse;notice=s.notice;serial++;clearTimeout(pending)
   hidden.clear();s.hidden.forEach(k=>hidden.add(k))
   $('slide').min=s.min;$('slide').max=s.max
   for(const [id,value]of s.values)$(id).value=value
   $('plane').hidden=!normal;$('vector').hidden=$('cut').value!=='custom';$('xray').checked=s.xray
   update();draw()
  },
  focus:()=>{hidden.delete($('focus').value);changed(true)}}
 return inspector
}
