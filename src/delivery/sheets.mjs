// Draw in the local frame of the frozen declaration, never from world AABB sizes.
const num=x=>Number(x.toFixed(6))
const fmt=v=>v.map(num).join(' x ')
function polycurve(points,controls={}){
  const out=[points[0]]
  for(let i=1;i<points.length;i++){
    const a=points[i-1],d=points[i],pair=controls[i-1]
    if(pair)for(let j=1;j<48;j++){
      const t=j/48,u=1-t
      out.push(a.map((x,k)=>u**3*x+3*u*u*t*pair[0][k]+3*u*t*t*pair[1][k]+t**3*d[k]))
    }
    out.push(d)
  }
  return out
}
// Row keys include the part because hole IDs are local.
const field=value=>String(value).replace(/[|%\[\]\s]/gu,c=>encodeURIComponent(c))
export const boreRow=(part,h)=>'BORE['+[part,h.id,h.face,h.x,h.y,h.diameter,h.through?'THRU':'BLIND',h.depth].map(field).join('|')+']'

function pattern(points){
  const axis=key=>[...new Set(points.map(p=>p[key]))].sort((a,b)=>a-b)
  const xs=axis('x'),ys=axis('y')
  const regular=a=>a.every((v,i)=>!i||Math.abs(v-a[0]-i*(a[1]-a[0]))<1e-8)
  if(xs.length*ys.length!==points.length||!regular(xs)||!regular(ys)||
    new Set(points.map(p=>p.x+','+p.y)).size!==points.length)return 'Individual positions'
  const step=a=>a.length>1?num(a[1]-a[0]):'-'
  return 'First XY '+xs[0]+', '+ys[0]+'    Columns x rows '+xs.length+' x '+ys.length+'    Pitch XY '+step(xs)+', '+step(ys)
}

