"""Regenerate verified STEP trials and capture only a reviewed Pareto selection."""
import base64
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory

from i2p_domain import engineering as domain, verification as verify, design_knowledge
from i2p_domain.design import fingerprint
from i2p_domain.discovery import _fields
from i2p_math.contracts import require
from i2p_storage import design_cases
from . import contact, verification
from .cadquery_adapter import candidates, parse_report, run_process, write_json

PLAN = (*verification.PLAN, "space", "cases")
SEARCH = (*PLAN, "engineering_sha256")
SELECT = (*SEARCH, "reviewed_search_sha256", "candidate_id")
WORKER = Path(__file__).with_name("engineering_engine.py")
BUILDER = WORKER.with_name("structure_engine.py")


def export(configuration, raw, original, variants):
    workers = {p.name: p.read_bytes() for p in (WORKER, BUILDER, contact.READER)}
    identity = fingerprint({k: hashlib.sha256(v).hexdigest() for k, v in workers.items()})
    choices = candidates(configuration)
    require(choices, "Configure a supported CadQuery interpreter")
    with TemporaryDirectory(prefix="i2p-engineering-") as temp:
        root = Path(temp).resolve()
        for name, data in workers.items():
            (root/name).write_bytes(data)
        (root/"source.step").write_bytes(raw)
        write_json(root/"input.json", dict(step_sha256=hashlib.sha256(raw).hexdigest(), original=original,
                                           variants=list(variants.values())))
        out, _ = run_process(choices[0], root/WORKER.name, [], 90, cwd=root, isolated=True)
        result = parse_report(out)
        require(result.get("ok") and len(result["variants"]) == len(variants) and
                all((root/k).read_bytes() == v for k, v in workers.items()) and
                (root/"source.step").read_bytes() == raw, "Changed CAD worker or incomplete export")
        generated = {}
        for i, key in enumerate(variants):
            data = (root/("candidate-%d.step" % i)).read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            require(digest == result["variants"][i]["step_sha256"], "Changed candidate STEP")
            generated[key] = dict(step_base64=base64.b64encode(data).decode(), step_sha256=digest)
    return identity, generated


def history(root, request, trials, original):
    if "case_sha256" not in request:
        return None
    record = design_cases.read(design_cases.directory(root), request["case_sha256"])
    require(record.get("record_type") == "ENGINEERING_OPTIMIZATION" and
            record["schema_version"] == design_knowledge.VERSION and record["original"] == original,
            "Incompatible engineering case")
    axes = [(x["target"], x["field"]) for x in request["space"]["variables"]]
    values = {(v["target"], v["field"]): v["value"] for v in record["variables"]}
    require(set(axes) == set(values), "Incompatible engineering variables")
    matching = next((t for t in trials if t["choices"] == [values[k] for k in axes]), None)
    require(matching, "Historical tuple is outside this design space")
    return dict(case_sha256=request["case_sha256"], candidate_id=matching["id"], authority="PROPOSAL_ONLY")


def capture(root, report, selected, request, original):
    variables = [dict(target=v["target"], field=v["field"], value=choice)
                 for v, choice in zip(request["space"]["variables"], selected["choices"])]
    record = dict(schema_version=design_knowledge.VERSION, record_type="ENGINEERING_OPTIMIZATION",
                  engine=design_knowledge.__version__, original=original, variables=variables,
                  search_sha256=report["search_sha256"], selected=selected["id"], metrics=selected["metrics"],
                  currency=report["currency"], assessment_sha256=selected["assessment_sha256"],
                  step_sha256=selected["step_sha256"], evidence="CONDITIONAL_AT_CAPTURE",
                  authority="CONCEPT_ONLY", production_release="NONE")
    pin, created = design_cases.publish(root, record)
    return dict(case_sha256=pin, status="SAVED" if created else "ALREADY_SAVED")


