import {finite,exact,identifier,positive} from '../../math/contracts.js';
import {runMath} from '../../python-domain.js';

function inspectHardwareProfile(profile){
 exact(profile,["schema_version","device_id","device_type","manufacturer","model","source","limits"],"profile");
 if(profile.schema_version!=="i2p-hardware/1.0")throw Error("hardware schema version mismatch");identifier(profile.device_id,"device_id");
 for(const k of ["manufacturer","model"])if(typeof profile[k]!=="string"||!profile[k].trim()||profile[k].length>200)throw Error(k+" required");
 exact(profile.source,["type","reference","revision"],"source");
 if(!["MANUFACTURER","OPERATOR_DECLARED","CALIBRATED"].includes(profile.source.type)||typeof profile.source.reference!=="string"||!profile.source.reference.trim()||profile.source.reference.length>1000||typeof profile.source.revision!=="string"||!profile.source.revision.trim())throw Error("source and revision required");
 const kinds={
  camera:["image_width_px","image_height_px"],scanner:["range_x_mm","range_y_mm","range_z_mm","declared_accuracy_mm"],
  measuring_tool:["range_mm","resolution_mm","declared_accuracy_mm"],
  printer:["build_x_mm","build_y_mm","build_z_mm","minimum_feature_mm"],
  panel_saw:["max_sheet_u_mm","max_sheet_v_mm","min_part_u_mm","min_part_v_mm","min_thickness_mm","max_thickness_mm","kerf_mm"],
  cnc_router:["travel_x_mm","travel_y_mm","travel_z_mm","min_tool_diameter_mm","max_tool_diameter_mm"],
  edge_bander:["min_panel_u_mm","min_panel_v_mm","min_thickness_mm","max_thickness_mm","min_band_mm","max_band_mm"],
  drilling_machine:["max_panel_u_mm","max_panel_v_mm","max_panel_thickness_mm","min_hole_diameter_mm","max_hole_diameter_mm"],
  compute:["ram_gib","vram_gib"]
 };
 if(!Object.hasOwn(kinds,profile.device_type))throw Error("unknown hardware type");
 exact(profile.limits,kinds[profile.device_type],"limits");
 for(const [k,v] of Object.entries(profile.limits)){
  finite(v,k,["kerf_mm","vram_gib"].includes(k)?0:0.000001,1000000);
  if(k.endsWith("_px")&&!Number.isInteger(v))throw Error(k+" must be integer");
 }
 for(const k of Object.keys(profile.limits).filter(x=>x.startsWith("min_"))){const max="max_"+k.slice(4);if(Object.hasOwn(profile.limits,max)&&profile.limits[k]>profile.limits[max])throw Error("inverted hardware limit "+k);}
 return {ok:true,profile,connection_state:"PROFILE_ONLY",authority:profile.source.type,live_probe:"NOT_RUN",machine_execution:"DISABLED",note:"Validates profile shape and ranges, not manufacturer claims, calibration or connectivity."};
}

