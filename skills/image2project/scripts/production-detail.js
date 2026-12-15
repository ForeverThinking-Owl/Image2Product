// Build each face around its openings. Keep the rims, side walls and blind floors in the same world frame.
function panelSolid(T,p,origin,size,features){
  const axes='xyz',V=T.Vector3,unit=k=>new V().setComponent(axes.indexOf(k),1)
  const faces={},cavities=[],triangles=[]
  const vertex=(d,x,y,z)=>d.base.clone().addScaledVector(d.u,x).addScaledVector(d.v,y).addScaledVector(d.n,z)
  function cap(rim,holes,u,v,normal){
    const plane=r=>r.map(pt=>new T.Vector2(pt.dot(u),pt.dot(v)))
    const all=rim.concat(...holes)
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(plane(rim),holes.map(plane))){
      tri(all[a],all[b],all[c],normal)
    }
  }
  function tri(a,b,c,normal){
    const cross=b.clone().sub(a).cross(c.clone().sub(a))
    if(cross.dot(normal)<0)triangles.push(a,c,b)
    else triangles.push(a,b,c)
  }
  for(const k of axes){
    const [a,b]=[...axes].filter(i=>i!==k)
    for(const sign of [-1,1]){
      const start=origin.clone()
      if(sign>0)start[k]+=size[k]
      const du=unit(a).multiplyScalar(size[a]),dv=unit(b).multiplyScalar(size[b])
      const rim=[start,start.clone().add(du),start.clone().add(du).add(dv),start.clone().add(dv)]
      faces[k+sign]={rim,u:unit(a),v:unit(b),normal:unit(k).multiplyScalar(sign),holes:[]}
    }
  }
  for(const c of features){
    if(c.review_only)continue
    const k=c.direction[1],sign=c.direction[0]==='+'?1:-1
    const base=new V(c.entry.x,c.entry.y,c.entry.z)
    const [a,b]=[...c.plane].map(x=>p.axes['uvn'.indexOf(x)])
    const slot=c.kind==='SLOT',w=slot?c.size[0]:c.diameter_mm,h=slot?c.size[1]:c.diameter_mm
    if(slot){base[a]+=w/2;base[b]+=h/2}
    const d={base,u:unit(a),v:unit(b),n:unit(k).multiplyScalar(sign),c}
    const half=[slot?w/2:(c.head||w)/2,slot?h/2:(c.head||h)/2]
    // An open-edge notch cannot be represented as a closed pocket.
    if([a,b].some((axis,i)=>base[axis]-half[i]<=origin[axis]+1e-8||base[axis]+half[i]>=origin[axis]+size[axis]-1e-8))continue
    function ring(z,r){
      const out=[]
      for(let i=0;i<4;i++){
        const x=slot?(i===0||i===3?1:-1)*(w/2-r):0,y=slot?(i<2?1:-1)*(h/2-r):0
        for(let j=0;j<(slot?17:16);j++){
          const angle=Math.PI/2*(i+j/16)
          out.push(vertex(d,x+r*Math.cos(angle),y+r*Math.sin(angle),z))
        }
      }
      return out
    }
    const radius=slot?c.radius:c.diameter_mm/2
    const top=ring(0,c.head?c.head/2:radius),bottom=ring(c.depth_mm,radius)
    const layers=[top]
    if(c.chain.cone_mm)layers.push(ring(c.chain.cone_mm,radius))
    layers.push(bottom)
    const entry=faces[k+(-sign)],exit=faces[k+sign]
    entry.holes.push({c,rim:top,layers})
    if(c.chain.through)exit.holes.push({c,rim:bottom,layers:[...layers].reverse()})
    else cap(bottom,[],d.u,d.v,entry.normal)
    for(let i=0;i<layers.length-1;i++){
      const r=layers[i],s=layers[i+1]
      for(let j=0;j<r.length;j++){
        const next=(j+1)%r.length,inside=base.clone().sub(r[j])
        inside[k]=0
        tri(r[j],r[next],s[next],inside)
        tri(r[j],s[next],s[j],inside)
      }
    }
    cavities.push({c,layers})
  }
  for(const f of Object.values(faces))cap(f.rim,f.holes.map(h=>h.rim),f.u,f.v,f.normal)
  const coordinates=[]
  for(const pt of triangles)for(const k of axes)coordinates.push((pt[k]-origin[k])/size[k]-.5)
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(coordinates,3))
  geometry.computeVertexNormals()
  return {geometry,faces,cavities}
}

