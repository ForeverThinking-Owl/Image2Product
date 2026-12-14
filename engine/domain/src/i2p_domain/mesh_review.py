"""Select occupied STEP intervals and compare successive finite-element studies."""
from math import dist, hypot

from i2p_math.execution import execute_standard
from i2p_math.modal_correlation import ALGORITHM

AXES = "xyz"


def priorities(model, static, dynamic, count, history):
    topology = model["topology"]
    xyz = topology["nodes_mm"]
    axes = model["inputs"]["axes_mm"]
    error = {p["id"]: max(p["relative_volume_error"], p["sampled_disagreement"])
             for p in model["geometry"]["parts"]}
    stress = static["result"]["elements_von_mises_MPa"]
    scale = max(max(stress), 1e-10)
    modes = [] if dynamic is None else dynamic["result"]["modes"]
    hot = set()
    if dynamic and "response" in dynamic:
        response = dynamic["response"]
        for rows, key in ((response["harmonics"], "stress_bound_MPa"), (response["pulse_history"], "von_mises_MPa")):
            if rows:
                hot.add(max(rows, key=lambda r: r[key])["critical"]["element"])
        hot.update(row["critical"]["element"] for row in response["fatigue"].values() if row["critical"])
    cells = [tuple(c) for body in model["inputs"]["bodies"] for c in body["cells"]]
    lookup = {(e["part"], cells[i]): i for i, e in enumerate(topology["elements"])}
    best = {}
    for i, cell in enumerate(topology["elements"]):
        part, nodes, size = cell["part"], cell["nodes"], cell["spacing_mm"]
        for k, name in enumerate(AXES):
            slot = cells[i][k]
            lo, hi = axes[k][slot:slot+2]
            jump = 0.
            for step in (-1, 1):
                neighbor = list(cells[i])
                neighbor[k] += step
                other = lookup.get((part, tuple(neighbor)))
                if other is not None:
                    jump = max(jump, abs(stress[i]-stress[other])/scale)
            stride = 1 << (2-k)
            variation = max((dist(m["relative_xyz"][nodes[j]], m["relative_xyz"][nodes[j+stride]])
                             for j in range(8) if not j & stride for m in modes), default=0.)
            factors = dict(stress=stress[i]/scale, stress_jump=jump, modal_variation=variation,
                           geometry=error[part], aspect_share=size[k]/max(size), response_peak=int(i in hot))
            score = (0.15+factors["stress"]+2*jump+variation+error[part]+factors["response_peak"])
            score *= (0.5+factors["aspect_share"])*size[k]/(axes[k][-1]-axes[k][0])
            # Integral generated planes must survive a host JSON round trip for G22 replay.
            mid = (lo+hi)/2
            row = dict(axis=name, plane_mm=int(mid) if mid.is_integer() else mid, interval_mm=[lo, hi], part_id=part, element=i,
                       center_mm=[a+b/2 for a, b in zip(xyz[nodes[0]], size)], score=score, factors=factors)
            key = (name, slot)
            if key not in best or score > best[key]["score"]:
                best[key] = row
    # Give neglected directions priority. Every plane spans the entire conforming grid.
    ranked = sorted(best.values(), key=lambda r: (history.count(r["axis"]), -r["score"], r["axis"], r["plane_mm"]))
    chosen = {}
    for row in ranked:
        name = row["axis"]
        if name in chosen or len(model["grid"]["planes_mm"][name]) >= 64:
            continue
        k = AXES.index(name)
        lo, hi = row["interval_mm"]
        if len(axes[k]) >= 129 or hi-lo < 2.00001e-4:
            continue
        affected = (el for i, el in enumerate(topology["elements"]) if axes[k][cells[i][k]] == lo)
        if any(max(el["spacing_mm"]) > 25*(hi-lo)/2 for el in affected):
            continue
        chosen[name] = row
        if len(chosen) == count:
            break
    return list(chosen.values())


