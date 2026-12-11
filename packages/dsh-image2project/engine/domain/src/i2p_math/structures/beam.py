"""Linear-elastic, simply-supported shelf beam estimate."""
import math
from ..contracts import finite,require
ASSUMPTIONS=["simply supported","uniform total load including relevant self-weight","linear elastic beam bending",
             "effective modulus along span","no creep/shear/joint failure"]
def simply_supported_shelf(inputs):
    L,b,t=[finite(inputs[k],k,1e-6,100000) for k in ("span_mm","depth_mm","thickness_mm")]
    load=finite(inputs["total_load_N"],"total_load_N",0);E=finite(inputs["elastic_modulus_MPa"],"elastic_modulus_MPa",1e-300,1e100)
    I=b*t**3/12;w=load/L
    result={"second_moment_mm4":I,"uniform_load_N_per_mm":w,
            "max_deflection_mm":5*w*L**4/(384*E*I),"max_bending_stress_MPa":(w*L**2/8)*(t/2)/I}
    require(all(math.isfinite(v) for v in result.values()),"nonfinite result")
    return dict(result,authority="ENGINEERING_ESTIMATE",assumptions=list(ASSUMPTIONS),release="NONE")
