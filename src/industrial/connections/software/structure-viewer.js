// The preview consumes the exported GLB. It never reconstructs parametric solids.
import {evidence} from './industry-viewer.js'
import {INLINE_HELPERS,INLINE_MODULES} from '../../../web.js'

export function structurePage(payload){
  const data=JSON.stringify(payload).replaceAll('<','\\u003c')
  const boot=INLINE_HELPERS+'\nasync function start(){\n'+INLINE_MODULES+
    'await ('+mount.toString()+')({THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec})}\n'+
    'start().catch(()=>{document.querySelector("#status").textContent="3D unavailable. Showing the exploded drawing."})'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; connect-src blob:; base-uri 'none'; form-action 'none'">
<title>Image2Project · Structure review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f5f0;color:#19383b;font:15px/1.5 system-ui,sans-serif}header,footer,nav{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}header,footer{padding:18px 4vw}header{border-bottom:1px solid #d3ddd8}header b{font-size:19px}em{font-style:normal;color:#9b551f;background:#ffeed7;padding:4px 12px;border-radius:20px}main{margin:24px 4vw;display:grid;grid-template-columns:minmax(0,1fr) minmax(260px,300px);gap:18px}
section,aside{border:1px solid #d3ddd8;border-radius:17px;overflow:hidden;background:white}aside{padding:20px}h1{font-size:20px;margin:0 0 6px}p{margin:4px 0 18px}small,footer,#status{color:#536b6c;font-size:13px}figure{height:clamp(310px,61vh,820px);margin:0;position:relative;background:#e9efea}canvas,img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}canvas{touch-action:none;cursor:grab}canvas:active{cursor:grabbing}nav{padding:14px}button{cursor:pointer;color:inherit;font:inherit;padding:7px 12px;border:1px solid #ccd9d6;border-radius:8px;background:white}button:hover{background:#eef5f0}button[aria-pressed=true]{background:#11635d;color:white}label{display:flex;gap:8px;align-items:center}input{accent-color:#14675b;max-width:30vw}#parts{display:grid;gap:7px;max-height:55vh;overflow:auto}#parts button{text-align:left;overflow-wrap:anywhere}#parts span{display:block;font-size:12px;opacity:.83}#status{padding:0 16px 15px}footer{padding-top:0}
@media(max-width:740px){main{grid-template-columns:1fr;margin:14px}figure{height:44vh}#parts{max-height:none}header b{font-size:16px}nav{justify-content:center}}
</style></head><body>
<header><b>Image2Project　/　Structure review</b><em>${payload.geometry.members.length} parts · mm</em></header>
<main><section><figure><canvas id="view" aria-label="Assembly. Drag to rotate, scroll to zoom."></canvas>
<img id="drawing" alt="Exploded assembly" src="data:image/svg+xml;base64,${payload.fallback}"></figure>
<nav><button id="reset">Reset view</button><label>Explode <input id="spread" type="range" min="0" max="100" value="0"></label>
<button id="original" hidden>Source assembly</button><button id="layers" hidden>Peel layer</button><button id="mode">Drawing</button></nav><div id="status" role="status">Loading local model…</div></section>
<aside><h1>Assembly</h1><p id="size"></p><div id="parts"></div></aside></main>
${evidence(payload.engineering)}
<footer>Exploded view shows part positions. ${payload.engineering?'':'Geometry review · Use the industry review for engineering checks.'}</footer>
<script type="application/json" id="i2p-data">${data}</script><script type="module">${boot}</script></body></html>`
}

async function mount({THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec}){
  const $=id=>document.getElementById(id)
  const {members,envelope_mm:extent}=payload.geometry
  const dims=v=>['x','y','z'].map(k=>Number(v[k].toFixed(8))).join(' × ')
  $('size').textContent=dims(extent)+' mm · '+members.length+' members'
  const gltf=await new GLTFLoaderClass().parseAsync(dec(payload.model).buffer,'')
  const renderer=new THREE.WebGLRenderer({canvas:$('view'),antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(34,1,0.001,1000)
  const controls=new OrbitControlsClass(camera,$('view'))
  const sun=new THREE.DirectionalLight(0xfff5de,2.3)
  sun.position.set(3,5,4)
  scene.add(gltf.scene,sun,new THREE.HemisphereLight(0xffffff,0xc0d6d0,2))
  let original=null
  if(payload.original){
    original=(await new GLTFLoaderClass().parseAsync(dec(payload.original).buffer,'')).scene
    scene.add(original)
    original.visible=false
    const target=original.getObjectByName(payload.target)
    if(!target)throw Error('Missing source member')
    original.traverse(o=>{
      if(!o.isMesh)return
      o.material=o.material.clone()
      o.material.transparent=true
      o.material.opacity=.12
      o.material.depthWrite=false
    })
    target.traverse(o=>{
      if(!o.isMesh)return
      o.material.color.set(0xd97036)
      o.material.transparent=false
      o.material.opacity=1
      o.material.depthWrite=true
    })
    $('original').hidden=false
    $('original').onclick=()=>{mode(false,!original.visible);fit()}
    document.querySelector('aside h1').textContent='Local zones'
    $('size').textContent=dims(extent)+' mm · '+members.length+' zones · '+payload.geometry.contacts.length+' interfaces'
  }
  const entries=members.map(p=>{
    const node=gltf.scene.getObjectByName(p.id)
    if(!node)throw Error('Missing member '+p.id)
    const button=document.createElement('button'),detail=document.createElement('span')
    button.textContent=p.id.replaceAll('_',' ')
    detail.textContent=p.profile.type.replaceAll('_',' ')+' · '+dims(p.size_mm)
    if(original){
      const neighbors=payload.geometry.contacts
        .filter(c=>c.from===p.id||c.to===p.id).map(c=>(c.from===p.id?c.to:c.from).replaceAll('_',' '))
      detail.textContent=dims(p.size_mm)+' mm · '+(neighbors.join(', ')||'No neighbors')
      button.style.borderLeft='8px solid '+p.color
    }
    if(p.material){
      button.textContent=p.instance+' · '+(p.layer?'Layer '+p.layer:'Core')
      detail.textContent=p.material+' · '+(p.thickness_mm?Number(p.thickness_mm.toFixed(8))+' mm · ':'')+dims(p.size_mm)
      button.style.borderLeft='8px solid '+p.color
    }
    if(p.role==='FITTING')button.textContent=p.material.slice(1)+' · '+p.profile.type
    if(p.role==='EDGE')button.textContent=p.instance+' · Edge band'
    button.append(detail)
    $('parts').append(button)
    node.traverse(o=>{
      if(!o.isMesh)return
      o.material=o.material.clone()
      o.material.metalness=0
      o.material.roughness=.7
      if(p.stripes){
        // Local CAD vertex coordinates are metres, before glTF's root rotation.
        const {axis,pitch_mm,color}=p.stripes
        const pos=o.geometry.attributes.position
        const uv=new Float32Array(2*pos.count)
        const index='xyz'.indexOf(axis)
        for(let i=0;i<pos.count;i++)uv[2*i]=(pos.getComponent(i,index)*1000-p.origin_mm[axis])/pitch_mm
        o.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2))
        const pixels=new Uint8Array(64*4)
        const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16))
        const light=rgb(p.color),dark=rgb(color)
        for(let i=0;i<64;i++)pixels.set([...(i<32?light:dark),255],4*i)
        const map=new THREE.DataTexture(pixels,64,1)
        map.colorSpace=THREE.SRGBColorSpace
        map.wrapS=THREE.RepeatWrapping
        map.generateMipmaps=true
        map.minFilter=THREE.LinearMipmapLinearFilter
        map.magFilter=THREE.LinearFilter
        map.needsUpdate=true
        o.material.map=map
        o.material.color.set(0xffffff)
      }
    })
    return {node,button,part:p,origin:node.position.clone(),offset:new THREE.Vector3(...p.explode_mm).multiplyScalar(.001)}
  })
  function draw(){renderer.render(scene,camera)}
  let selected=null
  function focus(entry){
    selected=entry===selected?null:entry
    for(const item of entries){
      item.button.setAttribute('aria-pressed',String(item===selected))
      item.node.traverse(o=>{
        if(!o.isMesh)return
        const faded=!!selected&&item!==selected
        o.material.transparent=faded
        o.material.opacity=faded ? .13 : 1
        o.material.depthWrite=!faded
        o.material.needsUpdate=true
      })
    }
    draw()
  }
  function fit(){
    const canvas=$('view'),width=canvas.clientWidth,height=canvas.clientHeight
    if(!width||!height)return
    renderer.setSize(width,height,false)
    camera.aspect=width/height
    const ball=new THREE.Box3().setFromObject(original?.visible?original:gltf.scene).getBoundingSphere(new THREE.Sphere())
    const direction=camera.position.clone().sub(controls.target).normalize()
    const distance=1.08*ball.radius/Math.sin(Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(1,camera.aspect)))
    camera.near=distance/1000
    camera.far=distance*100
    camera.updateProjectionMatrix()
    controls.target.copy(ball.center)
    camera.position.copy(ball.center).addScaledVector(direction,distance)
    controls.update()
    draw()
  }
  function separate(){
    const amount=Number($('spread').value)/100
    for(const item of entries)item.node.position.copy(item.origin).addScaledVector(item.offset,amount)
    fit()
  }
  const depth=new Map()
  for(const {part:p} of entries)if(p.instance)depth.set(p.instance,Math.max(depth.get(p.instance)||0,p.layer))
  const maxDepth=Math.max(0,...depth.values())
  let peeled=0
  function peel(count){
    peeled=count
    for(const {part:p,node,button} of entries){
      node.visible=!p.layer||p.layer<=depth.get(p.instance)-peeled
      button.disabled=!node.visible
      button.style.opacity=node.visible?'1':'.4'
    }
    $('layers').textContent=count===maxDepth?'Restore layers':'Peel layer'
    focus(null)
  }
  $('layers').hidden=!maxDepth
  $('layers').onclick=()=>peel((peeled+1)%(maxDepth+1))
  function mode(drawing,parent=false){
    if(original){
      original.visible=parent
      gltf.scene.visible=!parent
      $('original').textContent=parent?'Local zones':'Source assembly'
    }
    $('drawing').hidden=!drawing
    $('mode').textContent=drawing?'3D model':'Drawing'
    $('spread').disabled=drawing||parent
    $('layers').disabled=drawing
    $('status').textContent=parent?'Original member · '+payload.target+' · replacement fit not checked':drawing?'Exploded drawing · illustrative separation':'Drag to orbit · scroll to zoom · select a member to highlight it'
  }
  function reset(){
    mode(false)
    $('spread').value=0
    camera.position.copy(controls.target).add(new THREE.Vector3(1,.8,1.45))
    peel(0)
    separate()
  }
  for(const item of entries)item.button.onclick=()=>{mode(false);focus(item);if(original)fit()}
  controls.addEventListener('change',draw)
  $('mode').onclick=()=>{mode($('drawing').hidden);if(original)fit()}
  $('reset').onclick=reset
  $('spread').oninput=separate
  new ResizeObserver(fit).observe($('view').parentNode)
  reset()
}
