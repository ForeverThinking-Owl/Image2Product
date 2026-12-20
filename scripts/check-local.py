"""Offline acceptance checks for a verified plugin tree, also run during release staging."""
import argparse
import json
from pathlib import Path
import sys
import tempfile


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def offline(event, args):
    if event in {"socket.connect", "socket.getaddrinfo"}:
        raise RuntimeError("Local calculations attempted networking")


def numerical():
    import calculations
    from model_calculations import probe

    cases = json.loads(Path(__file__).with_name("local-cases.json").read_bytes())
    require(set(cases["desktop"]) == set(calculations.METHODS), "Unexpected desktop method inventory")
    for method, (inputs, expected) in cases["desktop"].items():
        row = calculations.receipt(method, inputs)
        require(row["result_sha256"] == expected, "Desktop result changed for " + method)
        try:
            calculations.receipt(method, dict(inputs, unexpected=True))
        except calculations.CalculationError:
            continue
        raise ValueError("Accepted an unexpected field for " + method)

    checked = set()
    for name, evaluate, inputs in mechanical_cases():
        expected, verdict = cases["mechanics"][name]
        actual = evaluate(inputs)
        require(actual.get("status") == verdict and calculations.digest(actual) == expected,
                "Engineering result changed for " + name)
        checked.add(name)
    require(checked == set(cases["mechanics"]), "Incomplete mechanical checks")
    status = probe()
    require(status["status"] == "READY" and status["mode"] == "local", "Local engine unavailable")
    return dict(methods=len(cases["desktop"]), mechanical_cases=len(checked), engine=status["engine_sha256"])


def open_projects():
    from open_design import run, workspace

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        (root/".image2project-journal").write_bytes(b"Image2Project/1\n")
        project = run(root, True, dict(brief="Free geometry"))
        source = Path(project["design"])/"part.py"
        source.write_bytes(b'raise RuntimeError("Never execute a saved source")')
        outputs = Path(project["outputs"])
        (outputs/"part.obj").write_bytes(b"v 0 0 0\nv 2 0 0\nv 0 3 0\nf 1 2 3\n")
        obj = dict(source=source.name, model="part.obj", unit="cm")
        first = dict(project["guide"]["resume"], request_id="draft", design_result=obj)
        saved = run(root, False, first)
        require(saved["observed"]["dimensions_mm"] == [20, 30, 0], "OBJ scale changed")
        source.write_bytes(b"# Revised source")
        require(run(root, False, first)["replayed_revision"] == 1, "Repeated capture advanced revision")
        for bad in (dict(first, request_id="stale"),
                    dict(saved["guide"]["resume"], design_result=dict(obj, source="../part.py"))):
            try:
                run(root, False, bad)
            except ValueError:
                continue
            raise ValueError("Invalid open edit accepted")
        (outputs/"part.stl").write_bytes(b"solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\n"
                                         b"vertex 21 0 0\nvertex 0 30 0\nendloop\nendfacet\nendsolid a\n")
        second = dict(saved["guide"]["resume"], design_result=dict(obj, model="part.stl", unit="mm"))
        latest = run(root, False, second)
        gallery, assets = workspace(root, project["project_id"], {})
        require(latest["observed"]["dimensions_mm"] == [21, 30, 0] and
                latest["engineering_status"] == "NOT_EVALUATED" and
                [v["number"] for v in gallery["versions"]] == [2, 1] and
                len(assets) == 2 and all(path.name == "preview.html" for path, _ in assets.values()) and
                (Path(saved["snapshot"])/"design"/source.name).read_bytes() != source.read_bytes(),
                "Open preview, history or isolation changed")
        def observe(operation, **values):
            spec = dict(operation=operation, **values)
            return run(root, False, dict(latest["guide"]["resume"], observation=spec))["observation"]

        changes = observe("compare", base_revision=1)
        require(changes["dimensions_delta_mm"] == (1, 0, 0) and changes["added_triangles"] == 1 and
                changes["removed_triangles"] == 1, "Open revision comparison changed")
        mesh = observe("summary")["meshes"][0]
        require(mesh["surface_mm2"] == 315 and mesh["signed_volume_mm3"] is None, "Invalid open surface")
        cut = observe("section", normal=[0, 2, 0], offset_mm=10)
        require(cut["segment_count"] == 1 and cut["line_length_mm"] == 14, "Incorrect plane section")
        hit = observe("ray", origin_mm=[2, 2, 6], direction=[0, 0, -1])["hits"][0]
        picks = [dict(hit["pick"], weights=w) for w in ([0, 1, 0], [1, 0, 0], [0, 0, 1])]
        measured = observe("measure", picks=picks)
        require(measured["angle_deg"] == 90 and measured["distance_mm"] == 21 and
                hit["distance_mm"] == 6, "Invalid surface measurement")
        for operation, params in [("measure", dict(revision=1, picks=picks)),
                                  ("section", dict(normal=[0, 0, 0], offset_mm=0)),
                                  ("measure", dict(picks=[dict(hit["pick"], triangle=-1)]))]:
            try:
                observe(operation, **params)
            except ValueError:
                continue
            raise ValueError("Invalid or stale observation accepted")
        (Path(latest["snapshot"])/"outputs"/"part.stl").write_bytes(b"changed")
        try:
            observe("summary")
        except ValueError:
            pass
        else:
            raise ValueError("Modified mesh accepted")
        return len(assets)


