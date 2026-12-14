"""Apply explicit connection decisions to regenerated nominal interfaces."""
from collections import Counter, defaultdict
from decimal import Decimal

from i2p_math.contracts import finite, integer, require
from i2p_math.execution import execute_standard
from .assembly_model import FAMILIES, METHODS
from .discovery import _fields
from .joinery import AXES, ROW_MM, SPEC_MM, positive_mm, solve_joint_rows
from .material_plan import known_text, canonical_decimal
from .process_plan import finding, subset, verdict

MINIMA = SPEC_MM[2:]
FIELDS = {
    "DOWEL": ("count", "row_axis", *MINIMA, *ROW_MM),
    "SCREW": ("count", "entry_part_id", "row_axis", "pitch_mm", "min_edge_web_mm",
              "min_bottom_web_mm", "min_embed_mm"),
    "TENON": ("entry_part_id", "width_mm", "height_mm", "depth_mm", "min_edge_web_mm", "min_bottom_web_mm"),
    "HINGE": ("count", "axis", "travel"),
    "SLIDE": ("count", "axis", "travel", "travel_limit_mm"),
}


def candidate_hardware(graph, contact, decision, issues):
    method, key = decision["method"], contact["id"]
    options = contact["hardware_options"].get(method, [])
    selected = decision.get("item_id")
    count = integer(decision["count"], "connector count", 1, 16)
    require(type(decision["count"]) is int, "Expected a whole connector count")
    if "item_id" in decision:
        require(isinstance(selected, str) and selected in options, "Incompatible hardware family or association")
    else:
        matches = [k for k in options if int(graph["hardware"][k]["count"]) >= count
                   and set(graph["hardware"][k]["compatibility"].values()) == {"LISTED"}]
        selected = matches[0] if len(matches) == 1 else None
    if not selected:
        issues.append(finding("INCOMPLETE", "CHOOSE_HARDWARE", key,
                              "Review the G17 item, eligible materials, quantity and associations.", options=options))
        return None
    return selected


def mechanism(contact, row, record, issues):
    require(row["axis"] in AXES, "Unknown mechanism axis")
    travel = finite(row["travel"], "travel", 1e-8, 100000)
    kind = row["method"]
    field = "opening_deg" if kind == "HINGE" else "travel_limit_mm"
    if kind == "HINGE":
        require(travel <= 360, "Invalid hinge opening")
    limit = (record["properties"].get(field) if kind == "HINGE"
             else finite(row[field], "declared slide travel", 1e-8, 100000))
    if limit is None or travel > limit:
        issues.append(finding("INCOMPLETE" if limit is None else "FAIL", "MECHANISM_RANGE", contact["id"],
                              "Check the exact model and declared travel.", requested=travel, limit=limit, field=field))
    return dict(axis=row["axis"], travel=travel, limit=limit, unit="deg" if kind == "HINGE" else "mm",
                swept_motion="NOT_RUN", mounting=record["interface"])


