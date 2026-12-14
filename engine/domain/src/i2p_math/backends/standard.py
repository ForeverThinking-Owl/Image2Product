"""Python mathematical backend; deterministic formulas and domain algorithms."""
from ..contracts import exact,finite,finite_tree,require,vector
from ..units import mm,count
from ..geometry.spatial import contact_rectangles
from ..geometry.projective import rectify_plane
from ..geometry import soft_surface, topology
from ..manufacturing import cover, layers, member_stock
from .. import optimization, rigid_stability, solid_fem, contact_fem, dynamics, modal_correlation
from ..manufacturing.guillotine import guillotine_plan,verify_guillotine
from ..manufacturing.process import ALGORITHM as PROCESS_ROUTE, validate_inputs as validate_process_route, execute as execute_process_route
from ..manufacturing.fixtures import ALGORITHM as FIXTURE_ACCESS, validate_inputs as validate_fixture_access, execute as execute_fixture_access
from ..manufacturing.nesting import OPTIMIZE as NESTING_OPTIMIZE, VERIFY as NESTING_VERIFY, nesting_optimize, verify_nesting
from ..industries.furniture import rotating_corner_shelf as shelf, rotating_shelf_pivot as pivot
from ..industries.furniture import rotating_shelf_stack as stack
from ..industries.furniture import rotating_shelf_joinery as shelf_joints, rotating_shelf_catalog as sleeves
from ..industries.furniture import parametric_structure as structure
from ..industries.furniture import rotating_shelf_materials as materials
from ..industries.furniture import rotating_shelf_stock as stock, rotating_shelf_hub as hub
from ..industries.furniture.cabinet import derive_cabinet,solve_open_cabinet
from ..industries.furniture.reference_fit import fit_cabinet_reference
from ..registry import cabinet_fields
from ..tolerance import ALGORITHM as LINEAR_CHAIN, linear_chain
from ..position import ALGORITHM as AXIS_ZONE, straight_axis_zone
from ..surface import FIT as PLANE_FIT, ZONE as DIRECTION_ZONE, sampled_plane_fit, sampled_direction_zone
from ..circular import CIRCLE, CYLINDER, sampled_circle_fit, section_cylinder_fit
from ..radial_zone import ALGORITHM as RADIAL_ZONES, parse as parse_radial_zones, bounded_radial_zones
from ..material_condition import ALGORITHM as MATERIAL_CONDITION, RADIAL_FIT, material_condition_allowance, measured_radial_clearance

from ..geometry.datum_registration import ALGORITHM as DATUM_REGISTRATION, check as datum_registration_check

from ..geometry.assembly_pose import ALGORITHM as ASSEMBLY_POSE, parse as parse_assembly_pose, solve as common_dowel_pose
from ..geometry.assembly_translation import ALGORITHM as COAXIAL_TRANSLATION, difference_bounds, solve as coaxial_translation_search
from ..geometry.assembly_motion import ALGORITHM as ASSEMBLY_MOTION, parse_inputs as parse_assembly_motion, solve as assembly_translation_motion
from ..geometry.assembly_sequence import COMPONENTS, component_search
from ..geometry.assembly_sequence import ALGORITHM as ASSEMBLY_SEQUENCE, parse_inputs as parse_assembly_sequence, solve as assembly_sequence_search
from ..structural_load import BEAM as BEAM_SERVICE, ALGORITHM as STRUCTURAL_LOAD, beam as beam_service_check, parse_inputs as parse_structural_load, solve as cabinet_load_path_check
from ..vertical_strength import ALGORITHM as VERTICAL_STRENGTH, parse as parse_vertical_strength, solve as vertical_member_strength_check
from ..structural_stiffness import ALGORITHM as STRUCTURAL_STIFFNESS, parse_inputs as parse_structural_stiffness, solve as cabinet_stiffness_racking_check

from .. import interface_envelope

