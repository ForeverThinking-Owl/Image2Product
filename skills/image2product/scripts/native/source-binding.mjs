// Match unmachined stock surfaces independently of triangulation. Require a closed,
// consistently oriented boundary with two caps and coverage of every side wall.
import {requireValue as check} from './dimensions.mjs'
import {hash} from './cad.mjs'
const eps=.001
const near=(u,v)=>Math.abs(u-v)<=eps
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
const digest=v=>hash(JSON.stringify(v))
function verifyStock(part,tri,rings=[]){
  const {origin_mm:o,axes=[[1,0,0],[0,1,0],[0,0,1]],size_mm:[w,h,t],profile}=part
  const shape=profile.type==='box'?[[0,0],[w,0],[w,h],[0,h]]:profile.points_mm
  check(['polygon','box'].includes(profile.type)&&shape.length<=1024,'UNSUPPORTED_STOCK_PROFILE')
  const loops=[shape,...rings]
  const wall=loops.flatMap((loop,n)=>loop.map(([x,y],i)=>{
    const [a,b]=loop[(i+1)%loop.length],len=Math.hypot(a-x,b-y)
    check(len>eps,'DEGENERATE_PROFILE')
    return {x,y,u:(a-x)/len,v:(b-y)/len,len,area:0}
  }))
  const target=loops.reduce((s,l,n)=>s+(n?-1:1)*Math.abs(l.reduce((m,[x,y],i)=>{
    const [a,b]=l[(i+1)%l.length]
    return m+x*b-y*a
  },0)/2),0)
  const edges=new Map(),caps=[0,0]
  let volume=0
  for(let i=0;i<tri.length;i+=9){
    const points=[i,i+3,i+6].map(j=>axes.map(ax=>dot(sub(tri.slice(j,j+3),o),ax)))
    const keys=points.map(p=>p.map(x=>Math.round(x*10000)).join(','))
    for(const [j,a] of keys.entries()){
      const b=keys[(j+1)%3],key=a<b?a+'|'+b:b+'|'+a
      check(a!==b&&(!edges.has(key)||edges.get(key)===b),'INVALID_STOCK_EDGE')
      edges.set(key,edges.has(key)?null:a)
    }
    const [a,b,c]=points,normal=cross(sub(b,a),sub(c,a))
    const area=Math.hypot(...normal)/2
    check(area>1e-8,'EMPTY_STOCK_FACE')
    volume+=dot(a,normal)/6
    const end=[0,t].findIndex(z=>points.every(p=>near(p[2],z)))
    if(end>=0)caps[end]+=area
    else{
      const face=wall.find(({x,y,u,v,len})=>points.every(([a,b,z])=>{
        const q=(a-x)*u+(b-y)*v
        return q>=-eps&&q<=len+eps&&z>=-eps&&z<=t+eps&&near((a-x)*v,(b-y)*u)
      }))
      check(face,'STOCK_CONTOUR_MISMATCH '+part.id)
      face.area+=area
    }
  }
  const agrees=(m,n)=>Math.abs(m-n)<=Math.max(.001,n*2e-5)
  check([...edges.values()].every(v=>v===null)&&caps.every(v=>agrees(v,target))&&
    wall.every(s=>Math.abs(s.area-s.len*t)<=Math.max(.0003*t,s.len*t*2e-5))&&agrees(Math.abs(volume),target*t),'STOCK_VOLUME_MISMATCH')
  return {volume_mm3:Math.abs(volume),triangles:tri.length/9}
}
export function bindStock(captured,stock,files,rings={}){
  const ids=Object.keys(stock)
  check(Object.keys(captured.parts).length===ids.length,'STOCK_COUNT')
  const links={}
  for(const id of ids){
    const owned=captured.parts[id],part=stock[id]
    check(owned?.meshes&&owned.material===part.material&&owned.process===part.process&&
      (!part.role||owned.role===part.role),'STOCK_SEMANTICS_MISMATCH')
    links[id]={...verifyStock(part,captured.triangles[id],rings[id]),mesh_sha256:owned.mesh_sha256,meshes:owned.meshes,
      role:owned.role,stock_sha256:digest(part),through_sha256:rings[id]?digest(rings[id]):undefined}
  }
  return {scope:Object.keys(rings).length?'THROUGH_BORED_STOCK':'PRE_MACHINING_STOCK',links,files:Object.fromEntries(Object.entries(files)
    .filter(([k])=>k.includes('/host-')).map(([k,v])=>[k,hash(v)]))}
}
export function validateLocks(old,data,requested=[]){
  const contract=old?.locks??[]
  check(Array.isArray(requested)&&requested.length<=64,'INVALID_LOCKS')
  const keys=[...new Set([...contract,...requested])]
  const select=(d,key)=>{
    check(typeof key==='string'&&/^(width_mm|depth_mm|height_mm|dividers|(?:outline|floor|opening):[A-Za-z][A-Za-z0-9_-]{0,63})$/.test(key),'INVALID_LOCK')
    if(key.startsWith('opening:')){
      const cell=d.assembly?.cells?.find(c=>c.id===key.slice(8))
      check(cell,'PROTECTED_OPENING_MISSING')
      return cell.height
    }
    if(key.startsWith('floor:')){
      const foot=d.assembly?.boards.find(p=>p.id===key.slice(6))
      check(foot?.floor?.length,'PROTECTED_FOOT_MISSING')
      return foot.floor
    }
    if(key.startsWith('outline:')){
      const part=d.parts[key.slice(8)]
      check(part?.profile,'PROTECTED_OUTLINE_MISSING')
      return {profile:part.profile,size:part.size_mm,origin:part.origin_mm,axes:part.axes}
    }
    if(key==='dividers')return d.inputs.dividers
    return +d.dimensions_mm[['width_mm','depth_mm','height_mm'].indexOf(key)].toFixed(5)
  }
  for(const key of keys){
    const next=select(data,key)
    check(next!==undefined&&(!contract.includes(key)||digest(select(old,key))===digest(next)),'PROTECTED_DESIGN_CHANGED')
  }
  return keys
}
