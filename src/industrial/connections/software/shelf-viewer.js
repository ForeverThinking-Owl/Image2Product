// Self-contained shelf review. The connector owns geometry, poses and
// continuous extrema. The page only interpolates quaternions for display.
import {formatEngineeringNumber} from '../../product/display-number.js'

export function shelfPage(payload, helpers, modules) {
  const prototype=payload.meta.prototype
  const stack={PASS:'Within limits',FAIL:'Outside limits'}[payload.meta.stackStatus]
  const joints={PASS:'Geometry checked',FAIL:'Outside limits'}[payload.meta.joineryStatus]
  const labels={PASS:'Within limits',FAIL:'Outside limits'}
  const study=[['Stock',payload.meta.stockStatus],['Steel hub',payload.meta.hubStatus]]
    .filter(([,status])=>Object.hasOwn(labels,status)).map(([name,status])=>name+' · '+labels[status]).join('<br>')
  const pivot=payload.meta.pivotDimensions
  const verdict={PASS:'Within limits',FAIL:'Outside limits',NEED_DATA:'Data needed'}[pivot]
  // Preserve the original page bytes when rechecking pre-STL receipts.
  const mount=prototype?mountShelf.toString():mountShelf.toString().replace(',print_scale:meta.prototype.scale','')
  const printNote=prototype?'The separate 90° display STL is fixed at '+formatEngineeringNumber(prototype.scale)+
    '× scale with the shaft clearance filled. Physical printing is untested.':'Print prototype not run.'
  const data=JSON.stringify(payload).replaceAll('<','\\u003c')
  const boot=helpers+'\nasync function boot(){\n'+modules+
    'await ('+mount+')({THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec});\n}\n'+
    'boot().catch(error=>{const el=document.getElementById("loading"); el.hidden=false; el.textContent="Unable to load preview. "+error.message;});'
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; style-src \'unsafe-inline\'; img-src data: blob:; connect-src blob:; base-uri \'none\'; form-action \'none\'">'+
    '<title>Rotating shelf · Motion review</title><style>'+styles+'</style></head><body>'+markup(printNote,verdict,stack,joints,study)+
    '<script id="i2p-data" type="application/json">'+data+'</script><script type="module">'+boot+'</script></body></html>'
}