def layout(parts, face, row, record):
    """A centered footprint or a screw row. No pilot, countersink or cutter prescription."""
    owner = row["entry_part_id"]
    ids = (face["from"], face["to"])
    require(owner in ids, "Entry part is outside the pair")
    receiver = ids[1] if owner == ids[0] else ids[0]
    axis, plane = face["normal_axis"], face["coordinate_mm"]
    spans = {b["axis"]: b["max_mm"]-b["min_mm"] for b in face["face_bounds"]}
    center = {b["axis"]: (b["min_mm"]+b["max_mm"])/2 for b in face["face_bounds"]}
    center[axis] = plane
    thickness = parts[receiver]["size_mm"][axis]
    web = float(positive_mm(row["min_bottom_web_mm"]))
    edge = float(positive_mm(row["min_edge_web_mm"]))
    if row["method"] == "TENON":
        widths = [float(positive_mm(row[k])) for k in ("width_mm", "height_mm")]
        depth = float(positive_mm(row["depth_mm"]))
        require(all(w+2*edge <= s for w, s in zip(widths, spans.values())) and depth+web <= thickness,
                "Centered tenon exceeds the contact footprint or receiving web")
        return dict(center_mm=center, in_plane_axes=list(spans), size_mm=widths, depth_mm=depth, receiver=receiver)
    along = row["row_axis"]
    require(isinstance(along, str) and along in spans, "Screw row axis must lie in the contact plane")
    across = next(k for k in spans if k != along)
    diameter, length = (record["properties"][k] for k in ("diameter_mm", "length_mm"))
    embed = length - parts[owner]["size_mm"][axis]
    require(float(positive_mm(row["min_embed_mm"])) <= embed <= thickness-web,
            "Through length violates embedment or remaining web")
    pitch = float(positive_mm(row["pitch_mm"]))
    require(row["count"] == 1 or pitch > diameter, "Overlapping screw envelopes")
    values = execute_standard("geometry.centered_row", dict(span_mm=spans[along], pitch_mm=pitch, count=row["count"]))
    offsets = values["result"]["positions_mm"]
    require(min(offsets[0], spans[across]/2) >= diameter/2+edge, "Screw row exceeds edge margin")
    sign = 1 if parts[owner]["origin_mm"][axis] < plane else -1
    centers = [{**center, along: center[along]-spans[along]/2+v} for v in offsets]
    return dict(receiver=receiver, axis=axis, sign=sign, interface_centers_mm=centers,
                embed_mm=embed, diameter_mm=diameter, length_mm=length)


def dowels(graph, rows):
    specs, items, plans = {}, {}, []
    parts = graph["parts"]
    for face, row, item in rows:
        record = graph["hardware"][item]
        props = record["record"]["properties"]
        declared = set(record["record"].get("compatible_material_ids", []))
        compatible = sorted({parts[k]["material_id"] for k in record["attached_to"]} & declared)
        spec = dict(kind="CYLINDRICAL_DOWEL", source_locator=record["record"]["source"]["locator"],
                    applicability=record["record"]["source"]["applicability"], compatible_material_codes=compatible,
                    **{k: canonical_decimal(Decimal(str(props[k]))) for k in SPEC_MM[:2]},
                    **{k: row[k] for k in MINIMA})
        require(specs.setdefault(item, spec) == spec, "Conflicting dowel limits for one item")
        items[item] = dict(id=item, code=record["record_id"], category="hardware",
                           quantity=record["count"], part_ids=record["attached_to"])
        plans.append(dict({k: face[k] for k in ("from", "to")}, state="DOWEL_ROW", note=row["source"],
                          hardware_item_id=item, **{k: row[k] for k in ("count", "row_axis", *ROW_MM)}))
    material = dict(panels={k: dict(code=p["material_id"]) for k, p in parts.items()},
                    items=list(items.values()), categories={"hardware": {"state": "DECLARED"}})
    return solve_joint_rows(list(parts.values()), [r[0] for r in rows], material,
                            dict(connector_specs=specs, contacts=plans), "World XYZ in mm")


