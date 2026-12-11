"""Derive the sewing order from the seam graph, not from memory.

Two pieces joined by a seam are one unit afterwards. A sewer does not sew eight
gores in a spiral; they sew pairs, then pairs of pairs. Merging the smallest
adjacent units reproduces exactly that.
"""
from __future__ import annotations
import json, os, sys

argv = sys.argv[1:]
tpl = json.load(open(argv[argv.index("--template") + 1], encoding="utf-8"))
out_path = argv[argv.index("--out") + 1]

pieces = {p["id"]: p for p in tpl["pieces"]}
instances = []
for p in tpl["pieces"]:
    for i in range(int(p.get("qty", 1))):
        instances.append("%s#%d" % (p["id"], i + 1))

seams = []
for p in tpl["pieces"]:
    n = int(p.get("qty", 1))
    for s in p.get("seams", []):
        target, edge = s["pair"].split(".")
        if "*" in edge:
            edge, _ = edge.split("*")
        m = int(pieces[target].get("qty", 1)) if target in pieces else n
        # how instances pair is part of the design, not a detail:
        #   self-pair  -> the rim of piece i meets piece i+1  (a cycle)
        #   cross-piece -> piece i meets counterpart i        (index matched)
        for i in range(n):
            if target == p["id"]:
                j = (i + 1) % m if m > 1 else 0
            else:
                j = min(i, m - 1)
            seams.append({"a": "%s#%d" % (p["id"], i + 1),
                          "b": "%s#%d" % (target, j + 1),
                          "edge_a": s["edge"], "edge_b": edge})

for ring in tpl.get("rings", []):
    a_ref = ring["a"][0]
    b_ref = ring["b"][0]
    seams.append({"a": "%s#1" % a_ref["piece"], "b": "%s#1" % b_ref["piece"],
                  "edge_a": a_ref["edge"], "edge_b": b_ref["edge"],
                  "ring": ring.get("id", "ring"),
                  "ring_note": ring.get("note")})

parent = {u: u for u in instances}
units = {u: {u} for u in instances}
def find(x):
    while parent[x] != x:
        x = parent[x]
    return x

family = {}
for p in tpl["pieces"]:
    # a piece that sews to itself is part of one ring of pieces (gores, ear halves),
    # so all its copies share a family. A piece that sews to a different piece is
    # paired by number, so copy 1 belongs with copy 1 and nobody else.
    self_paired = any(s["pair"].split(".")[0] == p["id"] for s in p.get("seams", []))
    for i in range(int(p.get("qty", 1))):
        key = p.get("subassembly", p["id"])
        family["%s#%d" % (p["id"], i + 1)] = key if self_paired else "%s#%d" % (key, i + 1)

def merge_pass(remaining, same_family_only):
    """A subassembly is finished before it is joined to anything else.

    Merging purely by size interleaves two legs with one pad, which is not how
    anyone works. Phase one only merges inside a subassembly; phase two does the
    final joins.
    """
    done = []
    while len({find(u) for u in instances}) > 1 and remaining:
        best = None
        for s in remaining:
            ra, rb = find(s["a"]), find(s["b"])
            if ra == rb:
                continue
            fams = {family[u] for u in units[ra]} | {family[u] for u in units[rb]}
            if same_family_only and len(fams) > 1:
                continue
            size = len(units[ra]) + len(units[rb])
            if best is None or size < best[0]:
                best = (size, s, ra, rb)
        if best is None:
            break
        _, s, ra, rb = best
        if s.get("ring"):
            label = "Ring seam %s (match full rings at quarter marks)" % s["ring"]
        else:
            label = "%s.%s  <->  %s.%s" % (s["a"].split("#")[0], s["edge_a"],
                                           s["b"].split("#")[0], s["edge_b"])
        done.append({"left": sorted(units[ra]), "right": sorted(units[rb]),
                     "phase": 1 if same_family_only else 2, "seam": label})
        parent[rb] = ra
        units[ra] = units[ra] | units[rb]
        del units[rb]
        remaining.remove(s)
    return done

