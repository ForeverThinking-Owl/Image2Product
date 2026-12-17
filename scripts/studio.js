
const payload = JSON.parse(document.getElementById('i2p-data').textContent);
const dec = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};
const textOf = (b64) => new TextDecoder().decode(dec(b64));
const blobUrl = (source, type) => URL.createObjectURL(new Blob([source], { type: type || 'text/javascript' }));
const quoted = (url) => "'" + url + "'";


function controlsFor(data){
  const $=id=>document.getElementById(id)
  const all=s=>[...$('studio').querySelectorAll(s)]
  const {parts,look,hardware,features,joints,movements}=data
  const ids=Object.keys(parts).sort()
  const num=v=>Number(v.toFixed(8)).toString()
  const dims=v=>v?v.map(num).join(' × '):'Pending'
  const human=s=>s.replaceAll('_',' ').toLowerCase()
  const selected=ids.includes(location.hash.slice(1))?location.hash.slice(1):ids[0]
  let partId=selected,scene,compare=false,focus=false
  const edits=Object.create(null),sizes={}
  const targets={...look.scopes,...look.faces}
  const make=(tag,text='',className='')=>{
    const el=document.createElement(tag)
    el.textContent=text
    el.className=className
    return el
  }
  const put=(key,value)=>{$(key).textContent=value}
  const pair=(root,name,value)=>{
    const row=make('div','','fact')
    row.append(make('span',name),make('b',value))
    root.append(row)
  }
  const option=(id,key,name)=>$(id).add(new Option(name,key))
  const pressed=(el,flag)=>el.setAttribute('aria-pressed',String(flag))
  function tab(name){
    for(const e of all('[data-tab]'))pressed(e,e.dataset.tab===name)
    for(const e of all('[data-panel]'))e.hidden=e.dataset.panel!==name
    all('.railbody')[0].scrollTop=0
    scene?.assembly(name==='install')
  }
  for(const el of all('[data-tab]'))el.onclick=()=>tab(el.dataset.tab)
  $('toChanges').onclick=()=>tab('edits')
  put('extent',dims(['x','y','z'].map(k=>data.envelope[k]))+' mm')
  for(const id of ids)option('part',id,id+' · '+human(parts[id].role))
  for(const [k,v] of Object.entries({outside:'Exterior faces',inside:'Interior faces',edge:'Edge bands',hardware:'Metal hardware'})){
    if(k==='edge'&&!Object.keys(look.faces).some(f=>f.endsWith('.band')))continue
    option('scope',k,v)
  }
  for(const key of Object.keys(look.faces).sort())option('scope',key,key.replace('.',' · '))
  function resolve(key,original=compare){
    const base=targets[key]
    const patch=original?null:edits[key]
    if(!base)return key==='dowel'?look.dowel:look.core
    const scope=base.scope||(key==='edge'&&!look.overrides.edge?'inside':null)
    function apply(from,edit){
      const preset=edit?.preset
      const value={...from,...(preset?data.palette[preset]:{}),...edit}
      if(edit?.color)value.name=edit.color
      if(preset&&!edit.grain)value.grain='u'
      return value
    }
    const inherited=!original&&scope?apply(resolve(scope,false),look.overrides[key]):base
    const value=apply(inherited,patch)
    if(base.scope&&['short','long'].includes(value.grain)){
      const [u,v]=parts[key.split('.')[0]].finished_mm
      value.grain=(value.grain==='short'?v<u:v>u)?'v':'u'
    }
    return value
  }
  function inspect(){
    const p=parts[partId],root=$('properties')
    root.replaceChildren(make('h2',partId+' · '+human(p.role)))
    pair(root,'Finished · mm',dims(p.finished_mm))
    pair(root,'Core · mm',dims(p.core_mm))
    pair(root,'Front band',num(p.edges.vMin.band_mm)+' mm')
    pair(root,'Stock',p.material.id)
    const sheets=data.drawing_parts?.[partId]?.sheets
    if(sheets){
      const link=make('a','Drawing sheets · '+sheets.join(', ')+' ↗')
      link.href='drawings.html#'+sheets[0]
      root.append(link)
    }
    root.append(make('p',p.material.label),make('div','Finish by face','eyebrow'))
    for(const key of Object.keys(look.faces).filter(k=>k.startsWith(partId+'.'))){
      const f=resolve(key)
      const b=make('button','','surface'),chip=make('i','','chip')
      chip.style.background=f.color
      b.append(chip,document.createTextNode(f.name),make('small',key.split('.')[1]+' ↗'))
      b.onclick=()=>{$('scope').value=key;drawPicker();tab('finish')}
      root.append(b)
    }
    const connections=Object.values(joints).filter(j=>j.parts.includes(partId))
    const related=hardware.filter(h=>h.parts.includes(partId))
    const cuts=features.filter(f=>f.part_id===partId)
    const checks=data.checks.filter(c=>c.target===partId||related.some(h=>h.id===c.target)||connections.some(j=>j.id===c.target)||cuts.some(f=>f.hole_id===c.target))
    function group(name,rows,detail){
      const section=make('details')
      section.append(make('summary',name+' · '+rows.length))
      for(const row of rows)section.append(make('p',detail(row),row.status==='FAIL'?'warn':''))
      if(!rows.length)section.append(make('p','No records for this part.'))
      root.append(section)
    }
    group('Connections',connections,j=>j.parts.join(' ↔ ')+' · '+(j.sku||j.relation||j.status))
    group('Fittings',related,h=>h.sku+' · '+dims(['x','y','z'].map(k=>h.start_mm[k]))+' mm')
    group('Features',cuts,f=>human(f.kind)+' · '+f.entry_face+' · '+dims(['u','v','n'].map(k=>f.local_entry_mm[k]))+
      (f.diameter_mm?' · Ø '+num(f.diameter_mm):' · '+dims([f.size_mm[p.axes[0]],f.size_mm[p.axes[1]]])+' R'+num(f.radius_mm))+' · depth '+num(f.depth_mm)+' mm')
    group('Checks',checks,c=>(c.metric||c.code||c.target)+' · '+c.status+(c.result_mm!=null?' · '+num(c.result_mm)+' mm':''))
    group('Process',p.operations,k=>k)
  }
  function select(id,key){
    if(!ids.includes(id))return
    partId=id;focus=true
    $('part').value=id
    if(Object.hasOwn(targets,key))$('scope').value=key
    inspect();drawPicker()
    if(!$('properties').closest('[data-panel]').hidden)all('.railbody')[0].scrollTop=0
    scene?.highlight(partId)
    const record=document.getElementById('part-'+id)
    if(record?.tagName==='DETAILS')record.open=true
  }
  $('part').value=partId
  $('part').onchange=()=>select($('part').value)
  $('isolate').onclick=()=>{if(!focus)select(partId);scene?.toggle('isolate')}
  $('metal').onclick=()=>scene?.toggle('metal')
  $('ghost').onclick=()=>{if(!focus)select(partId);scene?.toggle('ghost')}
  $('clear').onclick=()=>{focus=false;scene?.clear()}
  function drawPicker(){
    const f=resolve($('scope').value,false)
    $('color').value=f.color
    $('grain').value=f.grain||'u'
    $('grain').disabled=f.texture!=='wood'||$('scope').value.endsWith('.band')
    $('rough').value=Math.round(100*f.roughness)
    $('metallic').value=Math.round(100*f.metalness)
    put('roughValue',num(f.roughness));put('metalValue',num(f.metalness))
    for(const el of all('[data-swatch]'))pressed(el,f.name===data.palette[el.dataset.swatch].name)
  }
  function refresh(){
    compare=false;pressed($('compare'),false);put('compare','View original')
    drawPicker();inspect();summary();scene?.repaint()
  }
  function edit(patch){
    const key=$('scope').value
    edits[key]={...(patch.preset?{}:edits[key]),...patch}
    refresh()
  }
  for(const [k,f] of Object.entries(data.palette)){
    if(['neutral','core'].includes(k))continue
    const el=make('button',f.name)
    const chip=make('i')
    chip.style.backgroundColor=f.color
    if(f.texture==='wood'){
      chip.style.backgroundImage='url(data:image/png;base64,'+data.grain+')'
      chip.style.backgroundSize='cover';chip.style.backgroundBlendMode='multiply'
    }
    el.prepend(chip);el.dataset.swatch=k;el.onclick=()=>edit({preset:k})
    $('palette').append(el)
  }
  $('scope').onchange=drawPicker
  $('color').oninput=e=>edit({color:e.target.value})
  $('grain').onchange=e=>edit({grain:e.target.value})
  $('rough').oninput=e=>edit({roughness:Number(e.target.value)/100})
  $('metallic').oninput=e=>edit({metalness:Number(e.target.value)/100})
  $('compare').onclick=()=>{
    compare=!compare;pressed($('compare'),compare);put('compare',compare?'Show trial':'View original')
    inspect();scene?.repaint()
  }
  $('undo').onclick=()=>{delete edits[$('scope').value];refresh()}
  const changed=data.delta.surfaces||[]
  put('recomputed',data.revision===1?'Initial proposal':changed.length+' surface changes in this revision')
  for(const scope of data.delta.finish_scopes||[]){
    pair($('recomputed'),scope,look.scopes[scope].name)
  }
  for(const [id,sizes] of Object.entries(data.delta.sizes||{})){
    const span=sizes.finished_mm||sizes.core_mm
    pair($('recomputed'),id+(sizes.finished_mm?'':' · core'),dims(span[0])+' → '+dims(span[1]))
  }
  if(data.editable_dimensions){
    $('sizes').append(make('div','Request new dimensions · mm','eyebrow'))
    for(const [name,k] of [['Width','x'],['Depth','y'],['Height','z']]){
      const field=make('input'),label=make('label',name,'pair')
      field.type='number';field.min='1';field.max='10000';field.step='any'
      field.value=String(data.envelope[k])
      field.defaultValue=field.value
      field.oninput=()=>{
        const key=name.toLowerCase()+'_mm'
        if(field.value===field.defaultValue)delete sizes[key]
        else sizes[key]=field.valueAsNumber
        summary()
      }
      label.append(field);$('sizes').append(label)
    }
  }
  function request(){
    const changes={...sizes}
    if(Object.keys(edits).length)changes.finishes=edits
    return JSON.stringify({project_id:data.project,expected_revision:data.revision,changes})
  }
  function summary(){
    const root=$('pending')
    root.replaceChildren(make('div','Unsaved proposal','eyebrow'))
    for(const key of Object.keys(edits))pair(root,key,resolve(key,false).name)
    for(const key of Object.keys(sizes))pair(root,key,String(sizes[key]))
    const empty=!Object.keys(edits).length&&!Object.keys(sizes).length
    if(empty)root.append(make('p','Select a finish or enter a dimension to propose an edit.'))
    const invalid=Object.values(sizes).some(v=>!Number.isFinite(v)||v<1||v>10000)
    const long=request().length>3991
    $('copy').disabled=empty||invalid||long
    $('editText').hidden=true
    put('feedback',invalid?'Use dimensions from 1 to 10000 mm.':long?'Apply fewer edits at a time, then review the updated design.':'')
  }
  $('copy').onclick=async()=>{
    const text='I2P_EDIT '+request()
    try{await navigator.clipboard.writeText(text);put('feedback','Copied. Send the edit in the current project.')}
    catch{const out=$('editText');out.hidden=false;out.value=text;out.select();put('feedback','Copy the selected edit and send it to your agent.')}
  }
  $('discard').onclick=()=>{
    for(const source of [edits,sizes])for(const k of Object.keys(source))delete source[k]
    for(const el of all('#sizes input'))el.value=el.defaultValue
    refresh()
  }
  inspect();drawPicker();summary()
  return {$,num,select,pressed,put,resolve,attach(api){
    scene=api
    if(data.installation&&/^#assembly(?:-\d+)?$/.test(location.hash))tab('install')
    if(focus||location.hash==='#'+partId)select(partId)
    $('loading').hidden=true
    document.body.dataset.studio='ready'
  },fail(error){
    console.warn(error)
    document.body.dataset.studio='fallback'
    $('loading').hidden=false
    put('loading','3D unavailable. Open the engineering view below to inspect the design.')
    for(const el of all('.stage button,.stage input,.stage select,.tools button:not(#discard)'))el.disabled=true
  }}
}
async function sceneFor(THREE,GLTFLoaderClass,OrbitControlsClass,data,dec,ui){
  const {$,put,pressed,resolve}=ui
  const canvas=$('view'),scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(34,1,.0005,150)
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=THREE.PCFSoftShadowMap
  const control=new OrbitControlsClass(camera,canvas)
  const draw=()=>renderer.render(scene,camera)
  const xyz=['x','y','z'],vec=(...args)=>new THREE.Vector3(...args)
  const scale=vec(...xyz.map(k=>data.envelope[k]/1000)).length()
  const light=new THREE.DirectionalLight(0xfff7eb,2.15)
  light.position.set(.7,1.65,1.05).multiplyScalar(scale)
  light.castShadow=true
  light.shadow.mapSize.set(1536,1536)
  Object.assign(light.shadow.camera,{left:-scale,right:scale,bottom:-scale,top:scale,near:.001,far:5*scale})
  light.shadow.normalBias=scale*.0006
  light.shadow.camera.updateProjectionMatrix()
  scene.add(light,light.target,new THREE.HemisphereLight(0xfffaff,0xe5dfd1,1))
  const env=document.createElement('canvas')
  env.width=512;env.height=256
  const ctx=env.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,256)
  for(const [pos,color] of [[0,'#ffffff'],[.42,'#ccd2db'],[.54,'#727a7e'],[1,'#f0e3cf']])sky.addColorStop(pos,color)
  ctx.fillStyle=sky;ctx.fillRect(0,0,512,256)
  for(const x of [34,140,360]){
    ctx.fillStyle='#fff';ctx.fillRect(x,36,54,104)
    ctx.fillStyle='#353942';ctx.fillRect(x+58,55,18,86)
  }
  scene.environment=new THREE.CanvasTexture(env)
  scene.environment.mapping=THREE.EquirectangularReflectionMapping
  scene.environment.colorSpace=THREE.SRGBColorSpace
  scene.environmentIntensity=.68
  const grain=await new THREE.TextureLoader().loadAsync('data:image/png;base64,'+data.grain)
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping
  grain.flipY=false
  grain.colorSpace=THREE.SRGBColorSpace
  grain.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8)
  const across=grain.clone(),[long,short]=data.look.repeat_mm
  across.matrixAutoUpdate=false
  across.matrix.set(0,short/long,0,long/short,0,0,0,0,1)

  const entries=[],hits=[],moves=new Map()
  const hardware=new Map(data.hardware.map(h=>[h.id,h]))
  function register(node,parts,offset,fitting=false,instance=null){
    const entry={node,parts,offset,fitting,instance,base:node.position.clone(),materials:new Map()}
    node.traverse(mesh=>{
      if(!mesh.isMesh)return
      const key=mesh.material.name
      if(!entry.materials.has(key))entry.materials.set(key,new THREE.MeshStandardMaterial({name:key}))
      mesh.material=entry.materials.get(key)
      mesh.castShadow=mesh.receiveShadow=true
      hits.push({mesh,key,entry})
    })
    entries.push(entry)
  }
  // Draft surfaces use panel envelopes. Only the exported mesh contains machined details.
  function box(parent,id,p,lo,size,band,offset){
    const geom=new THREE.BoxGeometry(...xyz.map(k=>size[k]/1000))
    geom.translate(...xyz.map(k=>(lo[k]+size[k]/2-data.origin[k])/1000))
    const node=new THREE.Group()
    parent.add(node)
    if(parent!==root)node.position.copy(parent.position).negate()
    geom.groups.forEach(({start,count},i)=>{
      const axis=xyz[Math.floor(i/2)],side=i%2?'min':'max'
      const key=band?id+'.band':axis===p.normal?p.surfaces[side].id:'core'
      const g=new THREE.BufferGeometry(),pos=geom.attributes.position
      g.setAttribute('position',pos);g.setAttribute('normal',geom.attributes.normal)
      g.setIndex(new THREE.BufferAttribute(geom.index.array.slice(start,start+count),1))
      const a=data.look.faces[key]?.axis||p.axes[0],b=band?p.normal:p.axes[a===p.axes[0]?1:0]
      const uv=[]
      for(let j=0;j<pos.count;j++){
        const point=vec().fromBufferAttribute(pos,j)
        uv.push(point[a]*1000/long,point[b]*1000/short)
      }
      g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2))
      node.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({name:key})))
    })
    register(node,[id],offset)
  }
  let root
  if(data.model){
    const gltf=await new GLTFLoaderClass().parseAsync(dec(data.model).buffer,'')
    root=gltf.scene
    for(const m of data.members){
      const fitting=m.role==='FITTING'
      register(root.getObjectByName(m.id),fitting?hardware.get(m.instance).parts:[m.instance],
        vec(...m.explode_mm).multiplyScalar(.001),fitting,m.instance)
    }
    for(const f of data.movements)if(f.status!=='FAIL')moves.set(f.part,root.getObjectByName('Motion_'+f.part))
  }else{
    root=new THREE.Group();root.rotation.x=-Math.PI/2
    for(const f of data.movements){
      if(f.status==='FAIL')continue
      const group=new THREE.Group()
      if(f.pivot)group.position.set(...f.pivot)
      moves.set(f.part,group);root.add(group)
    }
    for(const [id,p] of Object.entries(data.parts)){
      const lo={...p.origin_mm},size={...p.size_mm},parent=moves.get(id)||root
      const offset=vec(...xyz.map(k=>(lo[k]+size[k]/2-data.origin[k]-data.envelope[k]/2)*.00048))
      const width=p.edges.vMin.band_mm,axis=p.axes[1]
      if(width&&data.look.faces[id+'.band']){
        box(parent,id,p,lo,{...size,[axis]:width},true,offset.clone().addScaledVector(vec(0,-1,0),scale*.05))
        lo[axis]+=width;size[axis]-=width
      }
      box(parent,id,p,lo,size,false,offset)
    }
  }
  scene.add(root)
  const bounds=new THREE.Box3().setFromObject(root,true),center=bounds.getCenter(vec())
  light.position.add(center);light.target.position.copy(center)
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(6*scale,6*scale),new THREE.ShadowMaterial({opacity:.17}))
  floor.rotation.x=-Math.PI/2
  floor.position.set(center.x,bounds.min.y-.0003,center.z)
  floor.receiveShadow=true;scene.add(floor)
  let selected=null,stage=null
  const flags={ghost:false,isolate:false,metal:false}
  $('metal').hidden=!entries.some(e=>e.fitting)
  function repaint(){
    for(const e of entries){
      const focus=e.parts.includes(selected)
      if(stage){
        const visible=e.fitting?stage.fittings.has(e.instance):stage.parts.has(e.parts[0])
        e.node.visible=visible
        e.node.position.copy(e.base)
        if(focus&&!e.fitting)e.node.position.add(stage.translation)
      }else e.node.visible=(!flags.isolate||focus)&&!(e.fitting&&flags.metal)
      const ghost=flags.ghost&&!focus&&!e.fitting
      for(const [key,m] of e.materials){
        const look=resolve(key)
        const swap=!key.endsWith('.band')&&look.grain!==data.look.faces[key]?.grain
        const map=look.texture==='wood'?(swap&&data.look.faces[key]?across:grain):null
        if(!!m.map!==!!map||m.transparent!==ghost)m.needsUpdate=true
        m.color.set(look.color);m.roughness=look.roughness;m.metalness=look.metalness
        m.map=map;m.bumpMap=map;m.bumpScale=.00022
        m.transparent=ghost;m.opacity=ghost ? .13 : 1;m.depthWrite=!ghost
        m.emissive.set(focus?0x0c4236:0x000000);m.emissiveIntensity=.44
      }
    }
    for(const {mesh} of hits)mesh.castShadow=!mesh.material.transparent
    for(const [name,value] of Object.entries(flags))pressed($(name),value)
    put('metal',flags.metal?'Show fittings':'Hide fittings')
    draw()
  }
  function clear(){selected=null;flags.ghost=flags.isolate=flags.metal=false;repaint()}
  function toggle(key){
    flags[key]=!flags[key]
    if(key==='ghost')flags.isolate=false
    if(key==='isolate')flags.ghost=false
    repaint()
  }
  const ray=new THREE.Raycaster(),lookup=new Map(hits.map(h=>[h.mesh,h]))
  let down
  canvas.addEventListener('pointerdown',e=>{down=e})
  canvas.addEventListener('pointerup',e=>{
    if(!down||e.button!==0||Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>4)return
    const rect=canvas.getBoundingClientRect()
    ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera)
    const targets=hits.filter(h=>h.entry.node.visible&&!h.mesh.material.transparent).map(h=>h.mesh)
    const hit=lookup.get(ray.intersectObjects(targets,false)[0]?.object)
    if(hit&&!stage)ui.select(hit.entry.parts[0],hit.key)
  })
  const views={perspective:[.78,.52,1.48],frontView:[0,0,1],sideView:[1,0,0],topView:[0,1,.00001]}
  function fit(name){
    const box=new THREE.Box3().setFromObject(root,true)
    if(stage)box.union(bounds)
    const radius=box.getSize(vec()).length()/2
    const half=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(1,camera.aspect))
    const dist=radius*1.12/Math.sin(half)
    control.target.copy(box.getCenter(vec()))
    camera.position.copy(control.target).addScaledVector(vec(...views[name]).normalize(),dist)
    camera.near=scale*.0004;camera.far=dist+20*scale
    control.maxDistance=dist+8*scale
    camera.updateProjectionMatrix();control.update();draw()
  }
  for(const name of Object.keys(views))$(name).onclick=()=>fit(name)
  const frames=data.movements
  let frame=frames[0],animation=0
  function stop(){cancelAnimationFrame(animation);animation=0;put('play','Play')}
  function pose(fraction){
    if(!frame)return
    const group=moves.get(frame.part)
    if(!group)return
    if(frame.pivot)group.rotation.z=frame.angle*fraction*Math.PI/180
    else group.position.set(...frame.translation).multiplyScalar(fraction)
    $('travel').value=String(Math.round(fraction*100))
    const length=frame.pivot?Math.abs(frame.angle):vec(...frame.translation).length()*1000
    put('amount',Math.round(fraction*length)+(frame.pivot?'°':' mm'))
  }
  function explode(percent){
    for(const e of entries)e.node.position.copy(e.base).addScaledVector(e.offset,percent/100)
    $('spread').value=String(percent);put('separation',percent+'%')
  }
  function choose(){
    stop();pose(0);explode(0)
    frame=frames[$('mechanism').selectedIndex]
    const blocked=!moves.get(frame.part)
    $('travel').value='0'
    $('play').disabled=$('travel').disabled=blocked
    put('amount',blocked?'Blocked':'')
    $('motionNote').className=blocked?'warn':''
    put('motionNote',blocked?'Obstructed by '+frame.obstacles.join(', '):
      'One panel at a time · '+(frame.pivot?'Ideal pivot':'Linear travel')+' · Closed neighbours')
    pose(0);draw()
  }
  if(frames.length){
    $('travelRow').hidden=false
    for(const f of frames)$('mechanism').add(new Option(f.part+' · '+f.kind,f.part))
    $('mechanism').onchange=choose
    $('travel').oninput=e=>{stop();explode(0);pose(Number(e.target.value)/100);draw()}
    $('play').onclick=()=>{
      if(animation){stop();return}
      explode(0)
      const start=performance.now(),a=Number($('travel').value)/100,b=a===1?0:1
      const tick=now=>{
        const t=Math.max(0,Math.min(1,(now-start)/(1500*Math.abs(b-a))))
        pose(a+(b-a)*t*t*(3-2*t));draw()
        if(t<1)animation=requestAnimationFrame(tick)
        else stop()
      }
      put('play','Pause');animation=requestAnimationFrame(tick)
    }
  }
  const plan=data.installation,steps=plan?.steps||[],marks=new Set()
  const fixtures=new THREE.Group()
  for(const f of plan?.policy.fixtures||[]){
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(...f.size_mm.map(v=>v/1000)),
      new THREE.MeshBasicMaterial({color:0xe89347,transparent:true,opacity:.35,depthWrite:false}))
    mesh.position.set(...xyz.map((k,i)=>(f.origin_mm[i]+f.size_mm[i]/2-data.origin[k])/1000))
    fixtures.add(mesh)
  }
  fixtures.rotation.x=-Math.PI/2
  fixtures.visible=false
  scene.add(fixtures)
  let index=0,insertFrame=0,active=false
  const timeline=$('spread').closest('.timeline')
  function pause(){
    cancelAnimationFrame(insertFrame)
    insertFrame=0
    put('insert','Replay')
  }
  function seat(value){
    const s=steps[index],path=s.paths[$('entry').selectedIndex]
    const done=value===100
    const installed=steps.slice(0,index)
    const ids=installed.flatMap(row=>row.fittings)
    for(const c of s.checks)if(done||c.kind==='PREFIT')ids.push(c.id)
    stage={parts:new Set([...installed.map(row=>row.part),s.part]),fittings:new Set(ids),
      translation:vec(...(path?.offset_mm||s.offset_mm)).multiplyScalar(.001*(1-value/100))}
    selected=s.part
    $('seat').value=String(value)
    $('reviewStep').disabled=!done||!!path?.blockers.length
    put('seated',done?'Seated':Math.round(value)+'%')
    repaint()
  }
  function route(){
    pause()
    const s=steps[index],path=s.paths[$('entry').selectedIndex]
    const blocked=!!path?.blockers.length
    $('insert').disabled=$('seat').disabled=!path||blocked
    $('pathResult').className=blocked?'warn':''
    put('pathResult',!path?'Reference panel · secure at datum':blocked?
      'Blocked · '+path.blockers.join(', '):
      'Clear panel path · '+path.side+' · '+ui.num(Math.max(...path.offset_mm.map(Math.abs)))+' mm'+
      (path.side===s.side?'':' · alternative only'))
    if(blocked){
      seat(0)
      stage.parts.delete(s.part)
      put('seated','Blocked')
      repaint()
    }else seat(path?0:100)
    fit('perspective')
  }
  function showStep(){
    const s=steps[index]
    $('assemblyStep').selectedIndex=index
    $('backStep').disabled=!index
    $('nextStep').disabled=index===steps.length-1
    $('entry').replaceChildren()
    for(const p of s.paths)$('entry').add(new Option(p.side+(p.side===s.side?' · plan':''),p.side))
    $('entry').disabled=!s.paths.length
    $('entry').value=s.side
    put('stepInstruction','Plan · '+s.instruction)
    const list=$('positionList')
    list.replaceChildren()
    for(const [sku,count] of Object.entries(s.skus)){
      const line=document.createElement('div')
      line.textContent=count+' × '+sku
      list.append(line)
    }
    if(data.model&&s.sheets.length){
      const a=document.createElement('a')
      a.href='assembly.html#step-'+s.number
      a.textContent='Positions and drawings ↗'
      list.append(a)
    }
    $('reviewStep').checked=marks.has(index)
    put('reviewCount',marks.size+' of '+steps.length+' steps reviewed')
    route()
  }
  function assembly(open){
    if(!plan||open===active)return
    active=open
    pause();stop();pose(0);explode(0)
    stage=null;clear()
    timeline.hidden=open
    fixtures.visible=open;draw()
    if(open){
      put('sceneHint',fixtures.children.length?'Amber · fixture envelope':'Orbit to inspect · Later panels hidden')
      if(steps.length)showStep()
    }else{
      put('sceneHint','Drag to orbit　·　Scroll to zoom　·　Pick a surface')
      fit('perspective')
    }
  }
  if(plan){
    put('assemblyState',plan.status.replaceAll('_',' ')+' · '+steps.length+' steps')
    const failed=plan.diagnostics.flatMap(d=>d.access||[])
    const blockers=[...new Set(failed.flatMap(c=>c.blockers))]
    put('assemblyLimits',[failed.length?failed.length+' access conflicts · '+blockers.join(', '):'',plan.pending.length?'Pending · '+plan.pending.join(', '):'',
      plan.open_interfaces.length?'Mounting unresolved · '+plan.open_interfaces.join(', '):'',
      plan.blocked_motion.length?'Motion blocked · '+plan.blocked_motion.join(', '):'',
      plan.status!=='ROUTE_FOUND'?'Partial only. See engineering details below.':''].filter(Boolean).join(' / '))
    $('installationControls').hidden=!steps.length
    index=Math.max(0,Math.min(steps.length-1,(Number(location.hash.split('-')[1])||1)-1))
    for(const s of steps)$('assemblyStep').add(new Option(s.number+' / '+steps.length+'　 '+s.part+' · '+s.side))
    $('assemblyStep').onchange=e=>{index=e.target.selectedIndex;showStep()}
    $('backStep').onclick=()=>{index--;showStep()}
    $('nextStep').onclick=()=>{index++;showStep()}
    $('entry').onchange=route
    $('seat').oninput=e=>{pause();seat(Number(e.target.value))}
    $('reviewStep').onchange=e=>{
      if(e.target.checked)marks.add(index)
      else marks.delete(index)
      put('reviewCount',marks.size+' of '+steps.length+' steps reviewed')
    }
    $('insert').onclick=()=>{
      if(insertFrame){pause();return}
      const start=performance.now(),a=Number($('seat').value)%100
      const tick=now=>{
        const t=Math.max(0,Math.min(1,(now-start)/1400))
        seat(a+(100-a)*t*t*(3-2*t))
        if(t<1)insertFrame=requestAnimationFrame(tick)
        else pause()
      }
      put('insert','Pause')
      insertFrame=requestAnimationFrame(tick)
    }
  }
  $('spread').oninput=e=>{stop();pose(0);explode(Number(e.target.value));draw()}
  $('reset').onclick=()=>{if(stage){showStep();return}stop();pose(0);explode(0);clear();fit('perspective')}
  function resize(){
    const {clientWidth:w,clientHeight:h}=canvas
    if(!w||!h)return
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()
  }
  resize()
  if(frame)choose()
  control.addEventListener('change',draw)
  new ResizeObserver(()=>{resize();draw()}).observe(canvas)
  fit('perspective');repaint()
  ui.attach({assembly,highlight(id){selected=id;repaint()},toggle,clear,repaint})
}
const ui=controlsFor(payload);
async function start(){
  const assets = payload.assets;
  const coreUrl = blobUrl(textOf(assets['three.core.js']));
  const threeUrl = blobUrl(textOf(assets['three.module.js']).split("'./three.core.js'").join(quoted(coreUrl)));
  const bguUrl = blobUrl(textOf(assets['BufferGeometryUtils.js']).split("'three'").join(quoted(threeUrl)));
  const skuUrl = blobUrl(textOf(assets['SkeletonUtils.js']).split("'three'").join(quoted(threeUrl)));
  const loaderUrl = blobUrl(textOf(assets['GLTFLoader.js'])
    .split("'three'").join(quoted(threeUrl))
    .split("'../utils/BufferGeometryUtils.js'").join(quoted(bguUrl))
    .split("'../utils/SkeletonUtils.js'").join(quoted(skuUrl)));
  const controlsUrl = blobUrl(textOf(assets['OrbitControls.js']).split("'three'").join(quoted(threeUrl)));

  const THREE = await import(threeUrl);
  const GLTFLoaderClass = (await import(loaderUrl)).GLTFLoader;
  const OrbitControlsClass = (await import(controlsUrl)).OrbitControls;


await sceneFor(THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec,ui)}
start().catch(ui.fail)