def solids():
    from solid_cad import generate, probe, PANEL, PROFILE
    from geometry_review import solid_inputs, classify_assembly
    from cad_checks import check_glb

    status = probe({"pythonPath": sys.executable})
    require(status["available"], str(status))
    zero = dict(x=0, y=0, z=0)
    panel = dict(id="P", instance="P", origin_mm=zero, size_mm=dict(x=100, y=80, z=18),
                 color="#338855", explode_mm=[0, 0, 10], primitive="cut_box")
    inputs = dict(members=[panel], rotation_deg=[-30, -59], contacts=[], features=[],
                  projection=dict(width=460, height=260, marginLeft=35, marginTop=28, strokeColor=[20, 60, 58]))
    report, files, evidence = generate(PANEL, inputs)
    require(report["step_solids"] == 1 and abs(evidence["measurements"]["P"]["volume_mm3"] - 144000) < 1e-6,
            "Panel volume mismatch")
    check_glb(files["model.glb"], inputs, report, max_bytes=16*1024*1024, max_triangles=400000)

    def part(key, x):
        return dict(id=key, size_mm=[10, 10, 10], origin_mm=[x, 0, 0],
                    axes=[[1,0,0],[0,1,0],[0,0,1]], profile=dict(type="box"))
    scene = dict(parts=dict(A=part("A", 0), B=part("B", 20)), connections={},
                 motions=[dict(id="Slide", parts=["A"], steps=6, delta_mm=[15,0,0])])
    report, files, evidence = generate(PROFILE, solid_inputs(scene))
    classify_assembly(report)
    require(report["status"] == "MOTION_COLLISION" and len(evidence["measurements"]) == 2,
            "Expected slide collision")
    return status["version"]