async function checkHardwareFit({profile,job},options={}){
 const h=inspectHardwareProfile(profile).profile,l=h.limits,checks=[];
 const add=(id,actual,limit,pass)=>checks.push({id,actual,limit,pass});
 if(h.device_type==="printer"){
  exact(job,["bbox_mm","min_feature_mm"],"printer job");exact(job.bbox_mm,["x","y","z"],"bbox");
  for(const a of ["x","y","z"]){const x=positive(job.bbox_mm[a],a),m=l["build_"+a+"_mm"];add("build_"+a,x,m,x<=m);}
  const f=positive(job.min_feature_mm,"min_feature_mm");add("minimum_feature",f,l.minimum_feature_mm,f>=l.minimum_feature_mm);
 }else if(h.device_type==="panel_saw"){
  exact(job,["stock","pieces"],"saw job");await runMath('validate_stock_pieces',{stock:job.stock,pieces:job.pieces},options);
  const s=job.stock;add("stock_u",s.u_mm,l.max_sheet_u_mm,s.u_mm<=l.max_sheet_u_mm);add("stock_v",s.v_mm,l.max_sheet_v_mm,s.v_mm<=l.max_sheet_v_mm);
  add("thickness",s.thickness_mm,[l.min_thickness_mm,l.max_thickness_mm],s.thickness_mm>=l.min_thickness_mm&&s.thickness_mm<=l.max_thickness_mm);
  add("kerf",s.kerf_mm,l.kerf_mm,Math.abs(s.kerf_mm-l.kerf_mm)<=1e-7);
  for(const p of job.pieces)add("minimum_piece:"+p.id,[p.u_mm,p.v_mm],[l.min_part_u_mm,l.min_part_v_mm],p.u_mm>=l.min_part_u_mm&&p.v_mm>=l.min_part_v_mm&&(!p.allow_rotate||(p.v_mm>=l.min_part_u_mm&&p.u_mm>=l.min_part_v_mm)));
 }else if(h.device_type==="cnc_router"){
  exact(job,["bbox_mm","tool_diameter_mm"],"CNC router job");exact(job.bbox_mm,["x","y","z"],"bbox");
  for(const a of ["x","y","z"]){const x=positive(job.bbox_mm[a],a),m=l["travel_"+a+"_mm"];add("travel_"+a,x,m,x<=m);}
  const d=positive(job.tool_diameter_mm,"tool_diameter_mm");add("tool_diameter",d,[l.min_tool_diameter_mm,l.max_tool_diameter_mm],d>=l.min_tool_diameter_mm&&d<=l.max_tool_diameter_mm);
 }else if(h.device_type==="edge_bander"){
  exact(job,["panel_u_mm","panel_v_mm","thickness_mm","band_thickness_mm"],"edge bander job");
  const u=positive(job.panel_u_mm,"panel_u_mm"),v=positive(job.panel_v_mm,"panel_v_mm"),t=positive(job.thickness_mm,"thickness_mm"),b=positive(job.band_thickness_mm,"band_thickness_mm");
  add("minimum_panel_u",u,l.min_panel_u_mm,u>=l.min_panel_u_mm);add("minimum_panel_v",v,l.min_panel_v_mm,v>=l.min_panel_v_mm);
  add("panel_thickness",t,[l.min_thickness_mm,l.max_thickness_mm],t>=l.min_thickness_mm&&t<=l.max_thickness_mm);
  add("band_thickness",b,[l.min_band_mm,l.max_band_mm],b>=l.min_band_mm&&b<=l.max_band_mm);
 }else if(h.device_type==="drilling_machine"){
  exact(job,["panel_u_mm","panel_v_mm","panel_thickness_mm","hole_diameter_mm"],"drilling machine job");
  const u=positive(job.panel_u_mm,"panel_u_mm"),v=positive(job.panel_v_mm,"panel_v_mm"),t=positive(job.panel_thickness_mm,"panel_thickness_mm"),d=positive(job.hole_diameter_mm,"hole_diameter_mm");
  add("panel_u",u,l.max_panel_u_mm,u<=l.max_panel_u_mm);add("panel_v",v,l.max_panel_v_mm,v<=l.max_panel_v_mm);
  add("panel_thickness",t,l.max_panel_thickness_mm,t<=l.max_panel_thickness_mm);
  add("hole_diameter",d,[l.min_hole_diameter_mm,l.max_hole_diameter_mm],d>=l.min_hole_diameter_mm&&d<=l.max_hole_diameter_mm);
 }else throw Error("no implemented fit checker for "+h.device_type);
 return {ok:true,fit:checks.every(c=>c.pass),device_id:h.device_id,checks,scope:"declared capability envelope only",machine_execution:"DISABLED",production_release:"NONE"};
}

export {inspectHardwareProfile,checkHardwareFit};