const markup = (printNote,verdict,stack,joints,study) => `
<header>
  <svg class="logo" width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true">
    <path d="m2 9 13-7 13 7-13 7z" fill="#c36139"/><path d="m2 15 13 7 13-7M2 21l13 7 13-7" stroke="currentColor" stroke-width="2.5"/>
  </svg>
  <strong>Image2Project</strong><span class="divider"></span><span id="name"></span>
  <span class="draft">Design draft</span>
</header>
<main>
  <section class="studio" aria-label="Interactive rotating shelf">
    <div class="viewport">
      <canvas id="view" aria-label="Three-dimensional shelf. Drag to orbit. Pinch or scroll to zoom."></canvas>
      <div id="loading" role="status">Loading the offline model…</div>
      <div class="angle"><span class="label">Opening</span><output for="opening" id="degrees">90°</output></div>
      <div class="camera">
        <button id="top" title="View from above">
          <svg viewBox="0 0 20 20"><path d="M3 3h14v14H3z M3 9h14M10 9v8"/></svg>Top</button>
        <button id="reset" title="Reset the camera and opening">
          <svg viewBox="0 0 20 20"><path d="M3 3v5h5M3.5 8a7 7 0 1 1 1 6"/></svg>Reset</button>
      </div>
      <div class="foot">
        <span id="poseStatus"></span>
        <button id="walls" aria-pressed="true" hidden>Hide walls</button>
      </div>
    </div>
    <div class="transport">
      <button id="play" aria-label="Play motion" title="Play motion" disabled>
        <svg viewBox="0 0 20 20"><path id="playIcon" d="M6 3 17 10 6 17Z"/></svg>
      </button>
      <div class="timeline">
        <input id="opening" aria-label="Shelf opening angle" type="range" min="90" max="270" value="90" step="1" disabled>
        <div class="presets">
          <button data-pose="90">90° <span>Inside</span></button>
          <button data-pose="180">180° <span>Straight</span></button>
          <button data-pose="270">270° <span>Outside</span></button>
        </div>
      </div>
    </div>
  </section>
  <aside>
    <div class="eyebrow label">Symmetric motion</div>
    <h1>Clearance review</h1>
    <p id="dimensions"></p>
    <div class="statuses">
      <div>Wing clearance <strong id="self"></strong></div>
      <div>Wall clearance on path <strong id="wall"></strong></div>
      <div>Hardware fit <strong id="hardware"></strong></div>
    </div>
    <section id="room">
      <h2>Wall distance <span id="interval"></span></h2>
      <div id="graph" hidden>
        <svg id="chart" viewBox="0 0 300 105" role="img" aria-label="Required distance by opening angle and available wall distance">
          <path d="M1 15H299M1 52H299M1 89H299" stroke="#e5e7e3" fill="none"/>
          <path id="area" fill="#dceae4" opacity=".72"/>
          <path id="curve" fill="none" stroke="#1b695d" stroke-width="2.25"/>
          <path id="limit" stroke="#bb5734" stroke-dasharray="5 4" stroke-width="1.6"/>
          <path id="cursor" stroke="#354440" stroke-width="1"/>
          <circle id="peakDot" r="4.5" fill="#b5502d" stroke="white" stroke-width="1.5"/>
        </svg>
        <div class="legend"><span>Required</span><span>Available</span></div>
      </div>
      <dl id="distances"></dl>
      <p id="explanation"></p>
      <div class="actions">
        <button id="peak" hidden></button>
        <button id="end">Show end</button>
      </div>
      <button id="change">Set up another check <span aria-hidden="true">↗</span></button>
    </section>${verdict?'<p>'+(stack?'Original cap layout':'Pivot dimensions')+' · <b>'+verdict+'</b><br><a style="color:var(--pine)" href="../engineering/shelf-review.html">Open panel drawings &amp; pivot review ↗</a></p>':''}${stack?
      '<p>Three-washer proposal · <b>'+stack+'</b><br><a style="color:var(--pine)" href="../engineering/pivot-review.html">Compare the pivot assembly ↗</a><br>The scene keeps the original shaft and caps. Physical support is unverified.</p>':''}${joints?
      '<p>Paired blind dowels · <b>'+joints+'</b><br><a style="color:var(--pine)" href="../engineering/joinery-review.html">Review the joints and holes ↗</a><br>This preview keeps the original panels. The bored panels are a separate proposal.</p>':''}${study?
      '<p><b>'+study+'</b><br><a style="color:var(--pine)" href="../engineering/stock-review.html">Review materials and hardware ↗</a><br>Separate studies. Check the proposed changes before combining them.</p>':''}
    <details>
      <summary>Design &amp; evidence</summary>
      <dl id="details"></dl>
      <p>Ideal rigid wings with equal turns. Wall contact is allowed. Bearings, stops, baseboards, loads and stability are unverified. ${printNote} No production release.</p>
    </details>
    <small>Drag to orbit · Scroll or pinch to zoom</small>
  </aside>
</main>
<dialog id="scenarioDialog">
  <form id="scenarioForm">
    <h2>New wall check</h2>
    <p>Use the same reviewed shelf. Supply the perpendicular distance from the pivot to each wall of a right-angle corner. Both distances must be equal.</p>
    <label>Distance to each wall (mm)<input type="number" min="0" step="any" id="distance" placeholder="Leave blank to skip"></label>
    <label>Check from 90° to<input type="number" min="90" max="270" step="any" id="until" required></label>
    <p>Return the downloaded JSON to your agent for a new calculation. This page keeps its original results.${study?' This export covers placement only. Resubmit each engineering proposal separately.':joints?' This export covers placement only. Supply all joint and pivot declarations again.':stack?' This export covers placement only. Supply the sleeve and washer specifications separately.':verdict?' This export covers placement only. Supply any pivot candidate separately.':''}</p>
    <div class="actions"><button id="cancel" type="button">Cancel</button><button type="submit" class="solid">Export request</button></div>
  </form>
</dialog>`