def mechanical_cases():
    """Synthetic values exercise bounds and evidence states, not recommended cabinet properties."""
    from engineering import assembly_pose, assembly_motion, structural_load, structural_stiffness
    from engineering import vertical_strength, rigid_stability, tolerance

    def xyz(*values):
        return list(map(str, values))

    zero = xyz(0, 0, 0)
    parts = [dict(id=k, origin_mm=xyz(0, 0, z), size_mm=xyz(100, 100, 30))
             for k, z in (("A", 0), ("B", 30))]
    limits = dict(min_embed_mm="5", min_axial_clearance_mm="1", min_bottom_web_mm="4",
                  min_edge_web_mm="3", min_between_holes_mm="2")
    pin = dict(id="J", part_ids=["A", "B"], from_entry_mm=xyz(50, 50, 30), to_entry_mm=xyz(50, 50, 30),
               from_direction=xyz(0, 0, -1), to_direction=xyz(0, 0, 1),
               pin_diameter_mm="6", pin_length_mm="20", from_embed_mm="10",
               from_bore_diameter_mm="6.2", to_bore_diameter_mm="6.2", from_depth_mm="12", to_depth_mm="12",
               gap_limits_mm=["0", "0.1"], from_clearance_limits_mm=["0", "1"], to_clearance_limits_mm=["0", "1"],
               max_entry_offset_mm="0.3", max_axis_sine_squared="0.001", **limits)
    pair = dict(parts=parts, joints=[pin], anchor_part_id="A")
    pose = dict(quaternion_wxyz=xyz(1, 0, 0, 0), translation_mm=zero)
    aligned = dict(pair, candidates=[dict(id="P", poses=dict(A=pose, B=pose))])
    motion = dict(pair, initial_translations_mm=dict(A=zero, B=xyz(0, 0, 40)),
                  steps=[dict(id="S", part_id="B", end_translation_mm=zero)],
                  tool_access=[dict(id="Drill", checkpoint="S", part_id="B", face_axis="z", face_side="max",
                                    target_mm=xyz(50, 50, 60), envelope_size_mm=xyz(4, 4, 20), approach_mm="30")])
    beam = dict(span_mm="600", width_mm="300", thickness_mm="18", total_load_N="10",
                elastic_modulus_MPa="4000", shear_modulus_MPa="500", shear_correction_factor="0.8",
                allowable_bending_MPa="8", allowable_shear_MPa="2", max_deflection_mm="3",
                min_span_to_thickness="12", max_deflection_to_span="0.01")
    column = dict(origin_mm=zero, size_mm=xyz(30, 40, 600), uniform_self_weight_N="10",
                  point_forces=[dict(point_mm=xyz(15, 20, 600), force_N=xyz(0, 0, -50))],
                  properties=dict(elastic_modulus_MPa="4000", allowable_compression_MPa="5",
                                  allowable_tension_MPa="5", elastic_compression_limit_MPa="10",
                                  elastic_tension_limit_MPa="10", effective_length_x_mm="600",
                                  effective_length_y_mm="600", buckling_safety_factor="2", max_abs_axial_change_mm="1"))
    blocks = [dict(p, density_kg_m3="500", mass_kg="0.15", center_of_mass_mm=xyz(50, 50, z),
                   beam_required=False, beam_mass_uniform=False, beam_properties=None)
              for p, z in zip(parts, (15, 45))]
    points = [(10, 10), (90, 10), (10, 90), (90, 90)]
    links = [dict(id="J"+str(i), part_ids=["A", "B"], center_mm=xyz(x, y, 30), from_to_direction=xyz(0, 0, 1),
                  capacity=dict(tension_allowable_N="10", compression_allowable_N="10", shear_allowable_N="10"))
             for i, (x, y) in enumerate(points)]
    feet = [dict(id="F"+str(i), point_mm=xyz(x, y, 0), part_id="A") for i, (x, y) in enumerate(points)]
    case = dict(id="Gravity", uniform_vertical_load_N=dict(A="0", B="0"), point_loads=[],
                joint_forces_on_from_N={j["id"]: xyz(0, 0, -0.375) for j in links},
                support_reactions_N={f["id"]: xyz(0, 0, 0.75) for f in feet})
    load = dict(parts=blocks, joints=links, gravity_m_s2="10", min_tipping_margin_mm="5",
                supports=[dict(f, friction_coefficient="0.3", normal_allowable_N="50") for f in feet], load_cases=[case])
    elastic = dict(load, load_cases=[dict(case, joint_forces_on_from_N={j["id"]: zero for j in links},
                                         support_reactions_N={f["id"]: zero for f in feet})],
                   panel_compliance={p["id"]: dict(model="RIGID_PANEL") for p in parts},
                   joint_stiffness={j["id"]: dict(axial_stiffness_N_per_mm="100", radial_stiffness_N_per_mm="100",
                                                  max_slip_mm="1") for j in links},
                   support_stiffness={f["id"]: dict(stiffness_xyz_N_per_mm=xyz(100, 100, 100),
                                                    max_displacement_mm="1") for f in feet},
                   limits=dict(max_corner_displacement_mm="1", max_rotation_rad="0.01"),
                   gauges=[dict(id="G", kind="VERTICAL_DRIFT", from_part_id="A", to_part_id="B",
                                from_point_mm=zero, to_point_mm=xyz(0, 0, 60), limit_mm="1")])
    stable = dict(bodies=[dict(id="A", center_of_mass_mm=xyz(50, 50, 30), mass_kg="1")],
                  gravity_m_s2="10", min_tipping_margin_mm="5", supports=feet,
                  load_cases=[dict(id="Push", point_loads=[])])
    chain = dict(terms=[dict(lower_mm="18", upper_mm="18.2", coefficient=-2),
                        dict(lower_mm="500", upper_mm="501", coefficient=1)])
    yield "beam", structural_load.beam, beam
    yield "beam_limit", structural_load.beam, dict(beam, max_deflection_mm="0.001")
    yield "short_span", structural_load.beam, dict(beam, span_mm="50")
    yield "axial", vertical_strength.solve, dict(column, point_forces=column["point_forces"] + [
        dict(point_mm=xyz(15, 20, 0), force_N=xyz(0, 0, 60))])
    yield "unbalanced", vertical_strength.solve, column
    yield "lateral", vertical_strength.solve, dict(column, point_forces=[dict(point_mm=xyz(15,20,600), force_N=xyz(1,0,-50))])
    yield "load_path", structural_load.solve, load
    yield "lost_support", structural_load.solve, dict(load, load_cases=[dict(case, support_reactions_N=dict(case["support_reactions_N"], F0=zero))])
    yield "racking", structural_stiffness.solve, elastic
    yield "stiffness_gap", structural_stiffness.solve, dict(elastic, joint_stiffness=dict(elastic["joint_stiffness"], J0=None))
    yield "pose", assembly_pose.solve, aligned
    yield "insertion", assembly_motion.solve, motion
    yield "no_tool", assembly_motion.solve, dict(motion, tool_access=[])
    yield "stability", lambda arg: rigid_stability.solve(**arg), stable
    yield "overturn", lambda arg: rigid_stability.solve(**arg), dict(stable, load_cases=[dict(id="Pull", point_loads=[
        dict(id="L", part_id="A", point_mm=xyz(50, 50, 75), force_N=xyz(90, 0, 0))])])
    yield "chain", tolerance.linear_chain, chain


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plugin", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--cad", action="store_true")
    args = parser.parse_args()
    scripts = (args.plugin / "skills/image2project/scripts").resolve(strict=True)
    sys.path.insert(0, str(scripts))
    sys.addaudithook(offline)
    result = numerical()
    result["open_previews"] = open_projects()
    if args.cad:
        result["cad"] = solids()
    print(json.dumps(result))
