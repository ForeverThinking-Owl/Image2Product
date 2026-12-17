"""Bind independent Core calculations to a staged panel model before journal publication."""
from core_client import API, BEAM, BLANK, METRICS, OPENING, CalculationError, compare, configured, digest


def probe(reference=None):
    client = configured()
    inputs = dict(span_mm=500, depth_mm=300, thickness_mm=18, total_load_N=20, elastic_modulus_MPa=3000)
    if client:
        row, = client.calculate([(BEAM, inputs)], reference)
        result = row["result"]
        info = dict(mode=client.mode, api=API, engine_sha256=client.engine, backend=row["backend"]["kind"])
    else:
        if reference is None:
            raise CalculationError("CORE_REFERENCE_REQUIRED")
        result = reference(BEAM, inputs)
        info = dict(mode="embedded")
    if result["max_deflection_mm"] <= 0:
        raise CalculationError("COMPUTE_PROBE_FAILED")
    return info


def checks(ir):
    """Only measured or modeled numerical fields cross the boundary. No IDs or project data."""
    parts = ir.get("parts", {})
    if not parts:
        return
    if ir.get("clear_height_mm") is not None and ir["derivation"]["clear_height_mm"] == OPENING:
        v = {k: f["value"] for k, f in ir["facts"].items()}
        thickness = v["thickness_mm"]
        free = v["height_mm"] - (int(v["bottom"]) + int(v["top"])) * thickness
        yield "layout", OPENING, dict(span_mm=free, thickness_mm=thickness,
                                      divider_count=v["dividers"]), dict(value_mm=ir["clear_height_mm"])
    for key, part in sorted(parts.items()):
        blank = part.get("core_mm")
        if not blank:
            continue  # A failed substrate design has no blank to measure.
        u, v, _ = part["finished_mm"]
        bands = {edge: part["edges"][edge]["band_mm"] for edge in ("uMin", "uMax", "vMin", "vMax")}
        yield key, BLANK, dict(finished_u_mm=u, finished_v_mm=v, bands=bands), dict(
            blank_u_mm=blank[0], blank_v_mm=blank[1])
        density = part["material"].get("density_kg_m3")
        if density is not None:
            yield key, METRICS, dict(u_mm=blank[0], v_mm=blank[1], thickness_mm=blank[2],
                                     density_kg_m3=density), {}
    for load in ir.get("loads", []):
        if load.get("algorithm") != BEAM or "result_mm" not in load:
            continue
        key = load["target"]
        _, depth, thickness = parts[key]["finished_mm"]
        inputs = dict(span_mm=load["span_mm"], depth_mm=depth, thickness_mm=thickness,
                      total_load_N=load["load_N"], elastic_modulus_MPa=load["modulus_MPa"])
        yield key, BEAM, inputs, dict(max_deflection_mm=load["result_mm"],
                                      max_bending_stress_MPa=load["stress_MPa"])
        for trial in load.get("alternatives", []):
            yield key + "/" + trial["id"], BEAM, dict(inputs, elastic_modulus_MPa=trial["modulus_MPa"]), dict(
                max_deflection_mm=trial["result_mm"])


def bind(doc, report, reference=None):
    client = configured()
    if not client:
        return
    # Deduplicate identical jobs only inside this revision. Keep every application and target.
    jobs, links = {}, []
    for target, name, inputs, expected in checks(doc["product_ir"]):
        key = digest([name, inputs])
        jobs[key] = (name, inputs)
        links.append((target, key, expected))
    if not jobs:
        return
    receipts = dict(zip(jobs, client.calculate(jobs.values(), reference)))
    # A value within the floating-point tolerance can still cross a design limit.
    limits = {row["target"]: row["limit"] for row in doc["product_ir"].get("loads", [])
              if row.get("algorithm") == BEAM and row.get("limit") is not None}
    for target, key, fields in links:
        receipt = receipts[key]
        for field, expected in fields.items():
            compare(receipt["result"][field], expected, receipt["algorithm"], target + "." + field)
        if target in limits and "max_deflection_mm" in fields:
            limit = limits[target]
            compare(receipt["result"]["max_deflection_mm"] > limit,
                    fields["max_deflection_mm"] > limit, BEAM, target + ".exceeds_limit")
    doc["core_calculations"] = dict(
        api=API, mode=client.mode, revision=doc["revision"], engine_sha256=client.engine,
        model_sha256=report["model_sha256"], report_sha256=report["report_sha256"],
        scope="PANEL_SUBMODEL_ONLY", production_release="NONE", results=receipts,
        bindings=[dict(target=t, result=k) for t, k, _ in links])


def summary(doc, full):
    record = doc["core_calculations"]
    if full:
        return record
    return dict(api=record["api"], mode=record["mode"], revision=record["revision"], scope=record["scope"],
                engine_sha256=record["engine_sha256"], calculations=len(record["results"]),
                applications=len(record["bindings"]), comparison="MATCH" if record["mode"] == "compare" else "MODEL_FIELDS")
