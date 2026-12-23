import {requireValue as check,exact,range,integer,scaled} from './dimensions.mjs'
const axes=['x','y','z']
const list=(v,min,max)=>{check(Array.isArray(v)&&v.length>=min&&v.length<=max);return v}
const abs=n=>n<0n?-n:n

function topology({nodes,edges}){
  list(nodes,1,64)
  check(nodes.every(k=>typeof k==='string'&&/^[\w][\w.-]{0,79}$/.test(k)))
  const adj=new Map(nodes.map(k=>[k,new Set()]))
  check(adj.size===nodes.length)
  for(const pair of list(edges,0,2016)){
    const [a,b]=list(pair,2,2)
    check(adj.has(a)&&adj.has(b)&&a!==b&&!adj.get(a).has(b),'invalid graph edge')
    adj.get(a).add(b)
    adj.get(b).add(a)
  }
  const order=new Map(),low=new Map(),cuts=new Set(),groups=[],bridges=[]
  function visit(k,parent){
    low.set(k,order.size)
    order.set(k,order.size)
    groups.at(-1).push(k)
    let children=0
    for(const n of [...adj.get(k)].sort()){
      if(n===parent)continue
      if(order.has(n))low.set(k,Math.min(low.get(k),order.get(n)))
      else{
        children++
        visit(n,k)
        low.set(k,Math.min(low.get(k),low.get(n)))
        if(low.get(n)>order.get(k))bridges.push([k,n].sort())
        if(parent&&low.get(n)>=order.get(k))cuts.add(k)
      }
    }
    if(!parent&&children>1)cuts.add(k)
  }
  for(const k of [...nodes].sort())if(!order.has(k)){groups.push([]);visit(k)}
  return {components:groups,connected:groups.length===1,bridges:bridges.sort(),articulation_nodes:[...cuts].sort(),
    degree:Object.fromEntries(nodes.map(k=>[k,adj.get(k).size])),cycle_rank:edges.length-nodes.length+groups.length}
}
export function faceContacts({parts},max=16){
  const seen=new Set(),contacts=[]
  for(const p of list(parts,1,max)){
    exact(p,['id','origin_mm','size_mm'])
    check(typeof p.id==='string'&&/^[\w-][\w.-]{0,79}$/.test(p.id)&&!p.id.endsWith('.')&&!seen.has(p.id))
    seen.add(p.id)
    exact(p.origin_mm,axes)
    exact(p.size_mm,axes)
    for(const k of axes){range(p.origin_mm[k],-1e5);range(p.size_mm[k])}
  }
  for(const [i,a] of parts.entries())for(const b of parts.slice(i+1)){
    const faces=axes.map(axis=>({axis,min_mm:Math.max(a.origin_mm[axis],b.origin_mm[axis]),
      max_mm:Math.min(a.origin_mm[axis]+a.size_mm[axis],b.origin_mm[axis]+b.size_mm[axis])}))
    const open=faces.filter(f=>f.max_mm-f.min_mm>1e-7)
    const flat=faces.find(f=>Math.abs(f.max_mm-f.min_mm)<=1e-7)
    check(open.length<3,'interfering parts '+a.id+' / '+b.id)
    if(flat&&open.length===2)contacts.push({from:a.id,to:b.id,normal_axis:flat.axis,
      coordinate_mm:(flat.max_mm+flat.min_mm)/2,area_mm2:open.reduce((n,r)=>n*(r.max_mm-r.min_mm),1),face_bounds:open})
  }
  return {contacts,authority:'CALCULATED',note:'Nominal contact surfaces only. No fastener design, physical contact or load rating is established.'}
}