KEYWORD_OPERATIONS = {
    interface_envelope.ALGORITHM: interface_envelope.solve,
    modal_correlation.ALGORITHM: modal_correlation.correlate,
    dynamics.ALGORITHM: dynamics.solve,
    contact_fem.ALGORITHM: contact_fem.solve,
    solid_fem.ALGORITHM: solid_fem.solve,
    COMPONENTS: component_search,
    optimization.ALGORITHM: optimization.solve,
    topology.GRAPH: topology.graph,
    topology.PATCHES: topology.subdivide,
    soft_surface.ALGORITHM: soft_surface.solve,
    cover.ALGORITHM: cover.solve,
    layers.ALGORITHM: layers.solve,
    rigid_stability.ALGORITHM: rigid_stability.solve,
    member_stock.ALGORITHM: member_stock.solve,
    structure.ALGORITHM: structure.solve,
    shelf.PREFLIGHT: shelf.preflight,
    shelf.GEOMETRY: shelf.derive,
    shelf.MOTION: shelf.motion,
    pivot.ALGORITHM: pivot.screen,
    stack.ALGORITHM: stack.solve,
    shelf_joints.ALGORITHM: shelf_joints.solve,
    sleeves.ALGORITHM: sleeves.compare,
    materials.ALGORITHM: materials.compare,
    stock.ALGORITHM: stock.solve,
    hub.ALGORITHM: hub.solve,
}

STANDARD_IDS={*KEYWORD_OPERATIONS,PROCESS_ROUTE,"geometry.planar_ratio","geometry.shape_ratio_scale","geometry.even_openings","geometry.centered_row",
"geometry.orthographic_box","geometry.face_contacts","manufacturing.panel_blank","manufacturing.panel_metrics",
"engineering.shelf_beam","manufacturing.guillotine_plan","manufacturing.guillotine_verify","furniture.open_cabinet",
"furniture.open_cabinet_preflight","vision.rectify_plane","furniture.open_cabinet_reference_fit",LINEAR_CHAIN,AXIS_ZONE,PLANE_FIT,DIRECTION_ZONE,CIRCLE,CYLINDER,RADIAL_ZONES,MATERIAL_CONDITION,RADIAL_FIT,DATUM_REGISTRATION,ASSEMBLY_POSE,COAXIAL_TRANSLATION,ASSEMBLY_MOTION,ASSEMBLY_SEQUENCE,BEAM_SERVICE,STRUCTURAL_LOAD,VERTICAL_STRENGTH,STRUCTURAL_STIFFNESS}

def prepare(algorithm,a):
    if algorithm=="geometry.planar_ratio":
        return [mm(a["anchor_mm"],"anchor_mm"),mm(a["observed_px"],"observed_px",1e-6,1e7),mm(a["anchor_px"],"anchor_px",1e-6,1e7)]
    if algorithm=="geometry.shape_ratio_scale":
        return [mm(a["anchor_mm"],"anchor_mm"),finite(a["target_ratio"],"target_ratio",1e-6,1),finite(a["anchor_ratio"],"anchor_ratio",1e-6,1)]
    if algorithm=="geometry.even_openings":
        return [mm(a["span_mm"],"span_mm"),mm(a["thickness_mm"],"thickness_mm"),count(a["divider_count"],"divider_count")]
    if algorithm=="geometry.centered_row":
        return [mm(a["span_mm"],"span_mm"),mm(a["pitch_mm"],"pitch_mm"),count(a["count"],"count",1,1000)]
    if algorithm=="geometry.orthographic_box":
        o=exact(a["origin_mm"],("x","y","z"),"origin");s=exact(a["size_mm"],("x","y","z"),"size")
        return [finite(o[k],k,-100000,100000) for k in ("x","y","z")]+[mm(s[k],k) for k in ("x","y","z")]
    if algorithm=="manufacturing.panel_blank":
        b=exact(a["bands"],("uMin","uMax","vMin","vMax"),"edge bands")
        return [mm(a["finished_u_mm"],"finished_u_mm"),mm(a["finished_v_mm"],"finished_v_mm")]+[finite(b[k],k,0,20) for k in ("uMin","uMax","vMin","vMax")]
    if algorithm=="manufacturing.panel_metrics":
        return [mm(a[k],k) for k in ("u_mm","v_mm","thickness_mm","density_kg_m3")]
    if algorithm=="engineering.shelf_beam":
        v=[mm(a[k],k) for k in ("span_mm","depth_mm","thickness_mm")]
        load=finite(a["total_load_N"],"total_load_N",0);E=finite(a["elastic_modulus_MPa"],"elastic_modulus_MPa",0)
        require(E>0,"explicit positive elastic modulus required")
        return v+[load,E]
    if algorithm=="linear.solve_dense":
        A=a["matrix"];require(isinstance(A,list) and 1<=len(A)<=16,"matrix order must be 1..16")
        n=len(A);return [n]+[v for row in A for v in vector(row,n,"matrix row",-1e100,1e100)]+vector(a["rhs"],n,"rhs",-1e100,1e100)
    if algorithm=="geometry.vector3_metrics":
        return vector(a["a"],3,"a",-1e100,1e100)+vector(a["b"],3,"b",-1e100,1e100)
    raise ValueError("typed math adapter not implemented")

