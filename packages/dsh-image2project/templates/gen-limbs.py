import json, math, os
from PIL import Image

path = os.path.join(r"D:\BaiduSyncdisk\WorkSpace\My-Rooftop-Garden\experiments\pattern-lab", "teddy-bear-v3.json")
tpl = json.load(open(path, encoding="utf-8"))

def cone(r_small, r_big, length, n=72):
    slant = math.hypot(length, r_big - r_small)
    Rout = slant * r_big / (r_big - r_small)
    Rin = Rout - slant
    theta = 2 * math.pi * r_big / Rout
    big, small = [], []
    for i in range(n + 1):
        a = -theta / 2 + theta * i / n
        big.append([round(Rout * math.sin(a), 3), round(-Rout * math.cos(a), 3)])
        small.append([round(Rin * math.sin(a), 3), round(-Rin * math.cos(a), 3)])
    outline = big + list(reversed(small))
    return {"outline": outline, "big": big, "small": small,
            "seam_low": [big[0], small[0]], "seam_high": [big[-1], small[-1]], "slant": slant}

def circle(r, n=64):
    return [[round(r * math.cos(2 * math.pi * i / n), 3), round(r * math.sin(2 * math.pi * i / n), 3)] for i in range(n)]

leg = cone(22.0, 26.0, 55.0)      # hip 22, ankle 26
arm = cone(15.0, 18.0, 48.0)      # wrist 15, shoulder 18
leg_pad, arm_cap = circle(26.0), circle(15.0)

def limb_pieces(name, geo, cap, cap_name, small_edge, big_edge):
    return [
        {"id": name, "qty": 2, "outline": geo["outline"], "fold_edge_segments": [],
         "seam_edges": {"seam_low": geo["seam_low"], "seam_high": geo["seam_high"],
                        "small_rim": geo["small"], "big_rim": geo["big"]},
         "seams": [{"edge": "seam_low", "pair": name + ".seam_high"},
                   {"edge": "small_rim", "pair": cap_name + ".rim"}]},
        {"id": cap_name, "qty": 2, "outline": cap, "fold_edge_segments": [],
         "seam_edges": {"rim": cap + [cap[0]]}, "seams": []},
    ]

kept = [p for p in tpl["pieces"] if p["id"] not in ("ARM", "ARM_CAP", "LEG", "LEG_PAD")]
tpl["pieces"] = kept + limb_pieces("LEG", leg, leg_pad, "LEG_PAD", "small_rim", "big_rim") \
                     + limb_pieces("ARM", arm, arm_cap, "ARM_CAP", "small_rim", "big_rim")
tpl["derivation"]["limbs"] = {
    "method": "cone frustum development: developable, no approximation",
    "leg": {"hip_r": 22.0, "ankle_r": 26.0, "length": 55.0, "seam_mm": round(leg["slant"], 2)},
    "arm": {"wrist_r": 15.0, "shoulder_r": 18.0, "length": 48.0, "seam_mm": round(arm["slant"], 2)},
    "note": "the small rim is closed by a pad; the big rim is where the limb leaves the body",
}
json.dump(tpl, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("leg seam %.2f, small rim %.2f, big rim %.2f | arm seam %.2f, small %.2f, big %.2f"
      % (leg["slant"], sum(math.hypot(leg["small"][i+1][0]-leg["small"][i][0], leg["small"][i+1][1]-leg["small"][i][1]) for i in range(72)),
         sum(math.hypot(leg["big"][i+1][0]-leg["big"][i][0], leg["big"][i+1][1]-leg["big"][i][1]) for i in range(72)),
         arm["slant"], 0, 0))
