// Two coextensive, fixed, non-load-bearing panels with two registration dowels.
// A plan must specify the actual bonding conditions. Never infer load capacity.
import {requireValue as check} from './dimensions.mjs'
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const frame=[[1,0,0],[0,1,0],[0,0,1]]
const close=n=>Number(n.toFixed(6))
export function pairSpec({inputs,parts,interfaces}){
  const js=Object.values(inputs.connections??{})
  if(js.length!==2||Object.keys(inputs.parts).length!==2||inputs.motions?.length||
    !js.every(j=>j.method==='dowel'&&j.preinstall?.limit))return null
  const boards=js[0].parts.map(id=>inputs.parts[id])
  const [a,b]=boards,[w,h,z]=a.size_mm
  if(!same(a.origin_mm,[0,0,0])||!same(b.origin_mm,[0,0,z])||!boards.every(p=>p.profile.type==='box'&&
    same(p.axes,frame)&&p.size_mm[0]===w&&p.size_mm[1]===h&&!p.holes?.length&&!p.machining?.length&&
    p.material===a.material&&p.process===a.process&&p.thicknessTolerance>0&&Number.isFinite(p.thicknessTolerance)&&
    p.id.length<=12)||!js.every(j=>same(j.parts,js[0].parts)&&same(j.faces,['z_max','z_min'])&&j.preinstall.part===a.id&&
    /^[A-Za-z0-9_-]{1,6}$/.test(j.id)&&j.anchor_mm[1]===js[0].anchor_mm[1]&&j.tolerance_mm>0&&
    j.side_gap_mm>=4*j.tolerance_mm&&j.bottom_gap_mm>3*j.tolerance_mm&&
    Number(j.preinstall.limit.max_exposure_mm)>=close(j.engagement_mm[1]+j.tolerance_mm)&&
    Number(j.preinstall.limit.min_depth_mm)<=close(j.engagement_mm[1]+j.bottom_gap_mm-j.tolerance_mm)&&
    interfaces.find(f=>f.id===j.id)?.axial?.status==='PASS'))return null
  const plates=boards.map((p,i)=>({...p,holes:parts[p.id].machining.map(op=>{
    const j=inputs.connections[op.joint],t=j.tolerance_mm
    return {id:j.id,x:op.center_mm[0],y:op.center_mm[1],diameter:op.diameter_mm,depth:op.depth_mm,
      face:i?'B':'A',through:false,tolerance:t,depthTolerance:t,diameterTolerance:t}
  })}))
  return {plates,js,interfaces}
}
