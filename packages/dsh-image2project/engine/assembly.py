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
            label = "环缝 %s（整圈对整圈，先四等分打对位点）" % s["ring"]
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
lines.append("# 缝制工序单 — %s" % tpl.get("title", tpl.get("id")))
lines.append("")
lines.append("## 0. 裁片")
lines.append("")
lines.append("| 片 | 数量 | 缝法 |")
lines.append("|---|---|---|")
for p in tpl["pieces"]:
    how = "手缝（翻面后）" if p["id"] in ("EAR", "ARM_CAP", "LEG_PAD") else "机缝"
    lines.append("| %s | %d | %s |" % (p["id"], int(p.get("qty", 1)), how))
lines.append("")
lines.append("**全部裁片必须同向裁剪（顺毛一致）**，否则成品会出现颜色分块。")
lines.append("")
lines.append("## 1. 描线与标记")
lines.append("")
lines.append("- 橙色缝线描到布**反面**；")
lines.append("- 蓝色 **+** 是对位点，布边剪 2–3 mm 小口；")
lines.append("- 黑色箭头是顺毛方向，橙色虚线是拉伸方向。")
lines.append("")
lines.append("## 2. 缝合顺序（由缝线图推导）")
lines.append("")
for i, s in enumerate(steps, 1):
    lines.append("%2d. **%s**  +  **%s**   —  %s" % (
        i, "+".join(s["left"]), "+".join(s["right"]), s["seam"]))
lines.append("")
if tpl.get("rings"):
    lines.append("## 3. 环缝（整圈对整圈）")
    lines.append("")
    for r in tpl["rings"]:
        a = " + ".join("%s.%s x%s" % (x["piece"], x["edge"], x.get("copies", 1)) for x in r["a"])
        b = " + ".join("%s.%s x%s" % (x["piece"], x["edge"], x.get("copies", 1)) for x in r["b"])
        lines.append("- **%s**： A = %s ； B = %s" % (r.get("id", "ring"), a, b))
        if r.get("note"):
            lines.append("    - %s" % r["note"])
    lines.append("")
    lines.append("环缝前先**四等分打对位点**，整圈均分，否则会拧。")
    lines.append("")
lines.append("## 3b. 工艺约束")
lines.append("")
turn = tpl.get("turning_opening")
if turn:
    lines.append("- **返口**：%s 的 %s 边留 %s mm 不缝，翻面从这里出去。" % (
        turn.get("piece"), turn.get("edge"), turn.get("length_mm")))
lines.append("- 上面所有机缝都在**翻面之前**完成；翻面、填棉、封返口在这之后。")
lines.append("- 先少填棉再补，一次塞满会出硬块。")
lines.append("")
if orphans:
    lines.append("## 3c. 没有接上的部件")
    lines.append("")
    for group in orphans:
        lines.append("- **%s** — 缝线图里没有连到主体，必须人工决定怎么装（通常是翻面后手缝）。" % " + ".join(group))
    lines.append("")
lines.append("## 4. 未定义的部分")
lines.append("")
lines.append("- 翻面、填棉、封口不在缝线图里，需人工判断。")
lines.append("- 没有在 3c 里列出的件，都已经连到主体；3c 里列出的，必须人工决定。")
lines.append("- 端盖、垫片这类小件建议最后手缝，机器缝容易歪。")
lines.append("")
lines.append("---")
lines.append("")
lines.append("本单由 engine/assembly.py 从模板的缝线图推导，不是手写清单。")

open(out_path, "w", encoding="utf-8").write("\n".join(lines))
print(json.dumps({"ok": True, "steps": len(steps), "file": os.path.basename(out_path)}, ensure_ascii=False))
