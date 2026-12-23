import {exact,range,requireValue as check,scaled} from './dimensions.mjs'
import {faceContacts,spatial} from './spatial.mjs'

const axes=['x','y','z']
const modes=['min','max','center','before','after']
const xyz=fn=>Object.fromEntries(axes.map((k,i)=>[k,fn(k,i)]))
function list(a,lo,hi=lo){check(Array.isArray(a)&&a.length>=lo&&a.length<=hi);return a}
function sum(a){
  const {ticks,number}=scaled(a)
  return number(ticks.reduce((s,x)=>s+x,0n))
}
function at(parent,k,w,mode,offset){
  const d=parent.size_mm[k]-w
  return sum([parent.origin_mm[k],{min:0,max:d,center:d/2,before:-w,after:parent.size_mm[k]}[mode],offset])
}
function extent(parts){
  const origin_mm=xyz(k=>Math.min(...parts.map(p=>p.origin_mm[k])))
  const envelope_mm=xyz(k=>Math.max(...parts.map(p=>p.origin_mm[k]+p.size_mm[k]))-origin_mm[k])
  return {origin_mm,envelope_mm}
}
const pair=(a,b)=>[a,b].sort().join(':')
function layout({definition,values_mm:v}){
  exact(definition,['members','arcs','clearances'])
  const params=new Set(['width','height','depth']),rows=new Map(),order=new Set(),busy=new Set()
  const id=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,39}$/.test(s)
  function expression(s){
    if(s==='0')return ()=>0
    check(typeof s==='string'&&s.length<=128&&/^-?[a-z][a-z0-9_]{0,39}(?:[+-][a-z][a-z0-9_]{0,39}){0,7}$/.test(s),'invalid expression')
    const terms=[...s.matchAll(/([+-]?)([a-z][a-z0-9_]*)/g)]
    for(const [,,key] of terms)params.add(key)
    check(params.size<=64)
    return ()=>sum(terms.map(([,sign,key])=>sign==='-'?-v[key]:v[key]))
  }
  for(const m of list(definition.members,2,64)){
    exact(m,['id','size','relative_to','align','offset'])
    check(id(m.id)&&id(m.relative_to)&&m.id!=='envelope'&&!rows.has(m.id)&&list(m.align,3).every(a=>modes.includes(a)))
    rows.set(m.id,{...m,size:list(m.size,3).map(expression),offset:list(m.offset,3).map(expression)})
  }
  function visit(k){
    if(order.has(k)||k==='envelope')return
    check(rows.has(k)&&!busy.has(k),'Missing anchor or cycle: '+k)
    busy.add(k)
    visit(rows.get(k).relative_to)
    order.add(k)
  }
  for(const k of rows.keys())visit(k)
  const arcs=new Set()
  for(const edge of list(definition.arcs,0,512)){
    const [a,b]=list(edge,2)
    check(id(a)&&id(b)&&a!==b&&rows.has(a)&&rows.has(b)&&!arcs.has(a+':'+b))
    arcs.add(a+':'+b)
  }
  const gaps=list(definition.clearances,0,128).map(g=>{
    exact(g,['from','to','axis','minimum'])
    check(rows.has(g.from)&&rows.has(g.to)&&g.from!==g.to&&axes.includes(g.axis))
    return {...g,minimum:expression(g.minimum)}
  })
  check(v&&typeof v==='object'&&!Array.isArray(v))
  for(const [k,x] of Object.entries(v)){check(params.has(k));range(x,0)}
  const missing_parameters=[...params].filter(k=>!Object.hasOwn(v,k)).sort()
  if(missing_parameters.length)return {missing_parameters}
  const envelope_mm={x:v.width,y:v.depth,z:v.height}
  const boxes=new Map([['envelope',{origin_mm:xyz(()=>0),size_mm:envelope_mm}]])
  const ground_ids=[]
  try{
    check(Math.min(...Object.values(envelope_mm))>=1e-6,'Nonpositive envelope')
    for(const key of order){
      const m=rows.get(key),parent=boxes.get(m.relative_to)
      const size_mm=xyz((k,i)=>range(m.size[i]()))
      const origin_mm=xyz((k,i)=>{
        const pos=at(parent,k,size_mm[k],m.align[i],m.offset[i]())
        check(pos>=-1e-7&&pos+size_mm[k]<=envelope_mm[k]+1e-7,'Outside envelope along '+k+': '+key)
        return pos
      })
      if(Math.abs(origin_mm.z)<=1e-7)ground_ids.push(key)
      boxes.set(key,{id:key,origin_mm,size_mm})
    }
    boxes.delete('envelope')
    const parts=[...boxes.values()],bounds=extent(parts)
    for(const k of axes)check(Math.abs(bounds.origin_mm[k])<=1e-7&&Math.abs(bounds.origin_mm[k]+bounds.envelope_mm[k]-envelope_mm[k])<=1e-7,
      'Unfilled overall span along '+k)
    const {contacts}=faceContacts({parts},64)
    const faces=new Set(contacts.map(c=>pair(c.from,c.to))),edges=new Set()
    const reachable=new Set(ground_ids),out=new Map([...order].map(k=>[k,[]]))
    for(const [a,b] of definition.arcs)if(faces.has(pair(a,b))){edges.add(pair(a,b));out.get(a).push(b)}
    for(const k of reachable)for(const n of out.get(k))reachable.add(n)
    const {components}=spatial['geometry.contact_graph']({nodes:[...order],edges:[...edges].map(s=>s.split(':'))})
    const clearances=gaps.map(({from,to,axis,minimum})=>({from,to,axis,minimum_mm:minimum(),
      actual_mm:sum([boxes.get(to).origin_mm[axis],-boxes.get(from).origin_mm[axis],-boxes.get(from).size_mm[axis]])}))
    return {envelope_mm,parts,ground_ids,components,reachable_ids:[...reachable].sort(),contacts,clearances}
  }catch(e){return {geometry_error:e.message}}
}
function stack(spec){
  exact(spec,['core_mm','build','thicknesses_mm'])
  const core=list(spec.core_mm,3).map(n=>range(n,.1)),mode=spec.build
  check(typeof mode==='string'&&/^(wrap|[xyz]_(min|max))$/.test(mode))
  const t=list(spec.thicknesses_mm,0,6).map(x=>range(x,.1,1000))
  const total=sum(t),wrap=mode==='wrap'
  const layers=[0,...t].map((thickness_mm,i)=>{
    const depth=sum(t.slice(0,i))
    const origin_mm=xyz((k,j)=>wrap||mode===k+'_min'?total-depth:
      mode===k+'_max'&&i?core[j]+sum(t.slice(0,i-1)):0)
    const size_mm=xyz((k,j)=>wrap?core[j]+2*depth:mode[0]===k&&i?thickness_mm:core[j])
    return {origin_mm,size_mm,thickness_mm,offset_mm:depth}
  })
  return {layers,size_mm:xyz((k,j)=>core[j]+(wrap?2*total:mode[0]===k?total:0))}
}
function layers({base,sections,instances}){
  list(base,0,63)
  if(base.length)faceContacts({parts:base},63)
  const boxes=new Map(base.map(p=>[p.id,p]))
  check(!boxes.has('origin')&&sections&&typeof sections==='object'&&!Array.isArray(sections))
  const stacks=new Map(list(Object.entries(sections),1,32).map(([k,v])=>[k,stack(v)]))
  const valid=k=>typeof k==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)&&!['origin','structure_assembly','constructor','prototype'].includes(k)
  const pending=new Map(),resolved=[]
  for(const item of list(instances,1,32)){
    exact(item,['id','component','relative_to','align','offset_mm'])
    check(valid(item.id)&&!pending.has(item.id)&&!boxes.has(item.id)&&valid(item.component)&&stacks.has(item.component))
    pending.set(item.id,item)
  }
  check(new Set(instances.map(i=>i.component)).size===stacks.size)
  let solid_count=base.length
  while(pending.size){
    const item=[...pending.values()].find(x=>x.relative_to==='origin'||boxes.has(x.relative_to))
    check(item,'Missing anchor or cycle')
    const {id,align,relative_to:ref}=item,{size_mm,layers}=stacks.get(item.component)
    pending.delete(id)
    solid_count+=layers.length
    check(solid_count<=64)
    const offset=list(item.offset_mm,3).map(x=>range(x,-1e5))
    list(align,3)
    let origin_mm=xyz(()=>0)
    if(ref==='origin')check(!boxes.size&&align.every(a=>a==='min')&&offset.every(x=>x===0))
    else{
      const parent=boxes.get(ref)
      const m=align.map(a=>{check([...modes,'gap_after','gap_before'].includes(a));return a.replace(/^gap_/,'')})
      const [i]=list(m.flatMap((a,j)=>['before','after'].includes(a)?[j]:[]),1)
      origin_mm=xyz((k,j)=>at(parent,k,size_mm[k],m[j],offset[j]))
      if(m[i]===align[i])check(offset[i]===0)
      else{
        check(offset[i]*(m[i]==='after'?1:-1)>0)
        check(axes.every((k,j)=>i===j||Math.min(origin_mm[k]+size_mm[k],parent.origin_mm[k]+parent.size_mm[k])>
          Math.max(origin_mm[k],parent.origin_mm[k])))
      }
    }
    boxes.set(id,{id,origin_mm,size_mm})
    resolved.push({...item,size_mm,origin_mm,layers:layers.map(l=>({...l,origin_mm:xyz(k=>origin_mm[k]+l.origin_mm[k])}))})
  }
  const parts=[...boxes.values()],{contacts}=faceContacts({parts},64)
  const pairs=new Set(contacts.map(c=>pair(c.from,c.to)))
  for(const p of resolved)check(p.relative_to==='origin'||p.align.some(a=>a.startsWith('gap_'))||pairs.has(pair(p.id,p.relative_to)))
  const bounds=extent(parts)
  check(Math.max(...Object.values(bounds.envelope_mm))<=1e5)
  return {...bounds,contacts,instances:resolved,solid_count}
}
export const layoutMethods={'geometry.member_layout':layout,'manufacturing.layered_assembly':layers}