function solidFace(face,shift,project,color,stroke,sign){
  const path=ring=>'M'+ring.map(point=>project(point.clone().add(shift))).join(' L')+' Z'
  let detail='',outline=path(face.rim)
  for(const {c,rim,layers} of face.holes){
    const id='opening'+c.step+(sign>0?'p':'m')
    const hole=path(rim)
    outline+=hole
    detail+='<clipPath id="'+id+'"><path d="'+hole+'"/></clipPath><g data-bore="'+c.step+'" clip-path="url(#'+id+')">'
    for(let j=0;j<layers.length;j++){
      const fill=j===layers.length-1?(c.chain.through?'#eaf1f1':'#9b6540'):j===0?'#553e31':'#382e2b'
      detail+='<path d="'+path(layers[j])+'" fill="'+fill+'"/>'
    }
    detail+='</g><path d="'+hole+'" fill="none" stroke="#50382b" stroke-width=".95"/>'
  }
  return '<path fill="'+color+'" fill-rule="evenodd" d="'+outline+'" '+stroke+'/>'+detail
}

// Orthographic section of the active machining feature, using the nominal plane through its center.
function cutSection(m,c,ratio,showPin,{num,t,text,line,badge,esc},insertion=null){
  const h=m.connections.find(x=>x.id===c.connector)
  const d=c.depth_mm,thick=c.chain.thickness_mm,slot=c.kind==='SLOT'
  const width=slot?Math.min(...c.size):c.diameter_mm,span=slot?Math.max(...c.size):c.diameter_mm
  const axis=slot?c.plane[c.size[0]>=c.size[1]?0:1].toUpperCase():c.plane[1].toUpperCase()
  const lateral=ratio*span/2
  const side=slot?Math.max(0,Math.abs(lateral)-span/2+c.radius):0
  const half=slot?width/2-c.radius+Math.sqrt(Math.max(0,c.radius**2-side**2)):Math.sqrt(Math.max(0,(width/2)**2-lateral**2))
  const mouth=c.head?Math.sqrt(Math.max(0,(c.head/2)**2-lateral**2)):half
  const cone=c.chain.cone_mm||0
  const hasPin=!!(showPin&&h&&h.method!=='HINGE')
  const sign=c.direction[0]==='+'?1:-1
  let begin=hasPin?(h.start_mm[h.axis]-c.entry[h.axis])*sign:0
  let end=hasPin?begin+h.sign*sign*h.length_mm:0
  const pinR=hasPin?Math.sqrt(Math.max(0,(h.diameter_mm/2)**2-lateral**2)):0
  const shank=hasPin&&pinR>1e-8
  const seated=Math.max(begin,end,0)
  const near=insertion===null?Math.min(begin,end,0):-h.length_mm,far=Math.max(begin,end,thick)
  if(insertion!==null){
    const shift=seated*(1-insertion)
    begin-=shift;end-=shift
  }
  // Crop long edge panels explicitly. The section still reports the entire depth chain.
  const edge=Math.min(far,Math.max(d*1.65,d+12,end,begin))
  const scale=Math.min((slot?224:532)/(edge-near),150/Math.max(width,c.head||0))
  const center=slot?188:360
  const X=x=>+(center+(x-(near+edge)/2)*scale).toFixed(2),Y=y=>+(243-y*scale).toFixed(2)
  const at=(x,y)=>[X(x),Y(y)]
  const upper=135,lower=351,wall=X(Math.min(edge,thick))
  const ticks=(left,right,y,caption,color='#08786e')=>{
    const a=X(left),b=X(right)
    return line([a,y],[b,y],color)+line([a,y-6],[a,y+6],color)+line([b,y-6],[b,y+6],color)+
      text([(a+b)/2,y-16],caption)
  }
  let svg='<defs><pattern id="stockHatch" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#ffdfae"/><path d="M0 12L12 0" stroke="#cf9960" stroke-width="1.2"/></pattern></defs>'
  svg+=badge([154,28],c.part+' · '+c.mark)+text([420,28],insertion!==null?t('Prefit · engaged ','预装 · 已埋入 ')+num(+(seated*insertion).toFixed(2))+' / '+num(seated)+' mm':t('Section','剖面')+'  A–A   /   '+axis+t(' offset ',' 偏移 ')+num(lateral)+' mm')
  if(slot){
    // A plan of the pocket shows exactly where the transverse slice falls.
    const k=Math.min(262/span,132/width),w=span*k,h=width*k,x=518+lateral*k
    svg+=text([518,104],t('Slot · long axis ','槽长方向 ')+axis+' →')
    svg+='<rect x="'+(518-w/2)+'" y="'+(243-h/2)+'" width="'+w+'" height="'+h+'" rx="'+c.radius*k+'" fill="#f4c892" stroke="#77492e" stroke-width="2"/>'
    svg+=line([x,143],[x,342],'#aa401f',2.5,'7 4')+text([x,133],'A')+text([x,353],'A')
    svg+=text([518,388],num(span)+' × '+num(width)+'   R'+num(c.radius))
  }
  const profile=[[wall,upper],[X(0),upper],at(0,mouth),at(cone,half),at(d,half),at(d,-half),at(cone,-half),at(0,-mouth),[X(0),lower],[wall,lower]]
  if(c.chain.through){
    for(const pts of [profile.slice(0,5),profile.slice(5)])svg+='<polygon points="'+pts.join(' ')+'" fill="url(#stockHatch)" stroke="#684728"/>'
  }else svg+='<polygon points="'+profile.join(' ')+'" fill="url(#stockHatch)" stroke="#684728" stroke-width="1.8"/>'
  svg+=line([X(near)-22,243],[X(edge)+18,243],'#466975',1.2,'7 5')
  if(shank){
    const head=h.head_mm?Math.sqrt(Math.max(0,(h.head_mm/2)**2-lateral**2)):pinR
    const neck=h.head_mm?begin+h.sign*sign*(h.head_mm-h.diameter_mm)/2:begin
    const polygon=[at(begin,head),at(neck,pinR),at(end,pinR),at(end,-pinR),at(neck,-pinR),at(begin,-head)]
    svg+='<polygon points="'+polygon.join(' ')+'" fill="#347986" stroke="#164e59" stroke-width="1.5"/>'+line(at(begin,0),at(end,0),'#ebfaff',1,'6 5')
    svg+=ticks(begin,end,399,h.sku+'  ·  '+num(h.length_mm)+' mm')
  }
  svg+=ticks(0,d,101,t('Depth ','深 ')+num(d))
  const z=X(0)
  svg+=line([z,108],[z,368],'#aa401f',1.8,'4 3')+text([z,119],t('Entry','加工面'))
  if(!shank&&!c.chain.through&&edge>=thick)svg+=ticks(d,thick,397,t('Wall ','余壁 ')+num(c.chain.wall_mm))
  if(edge<thick)svg+=text([wall,364],t('Cropped','局部截取'))
  svg+=text([360,443],t('Depth + remaining wall = substrate','深度 + 余壁 = 净板轴向尺寸')+'   '+num(d)+' + '+num(c.chain.wall_mm)+' = '+num(thick)+' mm')
  if(insertion!==null)return svg+text([360,472],t('Remaining to target ','距目标 ')+num(+(seated*(1-insertion)).toFixed(2))+' mm   ·   '+t('Target bottom gap ','目标孔底余量 ')+num(d-seated)+' mm')
  svg+=text([360,472],t('Section width ','截面开口 ')+num(Number((half*2).toFixed(3)))+(hasPin?'  /  '+t('Shank ','销身截宽 ')+num(Number((pinR*2).toFixed(3))):'')+' mm')
  return svg
}
