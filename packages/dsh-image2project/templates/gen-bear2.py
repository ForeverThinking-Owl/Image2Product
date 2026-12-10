import json, math, os

# ---------- head: 8 gores, seam length solved on the cut polygon ----------
R, N, NECK_RATIO, TIP_R, SIDE = 52.0, 8, 0.54, 1.6, 160
NECK_R = R * NECK_RATIO
phi_n = math.pi - math.asin(NECK_R / R)
wmax = math.pi * R / N
phi0 = math.asin(TIP_R / wmax)
meridian = R * phi_n

def gore_left(s):
    return [(-wmax*math.sin(phi0+(phi_n-phi0)*i/SIDE), s*R*(phi0+(phi_n-phi0)*i/SIDE)) for i in range(SIDE+1)]
def plen(pts):
    return sum(math.hypot(pts[i+1][0]-pts[i][0], pts[i+1][1]-pts[i][1]) for i in range(len(pts)-1))

lo, hi = 0.8, 1.1
for _ in range(70):
    mid = (lo+hi)/2
    if plen(gore_left(mid)) > meridian: hi = mid
    else: lo = mid
S = (lo+hi)/2
left = [[round(x,3), round(y,3)] for x, y in gore_left(S)]
right = [[-p[0], p[1]] for p in left]
y_top, y_neck = left[0][1], left[-1][1]
top_cap = [[round(TIP_R*math.cos(math.pi*i/8),3), round(y_top-TIP_R*math.sin(math.pi*i/8),3)] for i in range(9)]
nh = math.pi*NECK_R/N
bottom_cap = [[round(-nh*math.cos(math.pi*i/12),3), round(y_neck+1.2*math.sin(math.pi*i/12),3)] for i in range(13)]
gore = left + bottom_cap[1:] + list(reversed(right))[1:] + top_cap[1:-1]
head_neck_total = plen(bottom_cap) * N

# ---------- body: two flat side panels + a strip whose ends close the neck ----------
G = 42.0                                   # gusset width
NECK_HALF = head_neck_total / 2 - G        # panel top edge, so the ring closes
A, B = 42.0, 50.0                          # panel ellipse semi-axes
X0 = NECK_HALF / 2
phi = math.acos(min(0.999, X0 / A))
Y0 = -B * math.sin(phi)

arc = []
for i in range(121):
    th = -phi + (math.pi + 2*phi) * i / 120
    arc.append([round(A*math.cos(th), 3), round(B*math.sin(th), 3)])
# arc runs from the right chord end, around the bottom, to the left chord end
panel_outline = arc                     # closes chord -> arc
outer = arc                             # the seam the gusset takes
top_edge = [[-X0, Y0], [X0, Y0]]

gusset_len = plen(arc)
gusset = [[0, 0], [round(gusset_len, 3), 0], [round(gusset_len, 3), G], [0, G]]
gusset_long = [[0, 0], [round(gusset_len, 3), 0]]
gusset_end = [[0, 0], [0, G]]

ER = 17.0
ear = [[round(ER*math.cos(2*math.pi*i/24),3), round(ER*math.sin(2*math.pi*i/24),3)] for i in range(24)]

tpl = {
  "schema": "i2p-pattern/1.0", "id": "teddy-bear-v2",
  "title": "Teddy bear - head and body, neck closed by the gusset ends (200 mm)",
  "units": "mm", "scale": 1.0, "reference_height_mm": 200,
  "derivation": {
    "head": {"gores": N, "sphere_r": R, "height_scale": round(S,5), "neck_total_mm": round(head_neck_total,2)},
    "body": {"method": "two flat panels + strip; the strip ends and the panel top edges make the neck ring",
             "gusset_width_mm": G, "panel_top_edge_mm": round(NECK_HALF,2),
             "gusset_length_mm": round(gusset_len,2),
             "neck_ring_mm": round(NECK_HALF*2 + G*2, 2)},
  },
  "notes": [
    "no notch is cut in the side panels: the neck is closed by the strip's two ends",
    "the neck is a ring, so it is checked as a ring: four edges against eight gore edges",
  ],
  "pieces": [
    {"id": "GORE", "qty": N, "outline": gore, "fold_edge_segments": [],
     "seam_edges": {"left": left, "right": right, "neck": bottom_cap, "pole": top_cap},
     "seams": [{"edge": "left", "pair": "GORE.right"}, {"edge": "pole", "pair": "GORE.pole"}]},
    {"id": "EAR", "qty": 4, "outline": ear, "fold_edge_segments": [],
     "seam_edges": {"rim": ear + [ear[0]]}, "seams": [{"edge": "rim", "pair": "EAR.rim"}]},
    {"id": "BODY", "qty": 2, "outline": panel_outline, "fold_edge_segments": [],
     "seam_edges": {"outer": outer, "top": top_edge},
     "seams": [{"edge": "outer", "pair": "GUSSET.long"}]},
    {"id": "GUSSET", "qty": 1, "outline": gusset, "fold_edge_segments": [],
     "seam_edges": {"long": gusset_long, "end": gusset_end}, "seams": []},
  ],
  "rings": [
    {"id": "neck", "note": "body neck rim against the head's neck rim",
     "a": [{"piece": "BODY", "edge": "top", "copies": 2}, {"piece": "GUSSET", "edge": "end", "copies": 2}],
     "b": [{"piece": "GORE", "edge": "neck", "copies": N}]},
  ],
}
json.dump(tpl, open(os.path.join(r"D:\BaiduSyncdisk\WorkSpace\My-Rooftop-Garden\experiments\pattern-lab", "teddy-bear-v2.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("panel top %.2f mm | gusset %.2f mm | neck ring %.2f mm | head neck %.2f mm"
      % (NECK_HALF, gusset_len, NECK_HALF*2 + G*2, head_neck_total))