const styles = `
:root{font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:#20332e;background:#f7f7f4;--muted:#63716e;--line:#dde1dc;--pine:#175f52;--orange:#b5502d;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}body,h1,h2,dl,dd{margin:0}[hidden]{display:none!important}
header,.camera,.foot,.actions,.statuses div,dl div,.legend,.transport,.presets,h2,#change{display:flex;align-items:center}
header{height:64px;padding:0 3%;gap:12px;border-bottom:1px solid var(--line);background:#fff}
header strong{font-size:17px;letter-spacing:-.5px}.logo{flex:none}
.divider{height:20px;border-left:1px solid var(--line);margin:0 6px}
#name{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.draft,.label{font-size:11px;text-transform:uppercase;letter-spacing:1.5px;font-weight:650}
.draft{margin-left:auto;color:#875324;white-space:nowrap}.label{color:var(--muted)}
main{display:grid;grid-template-columns:minmax(0,1fr) clamp(345px,29vw,427px);height:calc(100vh - 64px);height:calc(100dvh - 64px)}
.studio{display:grid;grid-template-rows:minmax(0,1fr) auto;min-height:0}
.viewport{position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 35%,#fcfcf8,#eeefea)}
#view{display:block;width:100%;height:100%;touch-action:none;cursor:grab}#view:active{cursor:grabbing}
#loading{position:absolute;top:45%;padding:20px;left:10%;right:10%;text-align:center;background:#fff}
.angle,.camera,.foot{position:absolute;top:24px}.angle,.foot{left:28px}.camera,.foot{right:28px;gap:7px}
.angle{pointer-events:none}.angle output{display:block;font-size:clamp(34px,4vw,56px);letter-spacing:-2px;line-height:1.12;font-weight:550}
.foot{top:auto;bottom:18px;justify-content:space-between;pointer-events:none}
.foot button{pointer-events:auto}
#poseStatus{font-size:13px;font-weight:600;background:#ffffffeb;padding:7px 12px;border-radius:5px}
#poseStatus[data-status=FAIL]{color:#a13a24;background:#fce6dc}
button,input{font:inherit;color:inherit}
button{background:white;cursor:pointer;border:1px solid #d5dad5;border-radius:8px;padding:9px 13px;font-size:13px;font-weight:600}
button:hover{background:#f5f8f5;border-color:#92aba0}button:disabled{opacity:.45;cursor:wait}
:focus-visible{outline:3px solid #d47853;outline-offset:3px}
button svg{width:17px;height:17px;vertical-align:-4px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;margin-right:6px}
.transport{gap:25px;padding:18px 5% 14px;background:#fff;border-top:1px solid var(--line)}
#play,.solid,#peak{background:var(--pine);color:white;border-color:var(--pine)}
#play{width:48px;height:48px;border-radius:50%;padding:0;flex:none}
#play svg{width:22px;height:22px;fill:white;stroke:none;margin:0;vertical-align:middle}
#play:hover,.solid:hover,#peak:hover{background:#11453e}
.timeline{flex:1;min-width:0}#opening{margin:0;width:100%;accent-color:var(--pine);height:28px;display:block;cursor:pointer}
.presets,.statuses div,dl div,h2,#change{justify-content:space-between}
.presets button{border:0;padding:6px 1px;color:var(--muted);min-height:32px}
.presets button[aria-pressed=true]{color:var(--pine);text-decoration:underline;text-underline-offset:5px}
aside{padding:30px clamp(22px,2.35vw,36px);background:#fff;overflow:auto;border-left:1px solid var(--line)}
.eyebrow{color:var(--pine)}h1{font-size:28px;letter-spacing:-1px;line-height:1.25;margin:6px 0}
p,small{color:var(--muted);font-size:14px;margin:6px 0 16px}small{font-size:12px}
.statuses,details{border-block:1px solid var(--line);padding:13px 0;margin:18px 0}
.statuses div{padding:6px 0}.statuses strong{font-size:11px;letter-spacing:.7px;text-transform:uppercase;border-radius:5px;background:#edefed;color:#626967;padding:4px 9px}
.statuses [data-status=PASS]{color:var(--pine);background:#e1f2eb}
.statuses [data-status=FAIL]{color:#a13a24;background:#fce6dc}
h2{font-size:17px;letter-spacing:-.4px;margin-bottom:9px}#interval{font-size:13px;color:var(--muted);font-weight:500;letter-spacing:0}
#chart{width:100%;height:106px;display:block}.legend{justify-content:center;gap:20px;font-size:12px;color:var(--muted);margin:1px 0 14px}
.legend span:before{content:'';display:inline-block;width:16px;border-top:2px solid var(--pine);vertical-align:middle;margin-right:6px}
.legend span+span:before{border-color:var(--orange);border-top-style:dashed}
dl div{gap:14px;margin:7px 0;font-size:14px}dt{color:var(--muted)}dd{font-weight:600;text-align:right}
#explanation{margin-top:14px}#explanation[data-status=FAIL]{color:#963e23}
.actions{gap:8px}.actions button{flex:1;padding-inline:7px;min-height:42px}
#change{width:100%;margin-top:10px;color:var(--pine);border:0;padding:9px 0}#change span{font-size:18px}
summary{cursor:pointer;font-weight:600;list-style:none}summary::-webkit-details-marker{display:none}summary::after{content:"+";float:right}details[open] summary::after{content:"−"}#details{margin:14px 0}#details div{display:block}#details dd{overflow-wrap:anywhere;text-align:left;font:12px/1.5 monospace}
dialog{width:min(92%,420px);border:0;border-radius:16px;color:inherit;padding:28px}
dialog::backdrop{background:#1c2f2a66}dialog h2{font-size:22px}dialog label{display:block;font-size:14px;font-weight:600}
dialog input{display:block;width:100%;margin:6px 0 16px;padding:10px;border:1px solid #abc0b7;border-radius:6px;font-size:16px}
@media(max-width:780px){
 header{height:52px;padding:0 16px;gap:7px}header strong{font-size:16px}.divider,#name{display:none}
 main{display:block;height:auto}.studio{height:clamp(394px,62vh,655px);height:clamp(394px,62svh,655px)}
 .angle,.camera{top:15px}.camera,.foot{right:14px}.angle,.foot{left:14px}.foot{bottom:10px}
 .camera button,.foot button{padding:8px 10px}.transport{gap:14px;padding:10px 16px 6px}
 .presets button{font-size:12px;padding-bottom:10px}#play{width:43px;height:43px}
 aside{padding:23px 20px;border-left:0;border-top:1px solid var(--line)}h1{font-size:24px}
 .statuses{padding:8px 0}.statuses div{padding:5px 0}#poseStatus{font-size:12px}
}
@media(max-width:410px){.presets button span{display:none}.camera button svg{display:none}}
@media(max-width:340px){.angle output{font-size:27px}.camera button{padding:7px 9px}}
@media(min-width:781px) and (max-height:530px){main{height:530px}}
`

