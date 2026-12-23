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
    import toolbox
    for method, expected in cases["desktop"].items():
        inputs = toolbox.example(method)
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


def engineering_tools():
    from image2project import engineering as sdk
    methods = sdk.discover()["methods"]
    require(len(methods)==36 and len(set(sdk.NAMES))==36, "Unexpected engineering registry")
    for row in methods:
        name = row["method"]
        spec = sdk.describe(name)
        require(spec["example"].keys() <= spec["input_schema"]["properties"].keys(), "Missing inputs")
        if name not in sdk.CAD and name!="profile.design":
            sdk.receipt(name,spec["example"])
    base = sdk.example("panel.analyze")
    for width,operations,links in ((1200,134,127),(1300,146,134)):
        result = sdk.compute("panel.analyze",**dict(base,width_mm=width))
        require(result["counts"]["operations"]==operations and result["applications"]==links
                and result["checks"]==35 and result["status"]=="INCOMPLETE" and "cost" not in result["areas"]
                and not {"physical_inspection","material_confirmation","process_capability"} & set(result["blockers"]),
                "Panel review scope changed")
    row = dict(id="Board",material="EGGER_MDF_18",thickness_mm=18,u_mm=2440,v_mm=1220,available=6,grain_axis="U")
    stock = dict(source="Design specification",options=[row])
    common = dict(base,back_mm=0,stock=stock)
    priced = dict(common,stock=dict(stock,currency="CNY",options=[dict(row,unit_cost="120")]),
                  rates=dict(currency="CNY",source="Synthetic rates",cut_per_m="8"))
    plan = sdk.compute("panel.materials",**common)["materials"]
    require(plan==sdk.compute("panel.materials",**priced)["materials"] and plan["metrics"]["cuts"]==9
            and plan["metrics"]["sheets"]==1 and plan["cost"]["status"]=="NOT_REQUESTED",
            "Rates changed a physical layout")
    require(sdk.compute("panel.cost",**priced)["cost"]["status"]=="PARTIAL","Optional pricing changed")
    loaded = sdk.compute("panel.analyze",**dict(common,load_N=100,deflection_limit_mm=10))
    require(loaded["completion"]["load_checks"]=="VERIFIED_WITHIN_SCOPE"
            and loaded["completion"]["interface_checks"]=="INCOMPLETE"
            and loaded["status"]=="INCOMPLETE","A local check qualified unrelated interfaces")
    unpriced = sdk.example("manufacturing.nesting_optimize")
    del unpriced["currency_code"]
    for item in unpriced["stock_options"]:
        del item["cost_per_sheet"]
    layout = sdk.compute("manufacturing.nesting_optimize",**unpriced)
    require(layout["status"]=="PASS" and "currency_code" not in layout["report"],"Physical nesting needs rates")
    floor = sdk.example("engineering.floor_equilibrium")
    floor.update(friction_coefficient=None,load_cases=floor["load_cases"][:1])
    require(sdk.compute("engineering.floor_equilibrium",**floor)["status"]=="INCOMPLETE","Missing friction ignored")
    return len(methods)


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
        part = dict(meshes=["M001"],role="Side",material="Oak",process="Profile")
        obj = dict(source=source.name, model="part.obj", unit="cm", parts=dict(Side=part))
        first = dict(project["guide"]["resume"], request_id="draft", design_result=obj)
        saved = run(root, False, first)
        require(saved["observed"]["dimensions_mm"] == [20, 30, 0], "OBJ scale changed")
        from engineering_tools import record
        args = dict(saved["guide"]["resume"],action="save",slot="Span",method="geometry.even_openings",
                    inputs=dict(divider_count=1,thickness_mm=2),targets=["Side"],
                    inputs_origin=dict(divider_count="host_proposal",thickness_mm="assumption"),
                    geometry_inputs=dict(span_mm=dict(mesh="Side",axis="x")))
        receipt = record(root,args)
        require(receipt["receipt"]["result"]["value_mm"]==9 and record(root,args)["id"]==receipt["id"],
                "Wrong geometry measurement or slot replay")
        source.write_bytes(b"# Revised source")
        require(run(root, False, first)["replayed_revision"] == 1, "Repeated capture advanced revision")
        for bad in (dict(first, request_id="stale"),
                    dict(saved["guide"]["resume"], design_result=dict(obj, parts=dict(A=part,B=part))),
                    dict(saved["guide"]["resume"], design_result=dict(obj, parts=dict(A=dict(part,meshes=["M002"])))),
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
        scope = latest["guide"]["resume"]
        require(record(root,dict(scope,action="get",slot="Span",revision=1))["applicability"]=="HISTORICAL"
                and not record(root,dict(scope,action="list"))["records"],"Historical evidence reused")
        try:
            record(root,args)
        except ValueError:
            pass
        else:
            raise ValueError("Stale evidence accepted")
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
        require(changes["part_changes"]["geometry"]==["Side"] and
                observe("summary")["part_basis"]=="HOST_DECLARED","Lost stable part comparison")
        require(changes["dimensions_delta_mm"] == (1, 0, 0) and changes["added_triangles"] == 1 and
                changes["removed_triangles"] == 1, "Open revision comparison changed")
        mesh = observe("summary")["meshes"][0]
        require(mesh["surface_mm2"] == 315 and mesh["signed_volume_mm3"] is None, "Invalid open surface")
        cut = observe("section", normal=[0, 2, 0], offset_mm=10)
        require(cut["segment_count"] == 1 and cut["line_length_mm"] == 14, "Incorrect plane section")
        hit = observe("ray", origin_mm=[2, 2, 6], direction=[0, 0, -1])["hits"][0]
        require(hit["part"]=="Side","Ray hit lost part identity")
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


def revision_checks():
    from workspace_input import Handoff as column
    import shutil
    import zipfile
    from open_design import run, workspace
    from project_archive import restore
    from engineering_tools import record
    from toolbox import compute, example
    from library import decode, read, sha

    def reject(operation,reason):
        try:
            operation()
        except ValueError as error:
            require(reason in str(error),str(error))
            return
        raise ValueError("Accepted "+reason)

    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp).resolve()
        root = base/"store"
        root.mkdir()
        marker = b"Image2Project/1\n"
        (root/".image2project-journal").write_bytes(marker)
        from journal import project_lock
        with project_lock(root/"lock"):
            try:
                with project_lock(root/"lock"):
                    raise AssertionError("Overlapping project writes")
            except ValueError as exc:
                require("Project busy" in str(exc),"Missing project busy response")
        start = run(root,True,dict(brief="Free assembly"))
        source = Path(start["design"])/"source.py"
        source.write_bytes(b"raise AssertionError()")
        (Path(start["assets"])/"private.txt").write_bytes(b"local only")
        mesh = Path(start["outputs"])/"pair.obj"
        parts = {key:dict(role="Side",material="Oak",process="Profile",meshes=[group])
                 for key,group in (("Lower","M001"),("Upper","M002"))}
        spec = dict(source=source.name,model=mesh.name,parts=parts,unit="mm",assets=["private.txt"])
        def capture(scope,token,h,**extra):
            lines = []
            for i,z in enumerate((0,h)):
                lines += ["g board"+str(i),f"v 0 0 {z}",f"v 24 0 {z}",f"v 0 30 {z}",
                          f"f {3*i+1} {3*i+2} {3*i+3}"]
            mesh.write_text("\n".join(lines),encoding="utf8")
            return run(root,False,dict(scope,request_id=token,design_result=spec,**extra))
        gap = dict(kind="gap",parts=["Lower","Upper"],origin_mm=[3,4,5],direction=[0,0,1],target=10,tolerance_mm=.01)
        first = capture(start["guide"]["resume"],"one",10,intent=dict(checks=dict(gap=gap)))
        args = first["guide"]["resume"]
        require(first["acceptance"]["status"]=="PASS" and args["expected_revision_sha256"]==first["revision_sha256"],
                "Wrong initial measurement")
        reject(lambda:capture(dict(args,expected_revision_sha256="a"*64),"fork",10),"REVISION_MISMATCH")
        reject(lambda:run(root,False,dict(args,request_id="scale",design_result=dict(spec,unit="m"))),"CHECK_UNITS")
        reject(lambda:run(root,False,dict(args,observation=dict(operation="measure",
                picks=[dict(mesh="M001",triangle=0)]))),"MISSING_PICK")
        two = capture(args,"two",20)
        require(two["acceptance"]["status"]=="FAIL" and two["changes"]["review_only"] and
                two["changes"]["fallback_revision_sha256"]==first["revision_sha256"],"Changed gap not detected")
        from unittest.mock import patch
        import open_design
        restore_request = dict(two["guide"]["resume"],request_id="restore",restore_revision=1)
        _,meta,current = open_design.load(root,two["project_id"])
        history = set((meta/"history").iterdir())
        original = open_design.atomic
        def interrupt(path,data):
            if path==meta/"project.json":
                raise PermissionError("Synthetic write conflict")
            return original(path,data)
        with patch.object(open_design,"atomic",interrupt):
            try:
                run(root,False,restore_request)
            except PermissionError as exc:
                state = open_design.restore_failure(root,restore_request,exc)
                require(state["phase"]=="PUBLISH_HEAD" and state["restore_status"]=="NOT_IN_HISTORY",
                        "Ambiguous interrupted restore")
            else:
                raise AssertionError("Expected interrupted restore")
        require(open_design.load(root,two["project_id"])[2]==current and set((meta/"history").iterdir())==history,
                "Interrupted restore left an unpublished revision")
        latest = run(root,False,restore_request)
        scope = latest["guide"]["resume"]
        require(latest["acceptance"]["status"]=="PASS" and latest["revision"]==3
                and latest["restored_sha256"]==first["revision_sha256"] and not latest["handoff"]
                and latest["model_sha256"]==first["model_sha256"],"Restore failed")
        for span,expected in ((360,.288),(720,2.304),(1440,18.432)):
            beam = dict(span_mm=span,depth_mm=150,thickness_mm=15,total_load_N=100,elastic_modulus_MPa=5000)
            require(abs(compute("engineering.shelf_beam",**beam)["max_deflection_mm"]-expected)<.001,"Beam drift")
        saved = record(root,dict(scope,action="save",method="engineering.shelf_beam",slot="Beam",inputs=beam,
                        targets=["Upper"],inputs_origin={k:"assumption" for k in beam},dependencies=["bearing span"]))
        def handoff(token,action,**params):
            return run(root,False,dict(scope,request_id=token,handoff=dict(action=action,**params)))
        before = handoff("before","verify")["verdict"]
        require(before["copy_status"]=="NOT_VERIFIED" and before["coverage"]["package"] is None
                and before["coverage"]["calculations"]["operating_floor_case"]=="NOT_RECORDED",
                "Inferred a package, copy or floor analysis")
        def change_probe(token,probe,reason):
            return run(root,False,dict(scope,request_id=token,intent=dict(
                reason=reason,checks=dict(gap=probe,minimum=dict(kind="position",part="model",direction=[0,0,1],
                                                               side="min",target=0)))))["verdict"]
        blocked = change_probe("blocked_line",dict(gap,parts=["Upper","Lower"]),"Check target order")
        probe = blocked["coverage"]["geometry"]["probes"]["gap"]
        require(blocked["requirements"]=="REVIEW" and probe["reason"]=="OCCLUDED_OR_AMBIGUOUS"
                and probe["actual"]=="Lower" and probe["hits"][1]["part"]=="Upper","Occlusion lost")
        moved = change_probe("clear_line",dict(gap,origin_mm=[5,4,5]),"Move to solid face")
        detail = moved["coverage"]["geometry"]
        require(detail["declared"]==2 and detail["change_reason"]=="Move to solid face"
                and detail["probes"]["minimum"]["scope"]=="PROJECTION_EXTREMUM_ONLY"
                and detail["probes"]["gap"]["origin_mm"]==[5,4,5]
                and [h["part"] for h in detail["probes"]["gap"]["hits"]]==["Lower","Upper"],"Probe scope lost")
        raw = b"label,count\nBoard,2"
        (mesh.parent/"labels.csv").write_bytes(raw)
        host = dict(name="labels.csv",sha256=sha(raw),purpose="bom",revision_sha256=latest["revision_sha256"],parts=[])
        draft = handoff("host","prepare",scope="Host table",attachments=[host])
        retry = handoff("host","prepare",scope="Host table",attachments=[host])
        details = draft["verdict"]["coverage"]["package"]
        require(draft["verdict"]==retry["verdict"] and details["process"]["status"]=="NOT_PROVIDED"
                and details["process"]["load"]=="NOT_VERIFIED" and details["host_verification"]=="BYTES_ONLY"
                and details["unbound_tables"]==["host/labels.csv"] and draft["verdict"]["documents"]=="DISCUSSION_ONLY"
                and draft["verdict"]["engineering"]=="REVIEW_REQUIRED","Table implied process validation")
        with zipfile.ZipFile(Path(draft["handoff"]["folder"])/"design.zip") as archive:
            page = archive.read("index.html")
            require(b"No checkable process" in page and b"engineering.shelf_beam" in page and b"Bytes only" in page,
                    "Incomplete cover")
        for slot,method in (("Floor","engineering.floor_equilibrium"),("Fit","engineering.interface_envelope")):
            inputs = example(method)
            if slot=="Fit":
                inputs["capacity_N"] = None
            record(root,dict(scope,action="save",method=method,slot=slot,inputs=inputs,targets=["model"],
                             inputs_origin={k:"assumption" for k in inputs}))

        def offer(token,status,**params):
            item = handoff(token,"prepare",scope="Nominal pair",**params)["handoff"]
            manifest = decode(read(Path(item["folder"])/"manifest.json",item["handoff_sha256"]))
            page,files = workspace(root,scope["project_id"],{})
            require(item["status"]=="DRAFT" and not any(k.endswith("/design.zip") for k in files)
                    and manifest["process"]["status"]==status and manifest["gaps"]==item["gaps"]
                    and manifest["production_release"]=="NONE" and manifest["machine_execution"]=="DISABLED"
                    and page["versions"][0]["delivery"]==item==handoff("read","verify")["handoff"]
                    and item==run(root,False,dict(scope,reply="resume"))["handoff"],"Draft or review drift")
            require(["/load","INCOMPLETE"] in item["risks"]["Fit"] and ["/status","FAIL"] in item["risks"]["Floor"]
                    and any("minimum_edge_distance" in k and v<0 for k,v in item["risks"]["Floor"]),"Risk lost")
            return item

        offer("plain","NOT_PROVIDED")
        sink = dict(id="Head",part="Lower",face="z_max",setup_face="z_min",center_mm=[7,7],
                    angle_deg=90,bore_mm=3,depth_mm=1,diameter_mm=5)
        bad = offer("bad","DISCREPANCY",process=dict(countersinks=[sink]))
        reject(lambda:handoff("blocked","confirm",handoff_sha256=bad["handoff_sha256"],user_confirmed=True),
               "RESOLVE_PROCESS_DISCREPANCIES")
        table = mesh.parent/"summary.csv"
        def attachment(text):
            raw = text.encode("utf-8-sig")
            table.write_bytes(raw)
            return dict(name=table.name,sha256=sha(raw),purpose="bom",revision_sha256=latest["revision_sha256"],
                        parts=["Lower"])
        for text,reason in ((f"{column.REVISION},{column.NUMBER}\n2,K01","STALE_TABLE"),("part\nUpper","TABLE_PART_MISMATCH"),
                            (f"{column.PART},part\nLower,Lower","INVALID_TABLE"),(f"{column.PART},{column.DRAWING}\nLower,","INVALID_TABLE_ROW"),
                            (f"{column.NUMBER},{column.BOARD}A\nK01","INVALID_TABLE_ROW"),("model_sha256\n"+"a"*64,"STALE_TABLE"),
                            ("revision_sha256\n"+"a"*64,"STALE_TABLE")):
            reject(lambda:handoff("offer","prepare",scope="Table",attachments=[attachment(text)]),reason)
            require(handoff("read","verify")["handoff"]==bad,"Rejected table changed draft")
        item = offer("offer","REVIEW",process=dict(countersinks=[dict(sink,setup_face="z_max")]),
                     attachments=[attachment(f"{column.PART},{column.DRAWING},{column.REVISION}\nLower,P001,3")])
        require(item["completeness"]=="DISCUSSION_ONLY" and {"REVIEW COUNTERSINK_LOCAL_CENTER Head",
                "REVIEW COUNTERSINK_FACE Head","REVIEW NO_NATIVE_DRAWING Lower host/summary.csv"}<=set(item["gaps"]),
                "Missing targeted review")
        with zipfile.ZipFile(Path(item["folder"])/"design.zip") as z:
            require(not any("private.txt" in name for name in z.namelist()),"Reference exposed")
        confirmed = handoff("confirm","confirm",handoff_sha256=item["handoff_sha256"],user_confirmed=True)
        latest_review = handoff("verify","verify")
        require(confirmed["verdict"]==latest_review["verdict"]==workspace(root,scope["project_id"],{})[0]["versions"][0]["verdict"]
                and latest_review["review_state"]=="DESIGN_REVIEWED" and confirmed["verdict"]["engineering"]=="FAIL"
                and confirmed["verdict"]["production_release"]=="NONE","Review cleared an adverse result")
        require(workspace(root,scope["project_id"],{})[0]["versions"][0]["delivery"]["status"]=="CONFIRMED",
                "Confirmation absent from workspace")
        original = Path(item["folder"])/"design.zip"
        copy = mesh.parent/"copy.zip"
        shutil.copyfile(original,copy)
        def verify_copy(path,status):
            result = handoff("verify","verify",copy=path.name)
            check = result["copy_check"]
            require(check["status"]==status==result["verdict"]["copy_status"]
                    and result["verdict"]["engineering"]=="FAIL" and result["handoff"]==latest_review["handoff"]
                    and check["verified"]==(status!="INVALID_COPY"),"Copy status changed the internal review")
            if path.is_file():
                require(check["zip_sha256"]==sha(read(path)),"Wrong ZIP digest")
            else:
                require("zip_sha256" not in check,"Directory given a ZIP digest")
            if status=="INVALID_COPY":
                require(result["verdict"]["documents"]=="INVALID_COPY","Copy mismatch hidden")
            return check
        exact = verify_copy(copy,"EXACT_ZIP")
        require(exact["byte_identical"] and exact["zip_sha256"]==item["zip_sha256"],"Exact copy not recognized")
        unpacked = mesh.parent/"files"
        with zipfile.ZipFile(original) as z:
            z.extractall(unpacked)
            entries = {k:z.read(k) for k in z.namelist()}
        verify_copy(unpacked,"CONTENTS_MATCH")
        with zipfile.ZipFile(copy,"w",zipfile.ZIP_STORED) as z:
            for name,raw in entries.items():
                z.writestr(name,raw)
        packed = verify_copy(copy,"REPACKED")
        require(not packed["byte_identical"] and packed["contents_sha256"]==exact["contents_sha256"],
                "Repacking confused with an exact copy")
        with zipfile.ZipFile(copy,"w") as z:
            z.writestr("other.txt",b"other")
        verify_copy(copy,"INVALID_COPY")
        (unpacked/"index.html").write_bytes(entries["index.html"]+b" ")
        require(verify_copy(unpacked,"INVALID_COPY")["issue_count"]==1,"Changed file missed")
        require(handoff("again","verify")["verdict"]==latest_review["verdict"],"Copy result leaked")
        package = handoff("archive","backup")
        clean = base/"clean"
        (clean/".transfers").mkdir(parents=True)
        (clean/".image2project-journal").write_bytes(marker)
        shutil.copyfile(package["archive"],clean/".transfers"/Path(package["archive"]).name)
        request = dict(project_id=scope["project_id"],handoff=dict(action="import",trusted_archive=True,
                       archive_sha256=package["archive_sha256"]))
        restored = restore(clean,request)
        require(restored["revision_sha256"]==latest["revision_sha256"] and restored["integrity"]["missing_references"]
                and record(clean,dict(scope,action="get",slot="Beam"))["id"]==saved["id"],"Broken archive")
        reject(lambda:restore(clean,request),"PROJECT_ID_EXISTS")
        stale = change_probe("move_again",gap,"Return to original probe")
        require(stale["documents"]=="STALE" and stale["coverage"]["package"] is None
                and handoff("stale","verify",copy=copy.name)["copy_check"]["issues"]==["NO_CURRENT_HANDOFF"],
                "Stale process or package reused")
        (Path(latest["folder"])/".image2project"/"evidence"/latest["revision_sha256"]/(saved["id"]+".json")).write_bytes(b"changed")
        require("evidence/Beam" in handoff("audit","verify")["verification"]["damaged"],"Damaged evidence counted")
        reject(lambda:handoff("another","prepare",scope="Second review"),"DAMAGED")