// Intersect strict time intervals using integer cross products. Mere contact is allowed.
function overlaps([a,b],[c,d],v){
  let lo=0n,L=1n,hi=1n,H=1n
  for(let i=0;i<3;i++){
    if(!v[i]){
      if(b[i]<=c[i]||a[i]>=d[i])return false
      continue
    }
    const k=abs(v[i]),x=v[i]>0n?c[i]-b[i]:a[i]-d[i],y=v[i]>0n?d[i]-a[i]:b[i]-c[i]
    if(x*L>lo*k){lo=x;L=k}
    if(y*H<hi*k){hi=y;H=k}
    if(lo*H>=hi*L)return false
  }
  return true
}
function matrix({mover,obstacles,workspace,offsets}){
  const point=v=>list(v,3,3).map(n=>BigInt(integer(n,-1e14,1e14)))
  function box(v){
    const [a,b]=list(v,2,2).map(point)
    check(a.every((x,i)=>x<b[i]))
    return [a,b]
  }
  const body=box(mover),fixed=list(obstacles,0,128).map(box),room=workspace===null?null:box(workspace)
  const hits=[],outside=[]
  for(const v of list(offsets,1,6).map(point)){
    hits.push(fixed.flatMap((b,i)=>overlaps(body,b,v)?[i]:[]))
    outside.push(!!room&&v.some((x,i)=>body[0][i]+(x<0n?x:0n)<room[0][i]||body[1][i]+(x>0n?x:0n)>room[1][i]))
  }
  return {hits,outside}
}
function motion({boxes,motion:m}){
  const values=list(boxes,2,16).flatMap(p=>{
    exact(p,['origin_mm','size_mm'])
    return [...list(p.origin_mm,3,3).map(x=>range(x,-1e5)),...list(p.size_mm,3,3).map(x=>range(x))]
  })
  if(Object.hasOwn(m,'axis')){
    exact(m,['axis','travel_mm'])
    check(axes.includes(m.axis)&&range(m.travel_mm,-1e5)!==0)
    values.push(m.travel_mm)
  }else{
    exact(m,['x_edge','y_edge','direction'])
    check(Object.values(m).every(n=>n===1||n===-1))
  }
  const {ticks,number}=scaled(values)
  const [a,...fixed]=boxes.map((_,i)=>{
    const lo=ticks.slice(6*i,6*i+3)
    return [lo,lo.map((x,j)=>x+ticks[6*i+j+3])]
  })
  if(m.axis){
    const v=axes.map(k=>k===m.axis?ticks.at(-1):0n)
    return {obstructions:fixed.flatMap((b,i)=>overlaps(a,b,v)?[i+1]:[]),poses:1,travel_mm:v.map(number)}
  }
  const px=a[Number(m.x_edge>0)][0],py=a[Number(m.y_edge>0)][1]
  // Nine rational rotations about a vertical edge, using half-angle tangent i/8.
  function hit(b,i){
    if(a[0][2]>=b[1][2]||a[1][2]<=b[0][2])return false
    const n=BigInt(i*m.direction),c=64n-n*n,s=16n*n,q=64n+n*n
    const corners=([l,h])=>[[l[0],l[1]],[l[0],h[1]],[h[0],l[1]],[h[0],h[1]]]
    const left=corners(a).map(([x,y])=>[c*(x-px)-s*(y-py),s*(x-px)+c*(y-py)])
    const right=corners(b).map(([x,y])=>[q*(x-px),q*(y-py)])
    return [[1n,0n],[0n,1n],[c,s],[-s,c]].every(([u,v])=>{
      const project=points=>points.map(([x,y])=>x*u+y*v).sort((a,b)=>a<b?-1:a>b?1:0)
      const A=project(left),B=project(right)
      return A[0]<B[3]&&B[0]<A[3]
    })
  }
  return {obstructions:fixed.flatMap((b,i)=>Array.from({length:9},(_,k)=>k).some(k=>hit(b,k))?[i+1]:[]),
    poses:9,pivot_mm:[number(px),number(py),number(a[0][2]+a[1][2])/2],angle_deg:90*m.direction}
}
export const spatial={'geometry.contact_graph':topology,'geometry.face_contacts':faceContacts,
  'geometry.box_motion':motion,'geometry.sweep_matrix':matrix}