// Serialized with the shared inlined Three.js loader. No host calls or
// engineering decisions are made in the browser.
async function mountShelf({THREE,GLTFLoaderClass,OrbitControlsClass,payload,dec}) {
  const {motion,meta}=payload
  const {result,scenario,frames}=motion
  const el=id=>document.getElementById(id)
  const text=(id,value)=>{el(id).textContent=value}
  const fmt=(v,precision=2)=>{
    const rounded=Number(v.toFixed(precision))
    return rounded===0&&v!==0?v.toExponential(3):String(rounded)
  }
  const mm=n=>fmt(n,3)+' mm'
  const row=(list,key,value)=>{
    const div=document.createElement('div')
    const dt=document.createElement('dt'),dd=document.createElement('dd')
    dt.textContent=key
    dd.textContent=value
    div.append(dt,dd)
    el(list).append(div)
  }
  const status=(id,value)=>{
    text(id,{PASS:'Pass',FAIL:'Fail',NOT_RUN:'Not run'}[value])
    el(id).dataset.status=value
  }
  const wall=scenario.inside_corner_axis_distance_mm
  const checked=frames.filter(f=>f.in_range)
  const end=scenario.end_deg
  const params=meta.parameters
  const presets=[...document.querySelectorAll('[data-pose]')]
  const opening=el('opening')
  text('name',meta.title)
  text('dimensions',mm(params.height_mm)+' high · '+params.opening_count+' openings per wing')
  text('interval','90° – '+fmt(end)+'°')
  status('self',result.self_check)
  status('wall',result.wall_check)
  status('hardware',result.hardware_check)
  el('explanation').dataset.status=result.wall_check
  for(const [key,value] of [
    ['Project',meta.title],['Reviewed',meta.reviewedAt],['Revision',motion.revision_sha256],
    ['Job',motion.job_id],['Scenario SHA-256',motion.scenario_sha256],
    ['Model SHA-256',meta.sha256],['Calculation',motion.algorithm_id+' · '+motion.algorithm_version],
    ['Overlap gap',mm(result.self_clearance_mm.overlap_gap_mm)],
    ['Radial gap',mm(result.self_clearance_mm.radial_gap_mm)]
  ])row('details',key,value)

  // Plot only supplied samples. Neither the plotted polyline nor the
  // interpolated display angle determines the continuous clearance verdict.
  const peak=result.max_at_opening_deg
  const chartX=angle=>6+288*(angle-90)/(end-90||1)
  if(result.wall_check==='NOT_RUN'){
    text('explanation','No wall distance supplied. Enter the distance from the pivot to each wall to check the full path.')
  }else{
    const required=result.minimum_equal_wall_distance_for_path_mm
    const chartY=value=>97-87*value/Math.max(required,wall)
    const curve=checked.map(f=>[chartX(f.opening_deg),chartY(f.pose_required_mm)].join(',')).join(' L')
    el('graph').hidden=checked.length<2
    el('curve').setAttribute('d','M'+curve)
    el('area').setAttribute('d','M'+curve+' V97 H6 Z')
    el('limit').setAttribute('d','M6 '+chartY(wall)+' H294')
    el('peakDot').setAttribute('cx',chartX(peak))
    el('peakDot').setAttribute('cy',chartY(required))
    row('distances','Available per wall',mm(wall))
    row('distances','At '+fmt(end)+'°',mm(result.end_pose_distance_required_mm))
    row('distances','Peak along path',mm(required))
    el('peak').hidden=false
    el('end').hidden=peak===end
    el('walls').hidden=false
    text('peak','Peak at '+fmt(peak)+'°')
    if(result.wall_check==='FAIL'){
      text('explanation','Collision at '+fmt(peak)+'°. Move the pivot out along the corner bisector by '+mm(result.move_out_along_bisector_mm)+' before adding a margin.')
    }else{
      text('explanation','The ideal path fits. The check allows contact and includes no installation margin.')
    }
  }

  let angle=90,playing=false,direction=1,last=0
  const dialog=el('scenarioDialog')
  el('change').onclick=()=>{
    el('distance').value=wall??''
    el('until').value=end
    if(playing)select(angle)
    dialog.showModal()
  }
  el('cancel').onclick=()=>dialog.close()
  el('scenarioForm').onsubmit=event=>{
    event.preventDefault()
    const next={path:scenario.path,start_deg:scenario.start_deg,end_deg:el('until').valueAsNumber}
    if(el('distance').value!=='')next.inside_corner_axis_distance_mm=el('distance').valueAsNumber
    const request={run_id:meta.runId,revision_sha256:motion.revision_sha256,provider_id:'cadquery.assembly',
      capability_id:'geometry.assembly',motion_scenario:next,print_scale:meta.prototype.scale}
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(request,null,2)],{type:'application/json'}))
    link.download='shelf-wall-check.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),2000)
    dialog.close()
  }

  const canvas=el('view')
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=THREE.PCFSoftShadowMap
  const scene=new THREE.Scene()
  const gltf=await new GLTFLoaderClass().parseAsync(dec(payload.model.base64).buffer,'')
  const model=gltf.scene
  const groups={}
  for(const key of ['L','R','C']){
    const group=model.getObjectByName(key)
    if(!group||group.children.length!==motion.groups[key].length||
       group.children.some((node,i)=>node.name!==motion.groups[key][i]))throw Error('Unexpected group '+key)
    groups[key]=group
  }
  scene.add(model)
  model.traverse(node=>{
    if(!node.isMesh)return
    node.castShadow=node.receiveShadow=true
    for(const mat of [node.material].flat()){
      mat.metalness=0
      mat.roughness=.78
    }
  })
  const size=new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3())
  const span=Math.max(size.x,size.y,size.z)
  const centre=new THREE.Vector3(0,size.y/2,0)
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,span/1000,span*20)
  const controls=new OrbitControlsClass(camera,canvas)
  controls.enablePan=false
  controls.minZoom=.35
  controls.maxZoom=7
  scene.add(new THREE.HemisphereLight(0xfffcf3,0xe3ddd1,1.95))
  const sun=new THREE.DirectionalLight(0xfff1da,2.35)
  sun.position.set(-1.6,3.2,2.1).multiplyScalar(span)
  sun.castShadow=true
  sun.shadow.mapSize.set(1024,1024)
  Object.assign(sun.shadow.camera,{left:-span,right:span,bottom:-span,top:span,near:span,far:7*span})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias=-.00035
  sun.shadow.normalBias=span*.002
  scene.add(sun)
  const fill=new THREE.DirectionalLight(0xf6ffff,1.1)
  fill.position.set(2,1,-1)
  scene.add(fill)
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(span*5,span*5),new THREE.ShadowMaterial({opacity:.12}))
  ground.rotation.x=-Math.PI/2
  ground.position.y=-span*.0005
  ground.receiveShadow=true
  scene.add(ground)
  const grid=new THREE.GridHelper(span*2.2,22,0xc2c9c1,0xd0d5cf)
  grid.material.transparent=true
  grid.material.opacity=.43
  grid.material.depthWrite=false
  grid.position.y=-span*.001
  scene.add(grid)
  const walls=new THREE.Group()
  for(const spec of motion.walls){
    const geo=new THREE.PlaneGeometry(spec.width_m,spec.height_m)
    const wallMesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0x8faea5,side:THREE.DoubleSide,
      transparent:true,opacity:.18,depthWrite:false}))
    wallMesh.position.fromArray(spec.position_m)
    wallMesh.quaternion.fromArray(spec.quaternion)
    wallMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({color:0x73958e,transparent:true,opacity:.63})))
    walls.add(wallMesh)
  }
  scene.add(walls)

  let dirty=true,topView=false
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false)
    const aspect=w/h
    const width=size.x+size.z*.25
    const height=topView?size.x:(size.y+.42*size.x)
    const extent=Math.max(height,width/aspect)*(w<500?.64:.59)
    camera.left=-extent*aspect
    camera.right=extent*aspect
    camera.top=extent
    camera.bottom=-extent
    camera.updateProjectionMatrix()
    dirty=true
  }
  function view(above){
    topView=above
    ground.visible=!above
    for(const plane of walls.children){
      const border=plane.children[0]
      border.material.depthTest=!above
      border.renderOrder=above?1:0
    }
    camera.zoom=1
    camera.position.set(...(above?[0,1,.00001]:[.22,.4,1])).normalize().multiplyScalar(span*4).add(centre)
    controls.target.copy(centre)
    controls.update()
    resize()
  }
  controls.addEventListener('change',()=>{dirty=true})
  new ResizeObserver(resize).observe(canvas)
  view(false)

  const q=new THREE.Quaternion()
  function display(a){
    angle=a
    const i=frames.findIndex(f=>f.opening_deg>=a)
    const right=frames[i]
    const exact=right.opening_deg===a
    const left=exact?right:frames[i-1]
    const t=exact?0:(a-left.opening_deg)/(right.opening_deg-left.opening_deg)
    for(const key of ['L','R','C']){
      const rotation=groups[key].quaternion.fromArray(left.quaternions[key])
      if(!exact)rotation.slerp(q.fromArray(right.quaternions[key]),t)
    }
    opening.value=String(a)
    opening.setAttribute('aria-valuetext',fmt(a)+' degrees')
    text('degrees',fmt(a,playing?0:2)+'°')
    for(const button of presets)button.setAttribute('aria-pressed',String(Number(button.dataset.pose)===a))
    el('cursor').setAttribute('d',a>end?'':'M'+chartX(a)+' 4 V100')
    const current=el('poseStatus')
    // Pin the live label to checked frames. Never round a transition
    // across the wall boundary or extend it beyond the supplied path.
    current.dataset.status=left.pose_wall_check===right.pose_wall_check?left.pose_wall_check:''
    current.textContent=a>end?'Outside checked path':wall===undefined?'Walls unchecked':
      !current.dataset.status?'Near wall boundary':current.dataset.status==='FAIL'?'Pose hits wall':'Pose fits'
    for(const plane of walls.children){
      const hit=current.dataset.status==='FAIL'
      plane.material.color.set(hit?0xd35a31:0x8faea5)
      plane.children[0].material.color.set(hit?0xa6351a:0x518074)
    }
    dirty=true
  }
  function play(active){
    playing=active
    last=0
    const label=active?'Pause motion':'Play motion'
    el('play').setAttribute('aria-label',label)
    el('play').title=label
    el('playIcon').setAttribute('d',active?'M5 3H9V17H5ZM12 3H16V17H12Z':'M6 3 17 10 6 17Z')
  }
  function select(a){
    play(false)
    display(a)
  }
  opening.disabled=el('play').disabled=false
  opening.oninput=()=>select(opening.valueAsNumber)
  for(const button of presets)button.onclick=()=>select(Number(button.dataset.pose))
  el('top').onclick=()=>view(true)
  el('reset').onclick=()=>{
    if(!walls.visible)el('walls').click()
    view(false)
    select(90)
    direction=1
  }
  el('walls').onclick=()=>{
    walls.visible=!walls.visible
    el('walls').setAttribute('aria-pressed',String(walls.visible))
    text('walls',walls.visible?'Hide walls':'Show walls')
    dirty=true
  }
  el('peak').onclick=()=>select(peak)
  el('end').onclick=()=>select(end)
  el('play').onclick=()=>{
    if(playing){select(angle);return}
    if(angle===270)direction=-1
    if(angle===90)direction=1
    play(true)
  }
  function frame(now){
    if(playing){
      const next=angle+direction*Math.min(last?now-last:0,100)*.026
      last=now
      if(next>=270||next<=90)direction=next>=270?-1:1
      display(Math.max(90,Math.min(270,next)))
    }
    if(dirty){
      renderer.render(scene,camera)
      dirty=false
    }
    requestAnimationFrame(frame)
  }
  select(90)
  el('loading').hidden=true
  requestAnimationFrame(frame)
}