seen, dupes = set(), []
for s in seams:
    key = tuple(sorted([s["a"], s["b"], s["edge_a"], s["edge_b"]]))
    if key in seen:
        dupes.append(key)
    seen.add(key)
if dupes:
    print("REFUSING: a seam was derived twice: %s" % (dupes,))
    raise SystemExit(1)

steps = []
steps += merge_pass(list(seams), True)     # inside each subassembly
steps += merge_pass(list(seams), False)    # then join them into the bear

roots = {}
for u in instances:
    roots.setdefault(find(u), set()).add(u)
groups = sorted(roots.values(), key=len, reverse=True)
orphans = [sorted(g) for g in groups[1:]] if len(groups) > 1 else []

lines = []
lines.append("# Sewing sequence — %s" % tpl.get("title", tpl.get("id")))
lines.append("")
lines.append("## 0. Pattern pieces")
lines.append("")
lines.append("| Piece | Quantity | Method |")
lines.append("|---|---|---|")
for p in tpl["pieces"]:
    how = "Hand stitch (after turning)" if p["id"] in ("EAR", "ARM_CAP", "LEG_PAD") else "Machine stitch"
    lines.append("| %s | %d | %s |" % (p["id"], int(p.get("qty", 1)), how))
lines.append("")
lines.append("**Cut all pieces with consistent nap direction** to avoid uneven appearance.")
lines.append("")
lines.append("## 1. Trace and mark")
lines.append("")
lines.append("- Trace orange seams on the **wrong side** of the fabric.")
lines.append("- Blue **+** marks alignment points; use appropriate small edge notches.")
lines.append("- Black arrows indicate nap; orange dashed lines indicate stretch.")
lines.append("")
lines.append("## 2. Sewing order (derived from seam graph)")
lines.append("")
for i, s in enumerate(steps, 1):
    lines.append("%2d. **%s**  +  **%s**   —  %s" % (
        i, "+".join(s["left"]), "+".join(s["right"]), s["seam"]))
lines.append("")
if tpl.get("rings"):
    lines.append("## 3. Ring seams (full-ring matching)")
    lines.append("")
    for r in tpl["rings"]:
        a = " + ".join("%s.%s x%s" % (x["piece"], x["edge"], x.get("copies", 1)) for x in r["a"])
        b = " + ".join("%s.%s x%s" % (x["piece"], x["edge"], x.get("copies", 1)) for x in r["b"])
        lines.append("- **%s**： A = %s ； B = %s" % (r.get("id", "ring"), a, b))
        if r.get("note"):
            lines.append("    - %s" % r["note"])
    lines.append("")
    lines.append("Mark quarters before joining rings; match evenly to avoid twisting.")
    lines.append("")
lines.append("## 3b. Process constraints")
lines.append("")
turn = tpl.get("turning_opening")
if turn:
    lines.append("- **Turning opening**: leave %s / %s edge open for %s mm." % (
        turn.get("piece"), turn.get("edge"), turn.get("length_mm")))
lines.append("- Complete machine seams **before turning**; turn, stuff and close afterward.")
lines.append("- Stuff gradually and adjust to avoid lumps.")
lines.append("")
if orphans:
    lines.append("## 3c. Unconnected components")
    lines.append("")
    for group in orphans:
        lines.append("- **%s** — Not connected to the main body in the seam graph; choose an appropriate manual attachment method." % " + ".join(group))
    lines.append("")
lines.append("## 4. Undefined operations")
lines.append("")
lines.append("- Turning, stuffing and closing are outside the seam graph and need review.")
lines.append("- Parts not in 3c are connected to the body; those listed require manual decisions.")
lines.append("- Consider hand stitching small caps and pads last.")
lines.append("")
lines.append("---")
lines.append("")
lines.append("Generated by engine/assembly.py from the template seam graph, not a manually written sequence.")

open(out_path, "w", encoding="utf-8").write("\n".join(lines))
print(json.dumps({"ok": True, "steps": len(steps), "file": os.path.basename(out_path)}, ensure_ascii=False))
