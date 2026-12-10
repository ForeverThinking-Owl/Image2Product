// Cabinet industry grammar. All dimensions are mm, axis aligned.
import {mm,count} from '../../math/units.js';
import {evenOpenings} from '../../math/geometry/planar.js';
function overlaps(a,b){
  return ['x','y','z'].every(k=>Math.min(a.origin_mm[k]+a.size_mm[k],b.origin_mm[k]+b.size_mm[k])-Math.max(a.origin_mm[k],b.origin_mm[k])>1e-7);
}

function deriveCabinet(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='back_mm,depth_mm,height_mm,panel_mm,shelf_count,width_mm')throw Error('exact six independent fields required');
  const W=mm(input.width_mm,'width_mm',0.000001),H=mm(input.height_mm,'height_mm',0.000001),D=mm(input.depth_mm,'depth_mm',0.000001);
  const T=mm(input.panel_mm,'panel_mm',0.000001),B=mm(input.back_mm,'back_mm'),N=count(input.shelf_count,'shelf_count');
  const inner=W-2*T,body=D-B,clear=evenOpenings(H-2*T,T,N);
  if(inner<=0||body<=0)throw Error('nonpositive interior width or body depth');
  const parts=[];
  function add(id,role,origin,size,uvt,local){
    const [x,y,z]=origin,[sx,sy,sz]=size,[u,v,t]=uvt;
    if([x,y,z].some(n=>n<-1e-7)||x+sx>W+1e-7||y+sy>D+1e-7||z+sz>H+1e-7||size.some(n=>n<=0))throw Error('panel exceeds envelope: '+id);
    const volume=sx*sy*sz;
    parts.push({id,role,origin_mm:{x,y,z},size_mm:{x:sx,y:sy,z:sz},finished_panel_mm:{u,v,thickness:t},local_axes:local,volume_mm3:volume});
  }
  add('side-L','side',[0,0,0],[T,body,H],[body,H,T],{u:'+y',v:'+z',normal:'+x',origin:'min corner'});
  add('side-R','side',[W-T,0,0],[T,body,H],[body,H,T],{u:'+y',v:'+z',normal:'+x',origin:'min corner'});
  const horizontal=(id,role,z)=>add(id,role,[T,0,z],[inner,body,T],[inner,body,T],{u:'+x',v:'+y',normal:'+z',origin:'min corner'});
  horizontal('bottom','bottom',0);horizontal('top','top',H-T);
  for(let i=1;i<=N;i++)horizontal('shelf-'+i,'fixed_shelf',i*(clear+T));
  if(B>0)add('back','applied_back',[0,body,0],[W,B,H],[W,H,B],{u:'+x',v:'+z',normal:'-y',origin:'x-min/y-max/z-min'});
  for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++)if(overlaps(parts[i],parts[j]))throw Error('panel overlap');
  const groups=new Map();
  for(const p of parts){
    const d=p.finished_panel_mm,key=[p.role,d.u,d.v,d.thickness].join('|');
    if(!groups.has(key))groups.set(key,{role:p.role,...d,quantity:0,part_ids:[]});
    const row=groups.get(key);row.quantity++;row.part_ids.push(p.id);
  }
  return {schema_version:'i2p-furniture-cabinet/1.0',profile_id:'frameless_open_equal_shelves',authority:'ENGINEERING_DRAFT',production_release:'NONE',coordinate_system:'x right, y front to back, z up; mm',
    nominal_inputs:{...input},derived:{internal_width_mm:inner,body_depth_mm:body,clear_opening_mm:clear,opening_count:N+1,part_count:parts.length,solid_volume_mm3:parts.reduce((s,p)=>s+p.volume_mm3,0)},
    parts,finished_panel_schedule:[...groups.values()],
    assumptions:['full-height sides','top/bottom and fixed shelves between sides','equal clear openings','optional full-size externally applied back included in overall depth','no doors, drawers, toe kick, edge treatment, holes or joinery defined'],
    engineering_blockers:['material grade and thickness tolerance','joining and fastening method, hardware, drilling and assembly','edge finish and machine-specific blank/cut plan','required loads, racking and stability/anchoring','dimension and manufacturing tolerances','CAD, drawing and process output verification']};
}
export {deriveCabinet};