def shapes(dynamic):
    return dict(nodes_mm=dynamic["nodes_mm"], owners=dynamic["owners"],
                modes=[{k: mode[k] for k in ("mode", "frequency_Hz", "relative_xyz")}
                       for mode in dynamic["result"]["modes"]])


def indicators(model, static, dynamic):
    result = static["result"]
    values = {}
    for pid, row in result["parts"].items():
        for metric in ("max_von_mises_MPa", "max_displacement_mm", "max_abs_strain"):
            values[pid+":"+metric] = row[metric]
    for part in model["geometry"]["parts"]:
        values[part["id"]+":volume_mm3"] = part["mesh_volume_mm3"]
    for key, area in model["topology"]["face_areas_mm2"].items():
        values[key+":area_mm2"] = area
    for key, face in model["topology"]["interfaces"].items():
        values[key+":area_mm2"] = face["area_mm2"]
    for key, row in result["interfaces"].items():
        values[key+":utilization"] = max(p["utilization"] for p in row["points"])
    if dynamic:
        values["mass_kg"] = dynamic["result"]["total_mass_kg"]
        values["first_Hz"] = dynamic["result"]["modes"][0]["frequency_Hz"]
        response = dynamic.get("response")
        if response:
            values["max_displacement_mm"] = response["max_displacement_mm"]
            values["max_acceleration_m_s2"] = response["max_acceleration_m_s2"]
            for pid, row in response["fatigue"].items():
                if row["known_damage"] is not None:
                    values[pid+":known_damage"] = row["known_damage"]
    return values


def change(a, b):
    return abs(a-b)/max(abs(b), 1e-10)


def compare(old, new, criteria, sensitivity=False):
    before, after = old["summary"]["metrics"], new["summary"]["metrics"]
    changes = {k: change(before[k], v) for k, v in after.items() if k in before}
    reasons = set()
    if before.keys() != after.keys():
        reasons.add("METRIC_COVERAGE")
    left, right = old["static"]["result"]["interfaces"], new["static"]["result"]["interfaces"]
    for key in left.keys() & right.keys():
        a, b = left[key], right[key]
        changes[key+":resultant_N"] = dist(a["force_on_first_N"], b["force_on_first_N"])/max(
            hypot(*b["force_on_first_N"]), 1e-8)
        if {p["state"] for p in a["points"]} != {p["state"] for p in b["points"]}:
            reasons.add("CONTACT_STATE_CHANGE")
    match = None
    if old["dynamic"]:
        a, b = old["dynamic"], new["dynamic"]
        match = execute_standard(ALGORITHM, dict(previous=shapes(a), current=shapes(b)))["result"]
        if not match["complete_coverage"] or match["min_similarity"] < criteria["min_similarity"]:
            reasons.add("MODE_CORRESPONDENCE")
        for pair in match["matches"]:
            changes["mode_%d:frequency_Hz" % pair["previous"]] = pair["relative_frequency_change"]
        if "response" in a:
            for name, metrics in (("harmonics", ("peak_amplitude_mm", "displacement_bound_mm", "stress_bound_MPa",
                                                "acceleration_m_s2", "bond_utilization_bound")),
                                  ("pulse_history", ("displacement_mm", "acceleration_m_s2", "von_mises_MPa",
                                                     "bond_utilization"))):
                rows, next_rows = a["response"][name], b["response"][name]
                if len(rows) != len(next_rows):
                    reasons.add("SAMPLE_COVERAGE")
                if rows and next_rows:
                    for metric in metrics:
                        delta = max(abs(x[metric]-y[metric]) for x, y in zip(rows, next_rows))
                        changes[name+":"+metric] = delta/max(1e-10, max(y[metric] for y in next_rows))
    excess = sorted(k for k, v in changes.items() if v > criteria["max_change"])
    if excess:
        reasons.add("INPUT_SENSITIVITY" if sensitivity else "MESH_SENSITIVITY")
    return dict(stable=not reasons, reasons=sorted(reasons), fractional_changes=changes,
                exceeded=excess, mode_matching=match)