export async function sheets({pdfDoc,white,headers,font,fontBold,accent,dark,muted,drawSafeText,modelSnap,activeCand,report,revNum,project_id}){
  const probes=[],tokens=[],parts=Object.values(modelSnap.parts)
  let page
  const line=(x,y,u,v,color=dark,thickness=.8)=>page.drawLine({start:{x,y},end:{x:u,y:v},color,thickness})
  const text=(s,x,y,size=9,color=dark,max=804-x,bold=false)=>{
    const f=bold?fontBold:font
    page.drawText(String(s),{x,y,size:Math.min(size,max/f.widthOfTextAtSize(String(s),1)),color,font:f})
  }
  const start=title=>{
    page=pdfDoc.addPage([841.89,595.28])
    headers.push({page,title})
    text('R'+revNum+'   /   '+project_id+'    |    mm    |    NOT TO SCALE    |    REVIEW ONLY    |    no production authorization',36,516,9,accent)
  }
  const dimension=(x,y,u,v,label)=>{
    line(x,y,u,v,accent)
    for(const [a,b] of [[x,y],[u,v]])line(a-3,b-3,a+3,b+3,accent)
    text(label,(x+u)/2+(x===u?6:-6),(y+v)/2+5,9,accent)
  }
  for(let first=0;first<parts.length;first+=12){
    start('GA   /   Assembly location key   /   XY plan')
    text('WORLD  +X right   +Y up   /   STEP solid extents   /   callouts match parts list order',36,489,10,accent)
    const bounds=report.members.map(r=>r.bounds_mm)
    const lo=[0,1].map(k=>Math.min(...bounds.map(b=>b[k])))
    const hi=[3,4].map(k=>Math.max(...bounds.map(b=>b[k])))
    const scale=Math.min(375/(hi[0]-lo[0]),290/(hi[1]-lo[1]))
    const x=v=>55+(v-lo[0])*scale,y=v=>145+(v-lo[1])*scale
    for(const b of bounds)page.drawRectangle({x:x(b[0]),y:y(b[1]),width:(b[3]-b[0])*scale,height:(b[4]-b[1])*scale,borderColor:muted,borderWidth:.7})
    parts.slice(first,first+12).forEach(({id,origin_mm},j)=>{
      const b=report.members.find(r=>r.id===id).bounds_mm,row=455-26*j
      const u=x((b[0]+b[3])/2),v=y((b[1]+b[4])/2)
      line(u,v,477,row,accent,.45);page.drawCircle({x:u,y:v,size:2,color:accent})
      text('#'+(first+j+1)+'   '+id,486,row,9,dark,310,true)
      text('Local zero XYZ    '+fmt(origin_mm),486,row-11,8,muted)
    })
    dimension(55,126,x(hi[0]),126,String(num(hi[0]-lo[0])))
    text('01   Verify local datums and part identities.    02   Locate using listed origin and basis.    03   Check fits before joining.',36,96,10,dark)
    text('Joint type, fasteners, process sequence, allowances and torque require confirmation unless declared. Do not infer from contact.',36,77,9,muted)
    text('Check assembled XYZ against '+fmt(modelSnap.dimensions_mm)+' mm. Record actual values ____________ . Confirm function and acceptance criteria.',36,57,9,muted)
  }
  for(const [i,p] of parts.entries()){
    const {id,size_mm:[w,d,h],profile:q,holes=[]}=p
    const mat=activeCand.cmf[id],spec=activeCand.manufacturing_specs[id],ref=report.members.find(r=>r.id===id)
    const title='P'+(i+1)+'   /   Local manufacturing review'
    start(title)
    const key='PART['+id+']'
    tokens.push(key)
    text(key,36,488,13,dark,415,true)
    text('QTY 1   /   '+q.type+'   /   LOCAL XYZ   '+fmt(p.size_mm),36,469,10,accent,410)
    const note=(s,y)=>text(s,472,y,9,dark,325)
    note('NOMINAL   /   local zero = (0,0,0)   /   face A = +Z',488)
    note('World origin    '+fmt(p.origin_mm),468)
    p.axes.forEach((axis,j)=>note('XYZ'[j]+' direction    '+fmt(axis),453-j*14))
    await drawSafeText(page,'Material   '+mat.material_id+'     Finish   '+(mat.finish??'TBD')+'    '+mat.color_hex,{x:472,y:399,size:9})
    await drawSafeText(page,'Process   '+(spec.process_id??p.process),{x:472,y:381,size:9})
    note('Density   '+(mat.density_kg_m3??'UNKNOWN')+' kg/m3   /   '+(mat.source??'UNKNOWN'),365)
    note('OCCT READBACK   /   world coordinates',350)
    note('Volume   '+num(ref.read_mm3)+' mm3   /   area   '+num(ref.area_mm2)+' mm2',332)
    note('XYZ min    '+fmt(ref.bounds_mm.slice(0,3)),315)
    note('XYZ max    '+fmt(ref.bounds_mm.slice(3)),299)
    note('Physical measurement    ___________    Date    ___________',274)
    note('INSPECTION   /   verify on first article',232)
    note('Caliper or CMM for overall XYZ. Check datums and orientation.',214)
    note('Gauge bore diameters and depths. Compare sections by CMM.',197)
    note('Tolerance basis   '+(activeCand.declaration.tolerances?.length?'see declared scope; all other values TBD':'TBD - no acceptance band declared'),180)
    note('Before fabrication confirm stock, grade, finish, allowance,',149)
    note('cut order, workholding, joints, fits and process capability.',134)
    note('Nominal dimensions are design inputs. No hardware measured.',105)
    note('STEP / STL / GLB / 3MF   same revision SHA as footer.',84)
    const path=(points,map)=>{
      const coords=points.map(map)
      for(let j=1;j<coords.length;j++)line(...coords[j-1],...coords[j])
    }
    function box(x,y,a,b){page.drawRectangle({x,y,width:a,height:b,borderWidth:.9,borderColor:dark})}
    const turn=q.type==='revolve',s=Math.min(320/w,163/d),x=67,y=264
    text('XY   /   +Z view   /   reference; dashed = blind from back',36,443,9,muted)
    const map=([a,b])=>[x+s*a,y+s*b]
    if(turn||q.type==='cylinder')page.drawCircle({x:x+w*s/2,y:y+d*s/2,size:w*s/2,borderWidth:.9,borderColor:dark})
    else if(q.points_mm)path([...q.points_mm,q.points_mm[0]],map)
    else if(q.path){
      const pts=q.path.map(([a,b])=>[a*w,b*d])
      for(let j=0;j<pts.length-1;j+=3)path(polycurve([pts[j],pts[j+3]],{0:pts.slice(j+1,j+3)}),map)
    }else if(q.corner_radius_mm){
      const r=q.corner_radius_mm,arc=[]
      for(const [j,[a,b]] of [[w-r,d-r],[r,d-r],[r,r],[w-r,r]].entries())
        for(let k=0;k<=12;k++)arc.push([a+r*Math.cos((12*j+k)*Math.PI/24),b+r*Math.sin((12*j+k)*Math.PI/24)])
      path([...arc,arc[0]],map)
    }else box(x,y,w*s,d*s)
    for(const hole of holes){
      const [cx,cy]=map([hole.x,hole.y])
      page.drawCircle({x:cx,y:cy,size:hole.diameter*s/2,borderWidth:.8,borderColor:accent,...(!hole.through&&hole.face==='B'?{borderDashArray:[2,2]}:{})})
      line(cx-3,cy,cx+3,cy,accent);line(cx,cy-3,cx,cy+3,accent)
    }
    dimension(x,y-15,x+w*s,y-15,w)
    dimension(x+w*s+10,y,x+w*s+10,y+d*s,d)
    text('O',x-12,y-3,9,accent)
    const f=Math.min(320/w,136/h),z=61
    text(turn?'AXIAL SECTION   /   R,Z   /   centreline +Z':'XZ   /   local front envelope   /   features on detail sheets',36,215,9,muted)
    if(turn){
      const points=polycurve(q.section_mm,q.controls_mm)
      for(const sign of [-1,1])path(points,([r,b])=>[x+f*(w/2+sign*r),z+f*b])
      line(x+f*w/2,z-7,x+f*w/2,z+f*h+7,muted,.45)
    }else box(x,z,w*f,h*f)
    dimension(x+w*f+10,z,x+w*f+10,z+f*h,h)
    const details=[]
    if(turn){
      q.section_mm.forEach(([r,b],j)=>{
        details.push('Node '+j+'     R '+r+'     Z '+b+(q.controls_mm?.[j]?'     cubic controls R,Z   '+JSON.stringify(q.controls_mm[j]):''))
      })
      const axis=q.section_mm.filter(([r])=>r===0).map(([,b])=>b)
      if(axis.length)details.push('Axis material endpoints Z   '+[...new Set(axis)].sort((a,b)=>a-b).join(', '))
      for(const b of new Set(q.section_mm.map(v=>v[1]))){
        const rr=[...new Set(q.section_mm.filter(v=>v[1]===b).map(v=>v[0]))].sort((a,b)=>a-b)
        if(rr.length===2)details.push('Z '+b+'    radial span between nodes   '+num(rr[1]-rr[0])+' mm')
      }
    }
    if(q.corner_radius_mm)details.push('Vertical corner radius R '+q.corner_radius_mm)
    for(const obj of [...(p.machining??[]),...(p.drills??[]),...(q.points_mm??[]),...(q.path??[])])
      details.push(...JSON.stringify(obj).match(/.{1,112}/g))
    for(let j=0;j<details.length;j+=26){
      start('P'+(i+1)+'   /   Profile and machining schedule')
      text(key+'    /    nominal    /    '+(q.path?'normalized XY controls':'mm')+'    /    verify against STEP',36,483,11)
      details.slice(j,j+26).forEach((row,k)=>text(row,36,451-k*15))
      text('Confirm wall and base requirements against the axial contour where applicable. Inspection record __________________',36,48,9,accent)
    }
    const groups=new Map()
    for(const hole of holes){
      const {x,y,id,...attributes}=hole
      const group=JSON.stringify(Object.entries(attributes).sort(([a],[b])=>a.localeCompare(b)))
      if(!groups.has(group))groups.set(group,[])
      groups.get(group).push(hole)
    }
    for(const [index,rows] of [...groups.values()].entries()){
      const group='P'+(i+1)+' / G'+(index+1)+' / '+rows.length+' bores'
      for(let offset=0;offset<rows.length;offset+=24){
        start(group+'   /   Coordinate schedule')
        text(key+'    /    '+pattern(rows)+'    /    local mm',36,486,11,accent)
        const cols=[70,230,405,455,520,585,655,727,806]
        const names=['Part','Hole ID','Face','X','Y','Diameter','Type','Depth']
        names.forEach((name,j)=>text(name,cols[j],462,10,muted))
        line(36,456,806,456,accent)
        for(const [k,row] of rows.slice(offset,offset+24).entries()){
          const y=441-16*k
          text(offset+k+1,36,y,9,muted)
          const fields=boreRow(id,row).slice(5,-1).split('|')
          for(const [j,value] of fields.entries()){
            const cell=(j===0?'BORE[':'|')+value+(j===fields.length-1?']':'')
            await drawSafeText(page,cell,{x:cols[j],y,size:9,maxWidthPt:cols[j+1]-cols[j]-4})
          }
          if(k%4===3)line(36,y-4,806,y-4,muted,.25)
        }
        text('Local O. A = +Z, B = -Z. Confirm size, position and depth tolerances. Results ___________  Inspector ___________',36,45,9,muted)
      }
      const hole=rows[0]
      start(group+'   /   Representative section')
      const {x:a,y:b,diameter:D,depth:L,face,through}=hole
      const token='X'+a+' Y'+b+' DIA'+D+' DEPTH'+L+' '+(through?'THRU':'BLIND')+' '+face
      tokens.push(token)
      await drawSafeText(page,key+' / '+hole.id,{x:36,y:486,size:12,useBold:true,maxWidthPt:755})
      text(token,36,457,13,accent,755,true)
      const scale=Math.min(290/w,232/d),u=74,v=145,c=u+scale*a,e=v+scale*b
      text('XY envelope only   /   local datum O; see part contour',48,416,10,muted)
      box(u,v,scale*w,scale*d)
      page.drawCircle({x:c,y:e,size:scale*D/2,borderColor:accent,borderWidth:1})
      line(u-15,e,u+w*scale+14,e,muted,.5)
      line(c,e,c,v-20,muted,.5)
      dimension(u,v-21,c,v-21,'X'+a)
      dimension(u-20,v,u-20,e,'Y'+b)
      text('O',u-10,v-10,8)
      text('A',u+w*scale+18,e-3,9,accent)
      text('A-A    /    XZ cut through Y'+b+'    /    detail',455,416,10,muted)
      const g=Math.min(180/h,130/D),left=604-g*D/2,right=604+g*D/2
      const entry=face==='A'?153+g*h:153,exit=entry+(face==='A'?-1:1)*g*L
      for(const [l,r] of [[485,left],[right,723]])box(l,153,r-l,g*h)
      if(!through){
        page.drawRectangle({x:left-1,y:Math.min(exit,face==='A'?153:153+g*h),width:right-left+2,height:(h-L)*g,color:white})
        for(const t of [exit,face==='A'?153:153+g*h])line(left-1,t,right+1,t)
      }
      if(!through)probes.push({page:headers.length,x:604,top:153+g*h,bottom:153,entry:face,diameter:g*D})
      dimension(left,368,right,368,'D'+D)
      line(right,exit,743,exit,accent,.45)
      dimension(743,entry,743,exit,'L'+L)
      text('Check with pin gauge, depth gauge and coordinate measurement.  Tolerance per declared scope only.  Actual _____________',36,70,9)
    }
  }
  return {tokens,probes}
}
