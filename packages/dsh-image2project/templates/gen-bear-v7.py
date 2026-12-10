import json, os, copy
tpl = json.load(open(os.path.join(r"D:\BaiduSyncdisk\WorkSpace\My-Rooftop-Garden\experiments\pattern-lab", "teddy-bear-v6.json"), encoding="utf-8"))
P = {p["id"]: p for p in tpl["pieces"]}

def clone(src, newid, seams, qty=1):
    p = copy.deepcopy(P[src])
    p["id"] = newid; p["qty"] = qty; p["seams"] = seams
    p["same_geometry_as"] = src
    return p

pieces = [P["GORE"], P["EAR"]]

for side in ("A", "B"):
    body = copy.deepcopy(P["BODY"])
    body["id"] = "BODY_%s" % side
    body["qty"] = 1
    # each seam is declared once: the limb side owns the limb seam, the panel
    # owns only the strip seam. Declaring both ways derives the same seam twice.
    body["seams"] = [{"edge": "outer_%s" % side.lower(), "pair": "GUSSET_%s.long" % side}]
    body["subassembly"] = "body"
    body["same_geometry_as"] = "BODY_A" if side == "B" else None
    pieces.append(body)

    g = copy.deepcopy(P["GUSSET_%s" % side])
    g["seams"] = [{"edge": "end_join", "pair": "GUSSET_B.end_join"}] if side == "A" else []
    g["subassembly"] = "body"
    pieces.append(g)

    pieces.append(clone("LEG", "LEG_%s" % side, [
        {"edge": "seam_low", "pair": "LEG_%s.seam_high" % side},
        {"edge": "big_rim", "pair": "LEG_PAD_%s.rim" % side},
        {"edge": "small_rim", "pair": "BODY_%s.leg_hole" % side}], 1))
    pieces[-1]["subassembly"] = "leg_%s" % side
    pieces.append(clone("LEG_PAD", "LEG_PAD_%s" % side, [], 1))
    pieces[-1]["subassembly"] = "leg_%s" % side

    pieces.append(clone("ARM", "ARM_%s" % side, [
        {"edge": "seam_low", "pair": "ARM_%s.seam_high" % side},
        {"edge": "small_rim", "pair": "ARM_CAP_%s.rim" % side},
        {"edge": "big_rim", "pair": "BODY_%s.arm_hole" % side}], 1))
    pieces[-1]["subassembly"] = "arm_%s" % side
    pieces.append(clone("ARM_CAP", "ARM_CAP_%s" % side, [], 1))
    pieces[-1]["subassembly"] = "arm_%s" % side

tpl["pieces"] = pieces
tpl["id"] = "teddy-bear-v7"
tpl["title"] = "Teddy bear v7 - every piece named, no shared pairings"
tpl["derivation"]["naming"] = {
    "why": "a piece with quantity above one cannot have a different partner per copy",
    "rule": "qty only for self-paired rings (GORE, EAR); everything else is named",
    "same_geometry_as": "sheets may print one copy and note the twin",
}
# the neck is a ring of named panels now, not of a piece called BODY
for ring in tpl.get("rings", []):
    ring["a"] = [{"piece": "BODY_A", "edge": "top", "copies": 1},
                 {"piece": "BODY_B", "edge": "top", "copies": 1},
                 {"piece": "GUSSET_A", "edge": "end_neck", "copies": 1},
                 {"piece": "GUSSET_B", "edge": "end_neck", "copies": 1}]
json.dump(tpl, open(os.path.join(r"D:\BaiduSyncdisk\WorkSpace\My-Rooftop-Garden\experiments\pattern-lab", "teddy-bear-v7.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("pieces:", len(pieces))