def process_checks():
    from process_checks import check
    parts = dict(P=dict(drawing="P001"))
    op = dict(kind="hole",face="z_min",center_mm=[4,6],diameter_mm=3)
    geometry = dict(parts=dict(P=dict(machining=[op],size_mm=[24,12,6])))
    plan = dict(sheets=[dict(id="Stock",size_mm=[60,60])],
        placements=[dict(id="P",sheet="Stock",origin_mm=[2,2],rotation_deg=90,drawing="P001")],
        holes=[dict(id="Hole",part="P",operation=1,sheet_xy_mm=[8,6],face="z_min",diameter_mm=3)])
    require(not check(plan,parts,geometry,{})["issues"],"Rotated hole")
    plan["holes"][0]["sheet_xy_mm"] = [4,6]
    require(check(plan,parts,geometry,{})["issues"]==["HOLE_MISMATCH P Hole"],"Hole mismatch missed")

    from profile_design import manufacturing,check_bores
    block = dict(id="P",size_mm=[80,12,90],axes=[[1,0,0],[0,1,0],[0,0,1]],origin_mm=[0,0,0],
                 profile={"type":"box"},stock=dict(source="cut",thickness_axis="y",datum="local_min",
                 flip="about_u",rotations=[0,180]),machining=[dict(op,depth_mm=5)])
    frame = manufacturing(block)
    require(frame["blank_mm"]==[80,90,12] and frame["operations"][0]["world_mm"]==[4,6,0],"End setup")
    try:
        check_bores(dict(block,machining=[dict(op,face=f,depth_mm=48) for f in ("z_min","z_max")]))
    except ValueError as error:
        require("BORE_OVERLAP_MM P 6.0" in str(error),"Incorrect overlap")
    else:
        raise ValueError("Opposed holes missed")

    sink = dict(id="P1-5",part="P",face="z_max",setup_face="z_max",center_mm=[700,700],
                angle_deg=90,bore_mm=3,depth_mm=1,diameter_mm=5)
    for face in ("z_min","z_max"):
        plan = dict(countersinks=[dict(sink,face=face,setup_face=face)])
        free = check(plan,parts,{}, {})
        require(free["status"]=="REVIEW" and free["review"]=={"COUNTERSINK_LOCAL_CENTER":["P1-5"],
                "COUNTERSINK_FACE":["P1-5"]},"Unverified countersink")
    local = dict(size_mm=[360,720,18],origin_mm=[100,200,0],axes=[[0,1,0],[-1,0,0],[0,0,1]],
                 profile=dict(type="box"),machining=[op])
    controlled = check(plan,parts,dict(parts=dict(P=local)),{})
    require(controlled["issues"]==["COUNTERSINK_OUT_OF_BOUNDS P1-5 P"] and
            controlled["review"]=={"COUNTERSINK_FACE":["P1-5"],"NO_LAYOUT":["sheets"],
                "VERIFY_STOCK_SETUP_ONLY":["P"],"ASSEMBLY_SEQUENCE":["steps"]},"Local envelope")
    require(check(dict(countersinks=[dict(sink,center_mm=[4,6])]),parts,dict(parts=dict(P=local)),{})["status"]=="REVIEW",
            "Bore face used as countersink evidence")
    require("COUNT_MISMATCH countersinks" in check(dict(expected=dict(countersinks=1)),parts,{}, {})["issues"],
            "Missing countersink")

    parts = {k:dict(features=["K"] if k in ("A","B") else []) for k in "ABCD"}
    plate = dict(size_mm=[24,12,6],profile=dict(points_mm=[[0,0],[6.4,0],[6.4,12],[0,12]]))
    geo = dict(parts=dict.fromkeys(parts,plate),connections=dict(X=dict(parts=["A","B"]),Y=dict(parts=["C","D"])))
    slots = [dict(id=k,part=k,direction=1 if k in "AC" else -1,edge=0,width_mm=6.4,
                  tolerance_mm=.1,thickness_tolerance_mm=.1,included_in_contour=True) for k in parts]
    pairs = [dict(id="X",slots=["B","A"],seat="seated"),dict(id="Y",slots=["C","D"],seat="root_gap")]
    lock = dict(id="L",hardware="K",parts=["B","A"])
    plan = dict(slots=slots,pairs=pairs,hardware=[dict(id="K")],locks=[lock])
    def inspect(**changes):
        return check(dict(plan,**changes),parts,geo,dict(interfaces=[dict(id="X",gap_mm=0,contact_mm2=10)]))
    require(inspect()["review"]=={"SLOT_ROOT_SEATING":["X","Y"],"NO_LAYOUT":["sheets"],
            "VERIFY_STOCK_SETUP_ONLY":list("ABCD"),"ASSEMBLY_SEQUENCE":["steps"]} and not inspect()["issues"],"Registration drift")
    swapped = inspect(pairs=[dict(pairs[0],slots=["A","D"]),dict(pairs[1],slots=["C","B"])],
                      locks=[dict(lock,parts=["C","D"])])
    require(len(swapped["issues"])==3 and all(any(msg.startswith(code) and "expected=" in msg and "actual=" in msg
            for msg in swapped["issues"]) for code in ("PAIR_PART_MISMATCH X","PAIR_PART_MISMATCH Y",
            "LOCK_PART_MISMATCH K")),"Swapped bindings missed")
    parts["C"]["features"] = ["K"]
    del geo["connections"]["X"]
    require(inspect()["review"]["LOCK_BINDING"]==["K"] and inspect()["review"]["PAIR_BINDING"]==["X"]
            and not inspect()["issues"],"Ambiguity treated as conflict")
    require({"CHECK_DUPLICATE_CUT A","INSERTION_DIRECTION X","CHECK_PREDECESSOR Step"}<=set(inspect(
            slots=[dict(slots[0],direction=-1,operation=1),*slots[1:]],steps=[dict(id="Step",after=["Missing"])])["issues"]),
            "Existing process checks lost")