def replay(request, configuration, verified_step, root, keys):
    optional = (*verification.OPTIONS, "case_sha256")+(("remember",) if keys == SELECT else ())
    _fields(request, keys, optional, "engineering optimization")
    require(isinstance(request.get("remember", False), bool), "Expected boolean remember")
    criteria = verify.validate(request)
    inputs = {k: request[k] for k in contact.BASE+contact.OPTIONS if k in request}
    model = contact.mesh(inputs, configuration, verified_step)
    require(model["mesh_sha256"] == request["mesh_sha256"], "Changed original mesh")
    count = request.get("mode_count")
    state = verify.solve(model, request["scenario"], count, request.get("excitation"), request)
    parts = domain.boxes(model)
    trials = domain.prepare(request, parts)
    original = trials[0]["geometry"]
    require(not trials[0]["problem"], "Invalid original geometry")
    prior = history(root, request, trials, original)
    raw = base64.b64decode((verified_step or request)["step_base64"], validate=True)
    changes = {t["geometry"]: t["parts"] for t in trials if t["geometry"] != original and not t["problem"]}
    identity, files = export(configuration, raw, parts, changes if keys != PLAN else {})
    start = dict(domain.BASE, status="REVIEW_SPACE", original_parts=parts, baseline=state["summary"],
                 critical=domain.diagnose(dict(state, scenario=request["scenario"])),
                 evidence_sha256=fingerprint(dict(space=request["space"], criteria=criteria, cases=request["cases"])),
                 worker_sha256=identity, candidates=len(trials), new_geometries=len(changes), prior=prior)
    start["engineering_sha256"] = fingerprint(start)
    if keys == PLAN:
        return start
    require(request["engineering_sha256"] == start["engineering_sha256"], "Changed engineering plan")
    files[original] = {k: inputs[k] for k in contact.OPTIONS if k in inputs}
    cache = {(original, fingerprint(request["grid"])): model}
    rows, archive = [], {}
    # Evaluate a compatible historical tuple early without changing final tie ordering.
    sequence = sorted(trials, key=lambda t: (t is not trials[0], not prior or t["id"] != prior["candidate_id"]))
    for trial in sequence:
        geom = trial["geometry"]
        row = dict(id=trial["id"], choices=trial["choices"], geometry_sha256=geom)
        rows.append(row)
        if trial["problem"]:
            row.update(status="INVALID_GEOMETRY", reason=trial["problem"])
            continue

        def rebuild(grid):
            key = geom, fingerprint(grid)
            if key not in cache:
                args = dict(files[geom], grid=grid, source=request["source"])
                cache[key] = contact.mesh(args, configuration, verified_step if geom == original else None)
            return cache[key]

        try:
            current = rebuild(request["grid"])
            row["step_sha256"] = current["geometry"]["step_sha256"]
            require(current["topology"]["interfaces"].keys() == model["topology"]["interfaces"].keys(),
                    "Changed interface inventory")
            result = state if trial is trials[0] else verify.solve(current, trial["scenario"], count, trial["excitation"])
            outcome, details = domain.evaluate(request, result, trial, rebuild)
        except ValueError as exc:
            if trial is trials[0] or str(exc) not in (
                    "Changed interface inventory", "A balanced G22 solution is required",
                    "Refinement plane outside model", "Grid planes too close or too numerous",
                    "Too many STEP sample cells", "Excessive mesh density", "Total brick budget is 900",
                    "Use a grid with 1 to 384 free translation DOFs", "Reduce dynamic work",
                    "Brick aspect exceeds 25. Adjust pitch and refinement planes",
                    "Band work limit. Reduce mesh dimensions", "Unrestrained or poorly conditioned system",
                    "Excessive free thermal strain", "Unknown boundary face",
                    "Bilateral links require coincident planes", "Requested more shapes than free coordinates"):
                raise
            row.update(status="UNRESOLVED", reason=str(exc))
            continue
        row.update(outcome)
        archive[trial["id"]] = trial, result, details
    rows.sort(key=lambda r: r["id"])
    decision = domain.rank(rows, request["space"])
    report = dict(domain.BASE, engineering_sha256=start["engineering_sha256"], currency=request["space"]["currency"],
                  candidates=rows, prior=prior, **decision,
                  status="REVIEW_PARETO" if decision["best"] else "NO_VERIFIED_CANDIDATE")
    report["search_sha256"] = fingerprint(report)
    if keys == SEARCH:
        return report
    require(report["search_sha256"] == request["reviewed_search_sha256"], "Changed engineering search")
    key = request["candidate_id"]
    require(key in decision["pareto"], "Select a conditional Pareto candidate")
    selected = next(r for r in rows if r["id"] == key)
    trial, result, details = archive[key]
    summary = result["summary"]
    args = dict(files[trial["geometry"]], source=request["source"], grid=request["grid"],
                scenario=trial["scenario"], mesh_sha256=summary["mesh_sha256"],
                solution_sha256=summary["solution_sha256"], criteria=criteria, cases=request["cases"],
                plan_sha256=details["refinement"]["plan_sha256"],
                refinement_sha256=details["refinement"]["refinement_sha256"])
    if count:
        args.update(mode_count=count, modes_sha256=summary["modes_sha256"])
    if trial["excitation"]:
        args.update(excitation=trial["excitation"], response_sha256=summary["response_sha256"])
    selection = dict(domain.BASE, status="REVIEW_DESIGN", search_sha256=report["search_sha256"],
                     selected=selected, parts=trial["parts"], verification_inputs=args,
                     critical=domain.diagnose(dict(result, scenario=trial["scenario"])), **details)
    selection["selection_sha256"] = fingerprint(selection)
    selection["capture"] = (capture(root, report, selected, request, original) if request.get("remember")
                            else dict(status="NOT_REQUESTED"))
    return selection


def plan(request, configuration, verified_step=None, root=None):
    return replay(request, configuration, verified_step, root, PLAN)


def search(request, configuration, verified_step=None, root=None):
    return replay(request, configuration, verified_step, root, SEARCH)


def select(request, configuration, verified_step=None, root=None):
    return replay(request, configuration, verified_step, root, SELECT)
