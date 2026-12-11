"""Panel stock and mass-property calculations."""
from ..contracts import exact,finite,require

def panel_blank(inputs):
    u=finite(inputs["finished_u_mm"],"finished_u_mm",1e-6,100000)
    v=finite(inputs["finished_v_mm"],"finished_v_mm",1e-6,100000)
    bands=exact(inputs["bands"],("uMin","uMax","vMin","vMax"),"edge bands")
    b={k:finite(x,k,0,20) for k,x in bands.items()}
    bu,bv=u-b["uMin"]-b["uMax"],v-b["vMin"]-b["vMax"]
    require(bu>0 and bv>0,"edge bands consume panel")
    return {"blank_u_mm":bu,"blank_v_mm":bv,"authority":"CALCULATED",
            "assumption":"finished size includes additive bands, no trimming allowance; actual process profile required"}

def panel_metrics(inputs):
    u,v,t,rho=[finite(inputs[k],k,1e-6,100000) for k in ("u_mm","v_mm","thickness_mm","density_kg_m3")]
    return {"face_area_mm2":u*v,"perimeter_mm":2*(u+v),"volume_mm3":u*v*t,"mass_kg":u*v*t*rho*1e-9,
            "authority":"CALCULATED","note":"Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging."}
