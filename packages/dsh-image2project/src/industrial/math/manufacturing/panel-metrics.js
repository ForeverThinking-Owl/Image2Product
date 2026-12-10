import {finite,positive} from '../contracts.js';

function panelMetrics({u_mm,v_mm,thickness_mm,density_kg_m3}){
 const u=positive(u_mm,"u_mm"),v=positive(v_mm,"v_mm"),t=positive(thickness_mm,"thickness_mm"),rho=finite(density_kg_m3,"density_kg_m3",0.000001,100000);
 return {face_area_mm2:u*v,perimeter_mm:2*(u+v),volume_mm3:u*v*t,mass_kg:u*v*t*rho*1e-9,authority:"CALCULATED",note:"Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging."};
}

export {panelMetrics};
