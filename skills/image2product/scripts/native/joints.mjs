import {closure,mm} from './dimensions.mjs'
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const positive=x=>Number.isFinite(x)&&x>0&&x<=10000
const pair=a=>Array.isArray(a)&&a.length===2&&a.every(positive)

// The anchor is on the first face. Its world position determines the other cut.
export function machineAssembly({parts:original,connections={}}){
  const parts=structuredClone(original),fits=[]
  for(const [id,j] of Object.entries(connections)){
    function check(test,error){if(!test)throw Error(error+' '+id)}
    const pin=j.method==='dowel'
    check(j.id===id&&(pin||j.method==='mortise_tenon')&&j.parts.length===2&&j.parts[0]!==j.parts[1]&&
      j.parts.every(k=>Object.hasOwn(original,k)),'INVALID_JOINT')
    const [a,b]=j.parts.map(k=>parts[k])
    const {anchor_mm:xy,tolerance_mm:t,side_gap_mm:g,bottom_gap_mm:bottom,engagement_mm:e}=j
    const depths=pin?e:[e,e],size=pin?[j.diameter_mm,j.diameter_mm]:j.size_mm
    check(pair(depths)&&pair(size)&&pair(xy)&&[g,t,bottom].every(x=>Number.isFinite(x)&&x>=0&&x<=100)&&
      Math.min(g,bottom)>=2*t&&Math.min(...depths,...size)>2*t,'NEGATIVE_WORST_CASE_CLEARANCE')
    check(j.faces.length===2&&j.faces.every(f=>['z_max','z_min'].includes(f)),'INVALID_MATING_FACES')
    const signs=j.faces.map(f=>f==='z_max'?1:-1)
    const z=[a,b].map((p,i)=>signs[i]>0?p.size_mm[2]:0)
    const [u,v,w]=a.axes,normal=w.map(x=>x*signs[0])
    const world=a.origin_mm.map((x,i)=>x+u[i]*xy[0]+v[i]*xy[1]+w[i]*z[0])
    const delta=world.map((x,i)=>x-b.origin_mm[i])
    const [x,y,h]=b.axes.map(ax=>dot(delta,ax))
    check(Math.abs(dot(normal,b.axes[2])+signs[1])<1e-10&&Math.abs(h-z[1])<=1e-6,'MISALIGNED_MATING_PLANES')
    const align=Math.abs(dot(u,b.axes[0]))
    check(pin||Math.min(align,1-align)<1e-12,'RECTANGULAR_JOINT_AXES_MUST_ALIGN')
    let axial
    if(pin){
      const key='Pin_'+id,r=size[0]/2
      check(!Object.hasOwn(parts,key)&&typeof j.material==='string'&&j.material.trim(),'INVALID_PIN')
      if(j.position_error_mm!==undefined)check(j.position_error_mm.length===2&&
        j.position_error_mm.every(d=>Number.isFinite(d)&&d>=0)&&
        j.position_error_mm[0]+j.position_error_mm[1]<=2*(g-2*t),'POSITION_OFFSET_EXCEEDS_CLEARANCE')
      if(j.preinstall!==undefined){
        const i=j.parts.indexOf(j.preinstall.part)
        check(i!==-1&&Number.isFinite(j.preinstall.exposed_mm)&&Math.abs(j.preinstall.exposed_mm-depths[1-i])<=1e-6,'WRONG_EXPOSURE')
        const {limit}=j.preinstall
        if(limit){
          const nominal=String(depths[1-i]+bottom)
          check(mm(limit.min_depth_mm)>0n&&mm(limit.max_exposure_mm)>=mm(String(j.preinstall.exposed_mm))&&
            mm(limit.min_depth_mm)<=mm(nominal),'INVALID_AXIAL_LIMITS')
          axial={...closure({exposure:[String(j.preinstall.exposed_mm),limit.max_exposure_mm],
            depth:[nominal,limit.min_depth_mm],allowed_mm:limit.allowed_mm}),allowed_mm:limit.allowed_mm,receiver:j.parts[1-i]}
        }
      }
      parts[key]={id:key,profile:{type:'cylinder'},material:j.material,size_mm:[...size,e[0]+e[1]],
        axes:[u,v.map(n=>n*signs[0]),normal],origin_mm:world.map((p,i)=>p-normal[i]*e[0]-r*(u[i]+signs[0]*v[i]))}
    }
    for(const [i,p] of [a,b].entries()){
      const center=i?[x,y]:xy,add=!pin&&!i
      const depth=depths[i]+(add?0:bottom)
      const span=(i&&align<0.5?[...size].reverse():size).map(d=>d+(add?0:2*g))
      check(add||depth+2*t<p.size_mm[2],'INSUFFICIENT_BOTTOM_WEB')
      check(center.every((c,k)=>c>span[k]/2+t&&c<p.size_mm[k]-span[k]/2-t),'JOINT_OUTSIDE_STOCK')
      const ops=p.machining??=[]
      check(ops.length<16,'PART_MACHINING_LIMIT')
      ops.push({joint:id,kind:pin?'hole':add?'tenon':'mortise',center_mm:center,face:j.faces[i],depth_mm:depth,
        ...(pin?{diameter_mm:span[0]}:{size_mm:span})})
    }
    fits.push({id,...(axial?{axial}:{}),parts:j.parts,anchor_world_mm:world,minimum_side_gap_mm:g-2*t,minimum_bottom_gap_mm:bottom-2*t})
  }
  return {parts,fits}
}
