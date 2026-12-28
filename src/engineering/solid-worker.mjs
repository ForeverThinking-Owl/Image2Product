// Each job owns its OCCT heap and virtual filesystem. No host paths or scripts are accepted.
import {meshCoordinateBudget} from './solid.mjs'
import {candidatePairs,mayIntersect} from './broad-phase.mjs'
import {machineAssembly} from './joints.mjs'
import {brepBounds,tessellation} from './cad.mjs'
import {parentPort,workerData} from 'node:worker_threads'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const engine='replicad-opencascadejs'
const check=(value,code)=>{if(!value)throw Error(code)}
const near=(a,b)=>Math.abs(a-b)<=Math.max(1e-6,1e-7*Math.max(Math.abs(a),Math.abs(b)))
const point=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6)
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0)
const axis=[[1,0,0],[0,1,0],[0,0,1]]

async function run({parts:raw,connections,relations=[],contacts=[],motions=[],sections=[],readback}){
  const {parts,fits}=machineAssembly({parts:raw,connections})
  const ids=Object.keys(parts)
  check(ids.length&&ids.every(k=>/^[\w-]{1,64}$/.test(k)&&parts[k].id===k),'INVALID_SOLID_IDS')
  check(contacts.length<=64&&motions.length<=16,'JOB_LIMIT')
  const oc=await require(engine)({print:()=>{},printErr:()=>{}})
  const status=oc.IFSelect_ReturnStatus.IFSelect_RetDone
  const progress=()=>new oc.Message_ProgressRange()
  const common=(a,b)=>new oc.BRepAlgoAPI_Common(a,b).Shape()
  function children(s,kind){
    const it=new oc.TopExp_Explorer(s,oc.TopAbs_ShapeEnum['TopAbs_'+kind])
    const items=[]
    for(;it.More();it.Next())items.push(it.Current())
    return items
  }
  function mass(s,surface=false){
    const p=new oc.GProp_GProps()
    if(surface)oc.BRepGProp.SurfaceProperties(s,p,false,false)
    else oc.BRepGProp.VolumeProperties(s,p,true,false,false)
    return p.Mass()
  }
  function validate(s,id){
    const shells=children(s,'SHELL')
    check(children(s,'SOLID').length===1&&shells.length&&shells.every(sh=>oc.BRep_Tool.IsClosed(sh))&&
      new oc.BRepCheck_Analyzer(s).IsValid()&&mass(s)>1e-6,'INVALID_SOLID '+id)
  }
  function build({origin_mm:o,size_mm:d,axes:u=axis,profile={type:'box'},holes=[],machining=[],drills=[],recess},delta=[0,0,0]){
    check(!recess&&machining.length<=16&&['box','bezier','polygon','cylinder','revolve'].includes(profile.type)&&point(o)&&point(d)&&d.every(x=>x>0)&&holes.length<=128,'UNSUPPORTED_SOLID')
    check(u.length===3&&u.every(point)&&u.every((v,i)=>u.every((w,j)=>Math.abs(dot(v,w)-Number(i===j))<1e-10))&&
      u[0].every((x,i)=>Math.abs(x-u[1][(i+1)%3]*u[2][(i+2)%3]+u[1][(i+2)%3]*u[2][(i+1)%3])<1e-10),'INVALID_FRAME')
    function frame(x,y,z){
      const p=o.map((a,i)=>a+delta[i]+x*u[0][i]+y*u[1][i]+z*u[2][i])
      return new oc.gp_Ax2(new oc.gp_Pnt(...p),new oc.gp_Dir(...u[2]),new oc.gp_Dir(...u[0]))
    }
    let shape
    if(profile.type==='box')shape=new oc.BRepPrimAPI_MakeBox(frame(0,0,0),...d).Shape()
    else if(profile.type==='revolve'){
      const coord=([r,z])=>frame(d[0]/2+r,d[1]/2,z).Location()
      const points=profile.section_mm.map(coord)
      const wire=new oc.BRepBuilderAPI_MakeWire()
      for(let i=0;i<points.length-1;i++){
        const c=profile.controls_mm[i]
        if(!c)wire.Add(new oc.BRepBuilderAPI_MakeEdge(points[i],points[i+1]).Edge())
        else {
          const poles=new oc.NCollection_Array1_gp_Pnt(1,4)
          const edge=[points[i],...c.map(coord),points[i+1]]
          edge.forEach((p,j)=>poles.SetValue(j+1,p))
          wire.Add(new oc.BRepBuilderAPI_MakeEdge(new oc.Geom_BezierCurve(poles)).Edge())
        }
      }
      const face=new oc.BRepBuilderAPI_MakeFace(wire.Wire(),true).Face()
      const center=frame(d[0]/2,d[1]/2,0).Location()
      shape=new oc.BRepPrimAPI_MakeRevol(face,new oc.gp_Ax1(center,new oc.gp_Dir(...u[2])),true).Shape()
    }
    else if(profile.type==='cylinder'){
      check(d[0]===d[1],'INVALID_CYLINDER')
      shape=new oc.BRepPrimAPI_MakeCylinder(frame(d[0]/2,d[0]/2,0),d[0]/2,d[2]).Shape()
    }else{
      const curved=profile.type==='bezier'
      const pts=curved?profile.path:profile.points_mm
      check(Array.isArray(pts)&&pts.length<=(curved?64:1024)&&pts.length>=3&&pts.every(p=>Array.isArray(p)&&p.length===2&&
        p.every((x,j)=>Number.isFinite(x)&&x>=0&&x<=(curved?1:d[j]))),'INVALID_PROFILE')
      if(curved)check(pts.length>=7&&pts.length%3===1&&pts.at(-1).every((x,j)=>x===pts[0][j]),'OPEN_CURVE')
      const points=pts.map(([x,y])=>frame(curved?x*d[0]:x,curved?y*d[1]:y,0).Location())
      const wire=new oc.BRepBuilderAPI_MakeWire()
      if(curved){
        for(let i=0;i<pts.length-1;i+=3){
          const poles=new oc.NCollection_Array1_gp_Pnt(1,4)
          for(let j=0;j<4;j++)poles.SetValue(j+1,points[i+j])
          wire.Add(new oc.BRepBuilderAPI_MakeEdge(new oc.Geom_BezierCurve(poles)).Edge())
        }
      }else for(let i=0;i<points.length;i++)
        wire.Add(new oc.BRepBuilderAPI_MakeEdge(points[i],points[(i+1)%points.length]).Edge())
      const face=new oc.BRepBuilderAPI_MakeFace(wire.Wire(),true).Face()
      shape=new oc.BRepPrimAPI_MakePrism(face,new oc.gp_Vec(...u[2].map(x=>x*d[2]))).Shape()
    }
    if(drills.length){
      check(drills.length<=80&&!delta.some(Boolean),'INVALID_DRILL_SET')
      const group=new oc.TopoDS_Compound(),builder=new oc.TopoDS_Builder()
      builder.MakeCompound(group)
      let removal=0
      for(const {start,axis,depth,diameter,head} of drills){
        check(point(start)&&point(axis)&&dot(axis,axis)===1&&[diameter,depth].every(v=>v>0&&v<=500),'INVALID_DRILL')
        const center=new oc.gp_Pnt(...start),normal=new oc.gp_Dir(...axis)
        const radial=axis.findIndex(v=>v===0)
        check(radial>=0,'INVALID_AXIS')
        const r=diameter/2,R=(head??diameter)/2,h=R-r
        check(h>=0&&h<depth,'INVALID_COUNTERSINK')
        removal+=Math.PI*(r*r*depth+h*h*(R+2*r)/3)
        if(!h){
          builder.Add(group,new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(center,normal),r,depth).Shape())
          continue
        }
        const section=[[0,0],[R,0],[r,h],[r,depth],[0,depth]].map(([a,b])=>
          new oc.gp_Pnt(...start.map((v,i)=>v+axis[i]*b+(i===radial?a:0))))
        const loop=new oc.BRepBuilderAPI_MakeWire()
        for(const [i,p] of section.entries())loop.Add(new oc.BRepBuilderAPI_MakeEdge(p,section[(i+1)%section.length]).Edge())
        const face=new oc.BRepBuilderAPI_MakeFace(loop.Wire(),true).Face()
        builder.Add(group,new oc.BRepPrimAPI_MakeRevol(face,new oc.gp_Ax1(center,normal),true).Shape())
      }
      const next=new oc.BRepAlgoAPI_Cut(shape,group).Shape()
      check(near(mass(shape)-mass(next),removal),'INCOMPLETE_DRILL_SET')
      shape=next
    }
    if(profile.corner_radius_mm!=null){
      const radius=profile.corner_radius_mm
      check(profile.type==='box'&&radius>0&&radius<Math.min(d[0],d[1])/2,'INVALID_FILLET')
      const fil=new oc.BRepFilletAPI_MakeFillet(shape,oc.ChFi3d_FilletShape.ChFi3d_Rational)
      const selected=new Set()
      for(const edge of children(shape,'EDGE')){
        const [a,b]=children(edge,'VERTEX').map(v=>oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)))
        const delta=[a.X()-b.X(),a.Y()-b.Y(),a.Z()-b.Z()]
        const projection=delta.reduce((v,x,i)=>v+x*u[2][i],0)
        if(Math.abs(Math.abs(projection)-d[2])>1e-6)continue
        const mid=[a.X()+b.X(),a.Y()+b.Y(),a.Z()+b.Z()].map(v=>v.toFixed(6)).join(',')
        if(selected.has(mid))continue
        selected.add(mid)
        fil.Add(radius,oc.TopoDS.Edge(edge))
      }
      check(selected.size===4,'FILLET_EDGES')
      fil.Build(progress())
      check(fil.IsDone(),'FILLET_FAILED')
      shape=fil.Shape()
    }
    for(const op of machining){
      const {kind,center_mm:[x,y],face,depth_mm:depth}=op
      check(['tenon','mortise','hole','slot'].includes(kind)&&['z_min','z_max'].includes(face)&&
        [x,y,depth].every(Number.isFinite)&&depth>0,'INVALID_MACHINING')
      const add=kind==='tenon',high=face==='z_max'
      const z=add?(high?d[2]:-depth):(high?d[2]-depth:0)
      const [w,h]=kind==='hole'?[op.diameter_mm,op.diameter_mm]:op.size_mm
      check([w,h].every(v=>Number.isFinite(v)&&v>0)&&x>w/2&&y>h/2&&x<d[0]-w/2&&y<d[1]-h/2&&
        (add||depth<d[2]),'OUTSIDE_STOCK')
      const tool=kind==='hole'?new oc.BRepPrimAPI_MakeCylinder(frame(x,y,z),w/2,depth).Shape():
        new oc.BRepPrimAPI_MakeBox(frame(x-w/2,y-h/2,z),w,h,depth).Shape()
      const next=add?new oc.BRepAlgoAPI_Fuse(shape,tool).Shape():new oc.BRepAlgoAPI_Cut(shape,tool).Shape()
      check(near((mass(next)-mass(shape))*(add?1:-1),mass(tool)),'INCOMPLETE_MACHINING')
      shape=next
    }
    for(const {x,y,diameter,depth,face,through} of holes){
      check([x,y,diameter,depth].every(Number.isFinite)&&diameter>0&&depth>0&&
        Math.min(x,d[0]-x,y,d[1]-y)>diameter/2&&['A','B'].includes(face)&&
        (through===true?depth===d[2]:through===false&&depth<d[2]),'INVALID_HOLE')
      const cutter=new oc.BRepPrimAPI_MakeCylinder(frame(x,y,face==='A'?d[2]-depth:0),diameter/2,depth).Shape()
      const cut=new oc.BRepAlgoAPI_Cut(shape,cutter).Shape()
      check(near(mass(shape)-mass(cut),Math.PI*diameter**2*depth/4),'INCOMPLETE_CUT')
      shape=cut
    }
    return shape
  }
  function tessellate(shapes){
    const triangles={}
    let budget=meshCoordinateBudget
    for(const [id,s] of shapes){
      new oc.BRepMesh_IncrementalMesh(s,tessellation.linear_mm,tessellation.relative,tessellation.angular_rad,false)
      const points=[]
      for(const face of children(s,'FACE')){
        const loc=new oc.TopLoc_Location()
        const mesh=oc.BRep_Tool.Triangulation(oc.TopoDS.Face(face),loc,0)
        check(mesh&&mesh.NbTriangles()>0,'MISSING_TRIANGULATION')
        const order=face.Orientation()===oc.TopAbs_Orientation.TopAbs_REVERSED?[1,3,2]:[1,2,3]
        const tr=loc.Transformation()
        for(let i=1;i<=mesh.NbTriangles();i++){
          check((budget-=9)>=0,'MESH_LIMIT')
          const triangle=mesh.Triangle(i)
          for(const j of order){
            const point=mesh.Node(triangle.Value(j)).Transformed(tr)
            points.push(point.X(),point.Y(),point.Z())
          }
        }
      }
      triangles[id]=new Float64Array(points)
    }
    return triangles
  }
  const originals=new Map(ids.map(k=>[k,build(parts[k])]))
  if (workerData.preview) {
    const report=ids.map(id=>{
      const s=originals.get(id)
      validate(s,id)
      return {id,bounds_mm:brepBounds(oc,s),volume_mm3:mass(s)}
    })
    return {triangles:tessellate(originals),report}
  }
  let bytes=readback
  if(!bytes){
    const writer=new oc.STEPControl_Writer()
    for(const [id,s] of originals){
      validate(s,id)
      check(writer.Transfer(s,oc.STEPControl_StepModelType.STEPControl_AsIs,true,progress())===status,'STEP_TRANSFER '+id)
    }
    check(writer.Write('assembly.step')===status,'STEP_WRITE')
    // Neutralize only the variable writer timestamp before rereading the saved bytes.
    const raw=Buffer.from(oc.FS.readFile('assembly.step')).toString('latin1')
    bytes=Buffer.from(raw.replace(/(FILE_NAME\s*\(\s*'[^']*'\s*,\s*')\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/,(_,prefix)=>prefix+'2000-01-01T00:00:00'),'latin1')
    oc.FS.writeFile('assembly.step',bytes)
  }else{
    check(bytes instanceof Uint8Array,'INVALID_STEP')
    oc.FS.writeFile('assembly.step',bytes)
  }
  const reader=new oc.STEPControl_Reader()
  check(reader.ReadFile('assembly.step')===status&&reader.TransferRoots()===ids.length,'STEP_ROOTS')
  check(children(reader.OneShape(),'SOLID').length===ids.length,'STEP_COUNT')
  const loaded=new Map(),report=[]
  for(const [i,id] of ids.entries()){
    const s=reader.Shape(i+1),a=originals.get(id)
    validate(s,id)
    const volume=mass(a),area=mass(a,true),overlap=mass(common(a,s))
    check(near(volume,mass(s))&&near(area,mass(s,true))&&near(volume,overlap),'STEP_MISMATCH '+id)
    loaded.set(id,s)
    let center_mm
    if(parts[id].drills){
      const props=new oc.GProp_GProps()
      oc.BRepGProp.VolumeProperties(s,props,true,false,false)
      const c=props.CentreOfMass()
      center_mm=[c.X(),c.Y(),c.Z()]
    }
    const bounds_mm=brepBounds(oc,s)
    report.push({id,center_mm,bounds_mm,volume_mm3:volume,read_mm3:mass(s),common_mm3:overlap,area_mm2:area})
  }
  const total=ids.length*(ids.length-1)/2
  let exact=0
  for (const [a,b] of candidatePairs(report)) {
    exact++
    check(mass(common(loaded.get(a.id),loaded.get(b.id)))<=1e-6,'INTERFERENCE '+a.id+' '+b.id)
  }
  const interference={total,exact,culled:total-exact}
  const areas=new Map()
  function areaBetween(a,b){
    const key=[a,b].sort().join('/')
    if(!areas.has(key)){
      let area=0
      for(const f of children(loaded.get(a),'FACE'))for(const g of children(loaded.get(b),'FACE'))
        area+=mass(common(f,g),true)
      areas.set(key,area)
    }
    return areas.get(key)
  }
  for(const fit of fits){
    fit.contact_mm2=areaBetween(...fit.parts)
    check(fit.contact_mm2>1e-6,'CONTACT_LOST '+fit.id)
    fit.gap_mm=0
    fit.status='CHECK_FIT'
    fit.method=connections[fit.id].method
  }
  // Measure only requested interfaces. Contact uses the STEP faces, not
  // bounding spheres or the largest diameter of either profile.
  const measuredRelations=relations.map(({kind,parts:pair,tolerance_mm,require_contact})=>{
    check(pair.length===2&&pair.every(id=>loaded.has(id)),'INVALID_INTERFACE')
    const [a,b]=pair.map(id=>raw[id])
    const contact_mm2=areaBetween(...pair)
    const result={kind,parts:pair,contact_mm2,status:'UNVERIFIED'}
    if(kind==='contact')return {...result,status:contact_mm2>1e-6?'PASS':'FAIL'}
    if(![a,b].every(p=>['cylinder','revolve'].includes(p.profile.type)))return {...result,reason:'AXIS_UNDEFINED'}
    const axes=[a,b].map(({axes:[u,v,n],size_mm:[w,h,d],origin_mm:o})=>({
      point_mm:o.map((x,i)=>x+(w*u[i]+h*v[i])/2),direction:n,length_mm:d}))
    const [p,q]=axes,dir=p.direction
    const delta=q.point_mm.map((x,i)=>x-p.point_mm[i])
    const t=dot(delta,dir),cos=Math.min(1,Math.max(-1,dot(dir,q.direction)))
    const end=t+cos*q.length_mm
    const gap=Math.max(Math.min(t,end)-p.length_mm,-Math.max(t,end))
    const offset_mm=Math.hypot(...delta.map((x,i)=>x-t*dir[i]))
    const angular=Math.acos(Math.abs(cos))
    Object.assign(result,{axes,offset_mm,angle_deg:angular*180/Math.PI,axial_gap_mm:Math.max(0,gap),
      axial_overlap_mm:Math.max(0,Math.min(p.length_mm,Math.max(t,end))-Math.max(0,Math.min(t,end)))})
    if(!Number.isFinite(tolerance_mm)||tolerance_mm<0)return {...result,reason:'RADIAL_TOLERANCE_REQUIRED'}
    const far=Math.hypot(...delta.map((x,i)=>x+q.length_mm*q.direction[i]-end*dir[i]))
    return {...result,tolerance_mm,max_offset_mm:Math.max(offset_mm,far),require_contact:!!require_contact,
      status:Math.max(offset_mm,far)>tolerance_mm||require_contact&&contact_mm2<=1e-6?'FAIL':'PASS'}
  })
  const contactAreas=contacts.map(({a,b,area_mm2})=>{
    check(a!==b&&loaded.has(a)&&loaded.has(b)&&area_mm2>0,'INVALID_CONTACT')
    const sum=areaBetween(a,b)
    check(near(sum,area_mm2)&&sum>1e-6,'CONTACT_LOST '+a+' '+b)
    return {a,b,area_mm2:sum}
  })
  check(sections.length<=32,'SECTION_LIMIT')
  const slices=sections.map(({part,origin,normal})=>{
    check(loaded.has(part)&&point(origin)&&point(normal)&&dot(normal,normal)>0,'INVALID_SECTION')
    const plane=new oc.gp_Pln(new oc.gp_Pnt(...origin),new oc.gp_Dir(...normal))
    const section=new oc.BRepAlgoAPI_Section(loaded.get(part),plane,true).Shape()
    return {part,origin,normal,edges:children(section,'EDGE').length}
  })
  const boxes=new Map(report.map(r=>[r.id,r.bounds_mm]))
  const collisions=[]
  for(const {id,parts:moving,delta_mm,steps} of motions){
    check(point(delta_mm)&&Number.isInteger(steps)&&steps>0&&steps<=128&&moving.length&&moving.every(k=>loaded.has(k)),'INVALID_MOTION')
    const group=new Set(moving)
    for(let i=1;i<=steps;i++)for(const k of moving){
      const s=build(parts[k],delta_mm.map(x=>x*i/steps))
      const box=brepBounds(oc,s)
      for(const [other,b] of loaded)if(!group.has(other)&&mayIntersect(box,boxes.get(other))){
        const volume=mass(common(s,b))
        if(volume>1e-6)collisions.push({code:'MOTION_COLLISION',id,step:i,steps,k,other,volume_mm3:volume})
      }
    }
  }
  return {triangles:tessellate(loaded),report,interference,fits,relations:measuredRelations,sections:slices,contacts:contactAreas,collisions,motion_scope:'DISCRETE_TRANSLATION_ONLY',step:bytes}
}
run(workerData.input).then(value=>{
  // A small STEP can reside in a pooled Buffer which Node disallows transferring.
  const buffers=Object.values(value.triangles).map(t=>t.buffer)
  if(value.step){
    value.step=Uint8Array.from(value.step)
    buffers.push(value.step.buffer)
  }
  parentPort.postMessage({value},buffers)
})
  .catch(error=>parentPort.postMessage({error:String(error.message||'GEOMETRY_FAILED').slice(0,150)}))