def calculate(algorithm,v):
    if algorithm in ("geometry.planar_ratio","geometry.shape_ratio_scale"):
        a,b,c=v;return {"value_mm":a*b/c}
    if algorithm=="geometry.even_openings":
        span,t,n=v;clear=(span-n*t)/(n+1);require(clear>0,"dividers consume available span");return {"value_mm":clear}
    if algorithm=="geometry.centered_row":
        span,pitch,n=v;first=(span-(n-1)*pitch)/2;require(first>=0,"hole row does not fit span")
        return {"positions_mm":[first+i*pitch for i in range(n)]}
    if algorithm=="geometry.orthographic_box":
        o,s=v[:3],v[3:]
        face=lambda u,w:{"u_mm":o[u],"v_mm":o[w],"width_mm":s[u],"height_mm":s[w]}
        return {"front":face(0,2),"right":face(1,2),"top":face(0,1)}
    if algorithm=="manufacturing.panel_blank":
        u,v,ul,ur,vl,vr=v;u-=ul+ur;v-=vl+vr;require(u>0 and v>0,"edge bands consume panel")
        return {"blank_u_mm":u,"blank_v_mm":v}
    if algorithm=="manufacturing.panel_metrics":
        u,v,t,rho=v;return {"face_area_mm2":u*v,"perimeter_mm":2*(u+v),"volume_mm3":u*v*t,"mass_kg":member_stock.mass_kg(u*v*t,rho)}
    if algorithm=="engineering.shelf_beam":
        L,b,t,load,E=v;I=b*t**3/12;w=load/L
        return {"second_moment_mm4":I,"uniform_load_N_per_mm":w,
                "max_deflection_mm":5*w*L**4/(384*E*I),"max_bending_stress_MPa":(w*L**2/8)*(t/2)/I}
    raise ValueError("standard backend not registered")

def decorate(algorithm,r,inputs):
    require(isinstance(r,dict),"invalid calculation result");finite_tree(r);r=dict(r)
    if algorithm in ("geometry.planar_ratio","geometry.shape_ratio_scale","geometry.even_openings"):
        exact(r,("value_mm",),"result");require(finite(r["value_mm"])>0,"nonpositive calculated dimension")
        if algorithm=="geometry.planar_ratio":r.update(authority="INFERRED",assumptions=["same plane","perspective corrected","uniform scale"],release="NONE")
        elif algorithm=="geometry.shape_ratio_scale":r.update(authority="GENERATED_SHAPE_NOMINAL_SUGGESTION",
            assumptions=["reviewed generated-shape axes","independent nominal or measured-reference anchor","uniform scaling; not an original-object measurement"],production_release="NONE")
    elif algorithm=="geometry.centered_row":
        exact(r,("positions_mm",),"result");vector(r["positions_mm"],inputs["count"],"positions",0)
    elif algorithm=="geometry.orthographic_box":
        exact(r,("front","right","top"),"result")
        for face in r.values():
            exact(face,("u_mm","v_mm","width_mm","height_mm"),"projection")
            for k,v in face.items():finite(v,k)
            require(face["width_mm"]>0 and face["height_mm"]>0,"invalid projection extent")
        r.update(authority="CALCULATED",note="Axis-aligned orthographic projected bounds, not hidden-line removal or a released drawing.")
    elif algorithm=="manufacturing.panel_blank":
        exact(r,("blank_u_mm","blank_v_mm"),"result");require(all(finite(v)>0 for v in r.values()),"invalid blank dimensions")
        r.update(authority="CALCULATED",assumption="finished size includes additive bands, no trimming allowance; actual process profile required")
    elif algorithm=="manufacturing.panel_metrics":
        exact(r,("face_area_mm2","perimeter_mm","volume_mm3","mass_kg"),"result");require(all(finite(v)>0 for v in r.values()),"invalid panel quantities")
        r.update(authority="CALCULATED",note="Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging.")
    elif algorithm=="engineering.shelf_beam":
        exact(r,("second_moment_mm4","uniform_load_N_per_mm","max_deflection_mm","max_bending_stress_MPa"),"result")
        require(all(finite(v)>=0 for v in r.values()) and r["second_moment_mm4"]>0,"invalid beam estimate")
        r.update(authority="ENGINEERING_ESTIMATE",assumptions=["simply supported","uniform total load including relevant self-weight",
        "linear elastic beam bending","effective modulus along span","no creep/shear/joint failure"],release="NONE")
    elif algorithm=="linear.solve_dense":
        exact(r,("solution","relative_backward_error"),"result");vector(r["solution"],len(inputs["rhs"]),"solution")
        finite(r["relative_backward_error"],"backward residual",0,1e-10)
        r.update(authority="CALCULATED",note="Backward residual checked; no condition-number or forward-error guarantee.")
    elif algorithm=="geometry.vector3_metrics":
        exact(r,("dot_product","norm_a","norm_b","distance","cross_product"),"result")
        for k in ("norm_a","norm_b","distance"):require(finite(r[k])>=0,"invalid vector norm")
        finite(r["dot_product"]);vector(r["cross_product"],3,"cross product");r.update(authority="CALCULATED")
    return r

