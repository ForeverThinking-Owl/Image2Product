// Offline comparison of two independent CAD states, never a simulated load animation.
import {INLINE_HELPERS,INLINE_MODULES} from '../../../web.js'

export async function surfacePage(read,assets){
  const {surface,pattern}=JSON.parse(await read('study.json'))
  const models={free:(await read('free.glb')).toString('base64')}
  if(surface.compressed)models.compressed=(await read('compressed.glb')).toString('base64')
  const diagram=(await read('panels.svg')).toString('base64')
  const data=JSON.stringify({assets,models,surface,pattern}).replaceAll('<','\\u003c')
  const boot=INLINE_HELPERS+'\nasync function start(){\n'+INLINE_MODULES+
    'await ('+mount.toString()+')({THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec})}\n'+
    'start().catch(()=>{document.getElementById("info").textContent="3D unavailable. See the pattern below."})'
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline' blob:;style-src 'unsafe-inline';img-src data:;connect-src blob:;base-uri 'none'">
<title>Image2Project · Surface study</title><style>
*{box-sizing:border-box}body{font:16px/1.5 system-ui;margin:auto;max-width:1200px;background:#f4f2ec;color:#183938;padding:22px}
header,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{border-bottom:1px solid #b6c5c0}h1{font-size:23px}h2{font-size:18px}
main{display:grid;grid-template-columns:2fr 1fr;gap:18px;margin:20px 0}
article,aside{background:white;border-radius:16px;padding:18px;min-width:0}
canvas{display:block;width:100%;height:44vh;min-height:260px;touch-action:none;background:#e9efeb;border-radius:10px}
button{border:1px solid #cad6d4;cursor:pointer;border-radius:8px;padding:9px 16px;font:inherit;background:white;color:inherit}
button[aria-pressed=true]{color:white;background:#155452}nav{justify-content:start;margin-bottom:14px}
small,footer,#info{font-size:14px;color:#496762}b{color:#974425}img{width:100%;max-height:80vh;object-fit:contain}
#heat{min-height:0;height:auto;max-height:32vh}#stats{white-space:pre-line;font-variant-numeric:tabular-nums}
@media(max-width:760px){main{grid-template-columns:1fr}body{padding:10px}}
</style><header><h1>Image2Project　 /　 Surface study</h1><b>Pattern · ${pattern.status}</b></header>
<main><article><nav><button id="free">Free shape</button><button id="compressed" hidden>Compressed</button></nav>
<canvas id="view"></canvas><p id="info">Loading local CAD…</p></article>
<aside><h2>Top cover</h2><b id="screen"></b><p id="stats"></p><canvas id="heat" hidden></canvas>
<small id="legend"></small></aside></main>
<article><h2>Top strips · mm</h2><p>Solid outline for the blank, dashed seam and matching registration points. Red indicates a sampled limit exceedance.</p>
<img src="data:image/svg+xml;base64,${diagram}" alt="Top strip development"></article>
<footer>Rectangular proposal only. No assembly, load rating, drape or cutting approval.</footer>
<script type="application/json" id="i2p-data">${data}</script><script type="module">${boot}</script></html>`
}

async function mount({THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec}){
  const $=id=>document.getElementById(id)
  const {surface,models,pattern}=payload
  const response=surface.response
  const fmt=value=>Number(value.toFixed(4))
  $('screen').textContent=pattern.status.replaceAll('_',' ')
  const stats=[surface.size_mm.map(fmt).join(' × ')+' mm',pattern.strips.length+' strips · '+pattern.warp_axis.toUpperCase()+' warp']
  for(const p of pattern.strips)for(const [key,check] of Object.entries(p.checks)){
    if(check.exceeded?.length)stats.push(p.id+' · '+key+' · '+check.exceeded.map(k=>k.replaceAll('_',' ')).join(', '))
  }
  if(surface.compressed){
    $('compressed').hidden=false
    stats.push('Reaction · '+fmt(response.sampled_reaction_N)+' N','Peak strain · '+fmt(100*response.sampled_peak_strain)+' %')
    const heat=$('heat'),ctx=heat.getContext('2d'),n=surface.intervals+1
    heat.width=heat.height=n
    heat.hidden=false
    response.pressure_kpa.forEach((row,j)=>row.forEach((value,i)=>{
      const t=value/(response.sampled_peak_pressure_kpa||1)
      ctx.fillStyle='hsl('+(190-175*t)+' 58% '+(88-38*t)+'%)'
      ctx.fillRect(i,n-j-1,1,1)
    }))
    $('legend').textContent='Imposed compression · 0 – '+fmt(response.sampled_peak_pressure_kpa)+' kPa'
  }else stats.push('Compression not evaluated')
  $('stats').textContent=stats.join('\n')
  const renderer=new THREE.WebGLRenderer({canvas:$('view'),antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(34,1,.001,1000)
  const controls=new OrbitControlsClass(camera,$('view'))
  const draw=()=>renderer.render(scene,camera)
  const sun=new THREE.DirectionalLight(0xffefda,2)
  sun.position.set(2,5,3)
  scene.add(sun,new THREE.HemisphereLight(0xffffff,0xbbcbd3,2))
  const items={}
  for(const [key,raw] of Object.entries(models)){
    const {scene:node}=await new GLTFLoaderClass().parseAsync(dec(raw).buffer,'')
    items[key]=node
    scene.add(node)
    $(key).onclick=()=>{
      for(const [id,part] of Object.entries(items)){
        part.visible=id===key
        $(id).setAttribute('aria-pressed',String(part.visible))
      }
      $('info').textContent='Sampled top area · '+fmt(surface[key].sampled_top_area_mm2/1e6)+' m²'
      draw()
    }
  }
  const ball=new THREE.Box3().setFromObject(items.free).getBoundingSphere(new THREE.Sphere())
  controls.target.copy(ball.center)
  camera.position.copy(ball.center).add(new THREE.Vector3(.72,.82,1.4))
  controls.addEventListener('change',draw)
  function fit(){
    const w=$('view').clientWidth,h=$('view').clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    const range=1.1*ball.radius/Math.sin(Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(1,camera.aspect)))
    camera.position.sub(controls.target).setLength(range).add(controls.target)
    camera.near=range/1000
    camera.far=range*100
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  $('free').click()
  new ResizeObserver(fit).observe($('view'))
  fit()
}