def table_checks():
    from workspace_input import Handoff as column
    from handoff import check_table
    parts = dict(SP=dict(drawing="P017"),R3=dict(drawing="P013"))
    expected = dict(revision="4",revision_sha256="a"*64,model_sha256="b"*64,design_sha256="c"*64)
    def verify(text,problem=None):
        try:
            review = check_table(text.encode("utf-8-sig"),"sample.csv",list(parts),parts,expected)
        except ValueError as exc:
            require(problem and str(exc).startswith(problem) and "sample.csv line=2" in str(exc)
                    and "expected=" in str(exc) and "actual=" in str(exc),str(exc))
            return
        require(not problem,"Accepted "+str(problem))
        return review
    for header in ("part,drawing,revision",f"{column.PART},{column.DRAWING},{column.REVISION}",f"{column.NUMBER},{column.NATIVE_DRAWING},{column.REVISION}",f"{column.PANEL},{column.NATIVE_DRAWING},{column.REVISION}",
                   f" Part_ID , {column.DRAWING} ,ReVision"):
        for values,error in (("SP,P013,4","TABLE_DRAWING_MISMATCH"),("SP,P017,3","STALE_TABLE"),
                             ("SP,P013,3","TABLE_DRAWING_MISMATCH"),("sp,P017,4","TABLE_PART_MISMATCH")):
            verify(header+"\n"+values,error)
        require(not verify(header+"\nSP,P017,4"),"Unexpected binding review")
    require(not verify(f"{column.PANEL},{column.PART},{column.DRAWING}\n01,SP,P017") and verify(f"{column.NUMBER},{column.BOARD}A,{column.BOARD}B\nK01,SP,R3")==["UNBOUND_PART_TABLE"]
            and verify(f"{column.PART},{column.QUANTITY}\nS4,4")==["UNBOUND_PART_TABLE"],"Ambiguous column mapping")
    verify("design_sha256\n"+"d"*64,"STALE_DESIGN_TABLE")