def validate_inputs(algorithm,inputs):
    # Validate domains before deciding whether the native backend is available.
    if algorithm == dynamics.ALGORITHM:
        # Python-only. Validate in solve so dispatch performs the dense eigensolve once.
        return
    if algorithm == solid_fem.ALGORITHM:
        solid_fem.validate(**inputs)
        return
    if algorithm in KEYWORD_OPERATIONS:
        KEYWORD_OPERATIONS[algorithm](**inputs)
        return
    if algorithm==LINEAR_CHAIN:
        linear_chain(inputs);return
    if algorithm==AXIS_ZONE:
        straight_axis_zone(inputs);return
    if algorithm==PLANE_FIT:
        sampled_plane_fit(inputs);return
    if algorithm==DIRECTION_ZONE:
        sampled_direction_zone(inputs);return
    if algorithm==CIRCLE:
        sampled_circle_fit(inputs);return
    if algorithm==CYLINDER:
        section_cylinder_fit(inputs);return
    if algorithm==RADIAL_ZONES:
        parse_radial_zones(inputs);return
    if algorithm==MATERIAL_CONDITION:
        material_condition_allowance(inputs);return
    if algorithm==RADIAL_FIT:
        measured_radial_clearance(inputs);return
    if algorithm==DATUM_REGISTRATION:
        datum_registration_check(inputs);return
    if algorithm==ASSEMBLY_POSE:
        parse_assembly_pose(inputs);return
    if algorithm==COAXIAL_TRANSLATION:
        difference_bounds(inputs);return
    if algorithm==ASSEMBLY_MOTION:
        parse_assembly_motion(inputs);return
    if algorithm==ASSEMBLY_SEQUENCE:
        parse_assembly_sequence(inputs);return
    if algorithm==BEAM_SERVICE:
        beam_service_check(inputs);return
    if algorithm==STRUCTURAL_LOAD:
        parse_structural_load(inputs);return
    if algorithm==VERTICAL_STRENGTH:
        parse_vertical_strength(inputs);return
    if algorithm==STRUCTURAL_STIFFNESS:
        parse_structural_stiffness(inputs);return
    if algorithm==PROCESS_ROUTE:
        validate_process_route(inputs);return
    if algorithm==FIXTURE_ACCESS:
        validate_fixture_access(inputs);return
    if algorithm==NESTING_OPTIMIZE:
        nesting_optimize(inputs);return
    if algorithm==NESTING_VERIFY:
        verify_nesting(inputs);return
    simple={"geometry.planar_ratio","geometry.shape_ratio_scale","geometry.even_openings","geometry.centered_row",
            "geometry.orthographic_box","manufacturing.panel_blank","manufacturing.panel_metrics","engineering.shelf_beam",
            "linear.solve_dense","geometry.vector3_metrics"}
    if algorithm in simple:
        prepare(algorithm,inputs);return
    if algorithm=="geometry.face_contacts":
        contact_rectangles(inputs);return
    if algorithm=="manufacturing.guillotine_plan":
        from ..manufacturing.guillotine import validate_stock,validate_pieces
        validate_stock(inputs["stock"]);validate_pieces(inputs["pieces"],inputs["stock"]);return
    if algorithm=="manufacturing.guillotine_verify":
        result=verify_guillotine(inputs)
        if not result["ok"]:raise ValueError(result["error"])
        return
    if algorithm=="furniture.open_cabinet":
        derive_cabinet(inputs);return
    if algorithm=="furniture.open_cabinet_preflight":
        from ..industries.furniture.cabinet import collect_parameters
        collect_parameters(inputs["parameters"],cabinet_fields)
        return
    if algorithm=="vision.rectify_plane":
        rectify_plane(inputs);return
    if algorithm=="furniture.open_cabinet_reference_fit":
        fit_cabinet_reference(inputs);return
    raise ValueError("NATIVE_KERNEL_REQUIRED")


