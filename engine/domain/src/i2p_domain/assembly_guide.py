"""Staged envelope certificates and illustrated, non-executable placement guidance."""
from html import escape
from itertools import product

from i2p_math.execution import execute_standard
from i2p_math.geometry.assembly_sequence import COMPONENTS
from .design import fingerprint
from .discovery import _fields
from .material_plan import known_text
from .process_plan import finding, verdict
from .structure_verify import ZERO, boxes, joint_inputs

SCENARIO = ("initial_translations_mm", "workspace_mm", "fixtures", "tool_access",
            "precedence", "route_policy", "max_search_checks", "source")
PERMANENT = {"WELD", "BOND", "SEW", "DOWEL", "TENON"}


def projection(parts, translations, numbers):
    """Project the actual staged boxes. Draw part IDs only from validated identifiers."""
    shapes = []
    for part in parts:
        pid = part["id"]
        size = list(map(float, part["size_mm"]))
        origin = [float(a)+float(b) for a, b in zip(part["origin_mm"], translations[pid])]
        points = {}
        for key in product((0, 1), repeat=3):
            x, y, z = [a+b*c for a, b, c in zip(origin, size, key)]
            points[key] = ((x-y)*0.8660254, (x+y)/2-z)
        depth = sum(sign*(x+s/2) for x, s, sign in zip(origin, size, (-1, -1, 1)))
        shapes.append((depth, pid, points))
    xs, ys = zip(*(xy for _, _, points in shapes for xy in points.values()))
    scale = min(600/(max(xs)-min(xs)), 500/(max(ys)-min(ys)))

    def view(x, y):
        return (340+(x-(min(xs)+max(xs))/2)*scale, 300+(y-(min(ys)+max(ys))/2)*scale)

    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" role="img">',
           '<title>Staged assembly envelopes</title><rect width="960" height="600" fill="#f6f8fc"/>',
           '<g font-family="sans-serif" font-size="15" fill="#153153">',
           '<text x="24" y="30">STAGED PARTS / NOMINAL ENVELOPES</text>']
    labels = []
    for _, pid, points in sorted(shapes):
        for axis, color in enumerate(("#80aaa8", "#b6d7d4", "#ddf2eb")):
            corners = []
            for a, b in ((0, 0), (1, 0), (1, 1), (0, 1)):
                key = [a, b]
                key.insert(axis, int(axis == 2))
                corners.append("%.3f,%.3f" % view(*points[tuple(key)]))
            svg.append('<polygon fill="%s" stroke="#246966" points="%s"><title>%s</title></polygon>'
                       % (color, " ".join(corners), escape(pid)))
        cx, cy = view(*(sum(v)/8 for v in zip(*points.values())))
        labels.append('<g transform="translate(%.2f %.2f)"><circle r="13" fill="#163757"/>'
                      '<text text-anchor="middle" y="5" fill="white">%s</text></g>' % (cx, cy, numbers[pid]))
    svg.extend(labels)
    svg.append('<rect x="680" y="40" width="260" height="520" rx="8" fill="#fff"/>')
    for pid, n in numbers.items():
        y = 42+30*n
        label = escape(pid)
        fit = ' textLength="184" lengthAdjust="spacingAndGlyphs"' if len(pid)>20 else ''
        svg.append('<text x="700" y="%d" fill="#246966">%02d</text>' % (y, n))
        svg.append('<text x="737" y="%d"%s>%s</text>' % (y, fit, label))
    return "".join(svg+['<text x="24" y="580">CONCEPT ONLY / NOT TO SCALE</text></g></svg>'])


def instructions(result, witness, numbers):
    placed = {result["anchor_part_id"]}
    steps = []
    for index, group in enumerate(witness["placements"], 1):
        pid = group["part_id"]
        links = [row for row in result["connections"] if row["method"] != "FREE" and pid in row["part_ids"]
                 and placed.intersection(row["part_ids"])]
        steps.append(dict(step=index, part_id=pid, number=numbers[pid],
                          instruction="Place part %d (%s) along the checked translations. Review %s." %
                          (numbers[pid], pid, ", ".join(r["id"]+" "+r["method"] for r in links)),
                          relationships=[r["id"] for r in links],
                          translations_mm=[group["steps"][0]["start_translation_mm"]] +
                                          [r["end_translation_mm"] for r in group["steps"]],
                          tool_checks=[t["id"] for t in group["tool_checks"]]))
        placed.add(pid)
    return steps


def evaluate(result, scenario):
    _fields(scenario, SCENARIO, (), "assembly scenario")
    known_text(scenario["source"])
    issues = list(result["issues"])
    output = dict(result, issues=issues, algorithm=COMPONENTS, scenario_source=scenario["source"],
                  search=None, guide=None, check_sha256=None)
    blockers = [i for i in issues if i["code"] not in ("PROFILE_ENVELOPE", "DEVELOPMENT_REQUIRED")]
    if blockers:
        output["search_status"] = "RESOLVE_DESIGN"
    else:
        parts = boxes(result["parts"].values())
        initial = scenario["initial_translations_mm"]
        anchor = result["anchor_part_id"]
        joints = list(joint_inputs({"joinery": result["dowel_study"]})) if result["dowel_study"] else []
        args = {k: v for k, v in scenario.items() if k != "source"}
        args.update(parts=parts, anchor_part_id=anchor, joints=joints, attachment_pairs=result["attachment_pairs"],
                    final_translations_mm={p["id"]: ZERO for p in parts})
        search = execute_standard(COMPONENTS, args)["result"]
        output.update(search=search, search_status=search["search_status"])
        numbers = {p: n for n, p in enumerate([anchor]+sorted(set(result["parts"])-{anchor}), 1)}
        output.update(part_index=numbers, exploded_svg=projection(parts, initial, numbers))
        if search["witness"] is None:
            issues.append(finding("INCOMPLETE", search["search_status"], "sequence",
                                  "Review staging, approach, precedence, workspace, fixtures and search budget."))
        else:
            steps = instructions(result, search["witness"], numbers)
            permanent = [r["id"] for r in result["connections"] if r["method"] in PERMANENT]
            reverse = None if permanent else [
                dict(part_id=s["part_id"], translations_mm=s["translations_mm"][::-1]) for s in steps[::-1]]
            output["guide"] = dict(anchor_part_id=anchor, steps=steps, reverse_envelope_path=reverse,
                                   release_review=permanent,
                                   scope="Placement paths only. Check joint release, support and tool access separately.")
            if not scenario["tool_access"]:
                issues.append(finding("INCOMPLETE", "TOOL_ACCESS_NOT_RUN", "tools",
                                      "Supply actual tool envelopes and access checkpoints for review."))
    output["status"] = verdict(issues)
    output["check_sha256"] = fingerprint(dict(scenario=scenario, output=output))
    return output