def fit_limits():
    from fit_review import review
    parts = {"A":{},"B":{}}
    spec = dict(kind="dowel",parts=list(parts),source="Synthetic bound",unit="mm",
                conditions="Bilateral",independent=True,values=dict(hole_depth=[14.4,.2],exposed=[14,.5]),
                limits=dict(bottom=[-.1,None]))
    def bottom():
        return review({"J":spec},parts,{})["records"][0]["checks"]["bottom"]
    row = bottom()
    require(row["status"]=="CONFLICT" and [row[k+"_mm"] for k in ("nominal","lower","upper")]
            ==["0.4","-0.3","1.1"],"Blind bore interference missed")
    spec["values"]["hole_depth"] = [14.8,.2]
    require(bottom()["lower_mm"]=="0.1","Correction not recomputed")
    spec["independent"] = False
    require(bottom()["status"]=="UNVERIFIED","Correlated bounds passed")
    spec["independent"] = True
    del spec["values"]["exposed"]
    require(bottom()["status"]=="UNVERIFIED","Missing exposure passed")


def profile_revisions():
    from library import decode, encode, read, sha
    from open_design import run
    from toolbox import example
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        (root/".image2project-journal").write_bytes(b"Image2Project/1\n")
        project = run(root,True,dict(brief="Profile pair"))
        (Path(project["assets"])/"ref.txt").write_bytes(b"local reference")
        request = dict(project["guide"]["resume"],request_id="first",rebuild=dict(
            method="profile.design",inputs=example("profile.design"),assets=["ref.txt"]))
        one = run(root,False,request)
        folder = Path(one["snapshot"])/"documents"
        original = decode(read(folder/"receipt.json"))
        geo = decode(read(folder/"geometry.json"))
        pin = geo.pop("sha256")
        require(pin==sha(encode(geo)) and one["source_sha256"]==original["input_sha256"] and
                {"P001.dxf","P002.dxf","P003.dxf","drawings.pdf","connections.csv","assembly.step",
                 "inspection-plan.csv","parts.json","operations.csv"}<=original["artifacts"].keys(),
                "Missing profile evidence")
        require(geo["parts"]["Cap"]["machining"][-1]["size_mm"]==[12.4,28.4]
                and set(one["parts"])=={"Base","Cap","Pin_Peg"},"Joint orientation or mesh identity changed")
        for change in (dict(side_gap_mm=0),dict(anchor_mm=[0,0])):
            try:
                run(root,False,dict(one["guide"]["resume"],request_id="bad",
                    rebuild=dict(changes=dict(connections=dict(Tab=change)))))
            except ValueError:
                continue
            raise ValueError("Invalid joint advanced the project")
        second = dict(one["guide"]["resume"],request_id="next",rebuild=dict(
            changes=dict(connections=dict(Tab=dict(anchor_mm=[55,72],size_mm=[30,10])))))
        two = run(root,False,second)
        new = Path(two["snapshot"])/"documents"
        receipt = decode(read(new/"receipt.json"))
        require(two["changes"]["interfaces"] and "operations.csv" in two["changes"]["changed_files"]
                and two["fits"]["revision_sha256"]==two["revision_sha256"]
                and receipt["cross_check"]["parts"]==len(two["parts"]),"Missing revision or document checks")
        require(run(root,False,second)["replayed_revision"]==2 and
                receipt["parent_revision_sha256"]==one["revision_sha256"] and
                read(new.parent/"assets"/"ref.txt")==b"local reference","Rebuild lost revision or reference")
        for name in ("P001.dxf","P002.dxf","model.glb","operations.csv","assembly.step","engineering.json"):
            require(sha(read(folder/name))==original["artifacts"][name]!=receipt["artifacts"][name]
                    and sha(read(new/name))==receipt["artifacts"][name],"Stale output "+name)
        result = run(root,False,dict(two["guide"]["resume"],observation=dict(operation="compare",base_revision=1)))
        require(result["observation"]["part_changes"]["geometry"]==["Base","Cap"] and
                result["engineering_status"]==two["completion"]["engineering"]=="REVIEW_REQUIRED",
                "Lost part or review status after rebuild")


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
    drawings = status.get("drawings",{})
    if drawings.get("ezdxf") and drawings.get("reportlab"):
        profile_revisions()
        from production_design import documents
        from toolbox import example
        from open_mesh import parse
        review,files,_ = documents(example("panel.analyze"),"a"*32,1,"b"*64)
        require(review["operations"]==134 and review["status"]["production_release"]=="NONE"
                and "cost.csv" not in files and b"cost.csv" not in files["materials.html"]
                and {"bom.csv","assembly.step","drawings.pdf","inspection-plan.csv","assembly.html"}<=files.keys()
                and any(name.endswith(".dxf") for name in files),"Incomplete panel documents")
        _,_,geometry = parse("model.glb",files["model.glb"],"m")
        require(all(abs(a-b)<0.001 for a,b in zip(geometry["dimensions_mm"],[1200,400,800])),
                "Panel document preview changed scale")
        return status["version"],"PROFILE_AND_PANEL_PDF_DXF"
    return status["version"],"SKIPPED_REQUIRES_EZDXF_AND_REPORTLAB"


def mechanical_cases():
    """Synthetic values exercise bounds and evidence states, not recommended cabinet properties."""
    from engineering import assembly_pose, assembly_motion, structural_load, structural_stiffness
    from engineering import vertical_strength, rigid_stability, tolerance

    def xyz(*values):
        return list(map(str, values))

    zero = xyz(0, 0, 0)
    from toolbox import example
    beam = example("mechanics.beam")
    column = example("mechanics.vertical_strength")
    column["point_forces"].pop()
    load = example("mechanics.structural_load")
    case = load["load_cases"][0]
    elastic = example("mechanics.structural_stiffness")
    aligned = example("assembly.pose")
    motion = example("assembly.motion")
    stable = example("mechanics.rigid_stability")
    chain = example("tolerance.linear_chain")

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
    revision_checks()
    process_checks()
    table_checks()
    fit_limits()
    result["open_previews"] = open_projects()
    result["engineering_tools"] = engineering_tools()
    if args.cad:
        result["cad"],result["drawing_checks"] = solids()
    print(json.dumps(result))