def execute(algorithm,inputs):
    if algorithm in KEYWORD_OPERATIONS:
        return KEYWORD_OPERATIONS[algorithm](**inputs)
    if algorithm==LINEAR_CHAIN:return linear_chain(inputs)
    if algorithm==AXIS_ZONE:return straight_axis_zone(inputs)
    if algorithm==PLANE_FIT:return sampled_plane_fit(inputs)
    if algorithm==DIRECTION_ZONE:return sampled_direction_zone(inputs)
    if algorithm==CIRCLE:return sampled_circle_fit(inputs)
    if algorithm==CYLINDER:return section_cylinder_fit(inputs)
    if algorithm==RADIAL_ZONES:return bounded_radial_zones(inputs)
    if algorithm==MATERIAL_CONDITION:return material_condition_allowance(inputs)
    if algorithm==RADIAL_FIT:return measured_radial_clearance(inputs)
    if algorithm==DATUM_REGISTRATION:return datum_registration_check(inputs)
    if algorithm==ASSEMBLY_POSE:return common_dowel_pose(inputs)
    if algorithm==COAXIAL_TRANSLATION:return coaxial_translation_search(inputs)
    if algorithm==ASSEMBLY_MOTION:return assembly_translation_motion(inputs)
    if algorithm==ASSEMBLY_SEQUENCE:return assembly_sequence_search(inputs)
    if algorithm==BEAM_SERVICE:return beam_service_check(inputs)
    if algorithm==STRUCTURAL_LOAD:return cabinet_load_path_check(inputs)
    if algorithm==VERTICAL_STRENGTH:return vertical_member_strength_check(inputs)
    if algorithm==STRUCTURAL_STIFFNESS:return cabinet_stiffness_racking_check(inputs)
    if algorithm==PROCESS_ROUTE:return execute_process_route(inputs)
    if algorithm==FIXTURE_ACCESS:return execute_fixture_access(inputs)
    if algorithm==NESTING_OPTIMIZE:return nesting_optimize(inputs)
    if algorithm==NESTING_VERIFY:return verify_nesting(inputs)
    if algorithm in ("geometry.planar_ratio","geometry.shape_ratio_scale","geometry.even_openings","geometry.centered_row",
                     "geometry.orthographic_box","manufacturing.panel_blank","manufacturing.panel_metrics","engineering.shelf_beam"):
        return decorate(algorithm,calculate(algorithm,prepare(algorithm,inputs)),inputs)
    if algorithm=="geometry.face_contacts":return contact_rectangles(inputs)
    if algorithm=="manufacturing.guillotine_plan":return guillotine_plan(inputs)
    if algorithm=="manufacturing.guillotine_verify":
        result=verify_guillotine(inputs)
        if not result["ok"]:raise ValueError(result["error"])
        return result
    if algorithm=="furniture.open_cabinet":return derive_cabinet(inputs)
    if algorithm=="furniture.open_cabinet_preflight":return solve_open_cabinet(inputs["parameters"],cabinet_fields)
    if algorithm=="vision.rectify_plane":return rectify_plane(inputs)
    if algorithm=="furniture.open_cabinet_reference_fit":return fit_cabinet_reference(inputs)
    raise ValueError("NATIVE_KERNEL_REQUIRED")