def resolve(graph, decisions):
    subset(decisions, graph["decision_template"], "contact")
    issues = list(graph["issues"])
    connections, rows = [], []
    used, owners = Counter(), defaultdict(set)
    for face in graph["contacts"]:
        key = face["id"]
        row = decisions.get(key)
        if row is None:
            issues.append(finding("INCOMPLETE", "UNDECIDED_CONTACT", key, "Declare the physical relationship."))
            continue
        method = row.get("method") if isinstance(row, dict) else None
        require(isinstance(method, str) and method in METHODS, "Unknown connection method")
        fields = FIELDS.get(method, ())
        _fields(row, ("method", "source", *fields), ("item_id",) if method in FAMILIES else (), "connection")
        known_text(row["source"])
        pair = [face["from"], face["to"]]
        link = dict(id=key, part_ids=pair, method=method, relation=METHODS[method], source=row["source"])
        connections.append(link)
        if face["basis"] == "SEPARATED" and method not in ("HINGE", "SLIDE", "FREE"):
            issues.append(finding("FAIL", "REQUIRES_CONTACT", key, "Review the declared gap and joining method."))
            continue
        if method in ("WELD", "SEW"):
            matched = [o["id"] for o in face["joining_operations"] if o["kind"] == method]
            if not matched:
                issues.append(finding("INCOMPLETE", "MISSING_PROCESS", key, "Declare a matching G18 join."))
            link["operations"] = matched
        if any(o["kind"] != method for o in face["joining_operations"]):
            issues.append(finding("FAIL", "CONFLICTING_PROCESS", key, "Reconcile the G18 joining operation."))
        record = None
        if method in FAMILIES:
            item = candidate_hardware(graph, face, row, issues)
            if not item:
                continue
            stock = graph["hardware"][item]
            record = stock["record"]
            link.update(item_id=item, record_id=record["id"], count=row["count"])
            used[item] += row["count"]
            owners[item].update(pair)
            if method in ("HINGE", "SLIDE"):
                link["mechanism"] = mechanism(face, row, record, issues)
                continue
            if any(stock["compatibility"][pid] != "LISTED" for pid in pair):
                issues.append(finding("INCOMPLETE", "UNVERIFIED_HARDWARE", key,
                                      "Confirm both materials against the hardware record."))
                continue
            if not set(SPEC_MM[:2]) <= record["properties"].keys():
                issues.append(finding("INCOMPLETE", "MISSING_DIMENSIONS", key, "Supply nominal length and diameter."))
                continue
        if method in ("DOWEL", "SCREW", "TENON"):
            if any(any(graph["bands"].get(pid, {}).values()) for pid in pair):
                issues.append(finding("INCOMPLETE", "SUBSTRATE_REQUIRED", key,
                                      "Review the trimmed cores and actual band locations separately."))
                continue
            for field in fields:
                if field.endswith("_mm"):
                    positive_mm(row[field])
            if method == "DOWEL":
                rows.append((face, row, item))
            else:
                try:
                    link["layout"] = layout(graph["parts"], face, row, record)
                except ValueError as error:
                    issues.append(finding("FAIL", "JOINT_GEOMETRY", key, str(error)))
    reconciliation = []
    for item, stock in graph["hardware"].items():
        count = int(stock["count"])
        if any(stock["record"]["family"] in families for families in FAMILIES.values()):
            complete = count == used[item] and owners[item] == set(stock["attached_to"])
            if not complete:
                issues.append(finding("FAIL" if used[item] > count else "INCOMPLETE", "HARDWARE_BALANCE", item,
                                      "Reconcile quantities and associated parts against G17."))
            reconciliation.append(dict(item_id=item, available=count, assigned=used[item], complete=complete))
    joinery = None
    if rows:
        try:
            joinery = dowels(graph, rows)
            require(joinery["connector_count"] <= 64, "At most 64 dowels per motion study")
        except ValueError as error:
            issues.append(finding("FAIL", "DOWEL_GEOMETRY", "dowels", str(error)))
            joinery = None
    pairs = [link["part_ids"] for link in connections if link["method"] != "FREE"]
    seen = {graph["anchor_part_id"]}
    while True:
        reach = seen.union(*(pair for pair in pairs if seen.intersection(pair)))
        if reach == seen:
            break
        seen = reach
    disconnected = sorted(set(graph["parts"])-seen)
    if disconnected:
        issues.append(finding("INCOMPLETE", "DISCONNECTED", "graph", "Review disconnected components.",
                              parts=disconnected))
    return dict(graph, status=verdict(issues), issues=issues, connections=connections,
                attachment_pairs=pairs, dowel_study=joinery, allocation=reconciliation)
