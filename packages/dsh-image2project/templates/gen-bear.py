import json, math, os

# --- head: 8 gores, seam length solved on the cut polygon (v5 numbers) ---
R, N, NECK_RATIO, TIP_R, SIDE = 52.0, 8, 0.54, 1.6, 160
NECK_R = R * NECK_RATIO
phi_n = math.pi - math.asin(NECK_R / R)
wmax = math.pi * R / N
phi0 = math.asin(TIP_R / wmax)
meridian = R * phi_n

def gore_left(s):
    return [(-wmax * math.sin(phi0 + (phi_n - phi0) * i / SIDE),
             s * R * (phi0 + (phi_n - phi0) * i / SIDE)) for i in range(SIDE + 1)]

def poly_len(pts):
    return sum(math.hypot(pts[i+1][0]-pts[i][0], pts[i+1][1]-pts[i][1]) for i in range(len(pts)-1))

lo, hi = 0.8, 1.1
for _ in range(70):
    mid = (lo + hi) / 2
    if poly_len(gore_left(mid)) > meridian: hi = mid
    else: lo = mid
S = (lo + hi) / 2

left = [[round(x, 3), round(y, 3)] for x, y in gore_left(S)]
right = [[-p[0], p[1]] for p in left]
y_top, y_neck = left[0][1], left[-1][1]
top_cap = [[round(TIP_R*math.cos(math.pi*i/8), 3), round(y_top-TIP_R*math.sin(math.pi*i/8), 3)] for i in range(9)]
neck_half = math.pi * NECK_R / N
bottom_cap = [[round(-neck_half*math.cos(math.pi*i/12), 3), round(y_neck+1.2*math.sin(math.pi*i/12), 3)] for i in range(13)]
gore_outline = left + bottom_cap[1:] + list(reversed(right))[1:] + top_cap[1:-1]
neck_edge_len = poly_len(bottom_cap)
head_neck_total = neck_edge_len * N

# --- body: two flat side panels + one straight gusset ---
BW, BH = 84.0, 96.0         # body width / height
GUSSET = 42.0               # how far apart the two side panels sit
# each side panel's neck notch must equal half the head's neck rim:
# the head has N gores, so half of them (N/2) meet one panel.
NECK_HALF = neck_edge_len * (N // 2)
BODY_NECK_R = NECK_HALF / math.pi          # semicircle with that arc length
NECK_ARC = NECK_HALF

def build_panel():
    """One side panel: an oval, with a half-circle neck notch cut into the top.

    The notch is a true semicircle so its arc length is pi*r, which is what has
    to match the head's neck rim. The top edge connects the notch ends to the
    widest points, so the outline never crosses itself.
    """
    left_side, right_side, bottom = [], [], []
    for i in range(49):                        # left: top -> bottom
        t = i / 48
        left_side.append([-BW/2 * math.sin(math.pi * t / 2) ** 0.75, t * (BH - 10)])
    for i in range(1, 25):                     # bottom arc
        a = math.pi * i / 24
        bottom.append([-BW/2 * math.cos(math.pi - a) * 1.0, BH - 10 + 10 * math.sin(a)])
    for i in range(49):                        # right: bottom -> top
        t = 1 - i / 48
        right_side.append([BW/2 * math.sin(math.pi * t / 2) ** 0.75, t * (BH - 10)])
    notch = [[BODY_NECK_R * math.cos(math.pi * i / 24), -BODY_NECK_R * math.sin(math.pi * i / 24)] for i in range(25)]
    top_edge = [[-BW/2, 0], [-BODY_NECK_R, 0]]
    top_edge_right = [[BODY_NECK_R, 0], [BW/2, 0]]
    outline = top_edge + list(reversed(left_side))[1:] + bottom + right_side[1:] + top_edge_right[1:] + notch
    outer = list(reversed(left_side)) + bottom + right_side[1:] + [[BW/2, 0], [-BW/2, 0]]
    return outline, notch, outer

panel, notchedge, outer = build_panel()
outer_len = sum(math.hypot(outer[i+1][0]-outer[i][0], outer[i+1][1]-outer[i][1]) for i in range(len(outer)-1))

# gusset: a straight strip, one long edge per side panel
gusset_outline = [[0, 0], [outer_len, 0], [outer_len, GUSSET], [0, GUSSET]]
gusset_edge = [[0, 0], [outer_len, 0]]

ER = 17.0
ear = [[round(ER*math.cos(2*math.pi*i/24), 3), round(ER*math.sin(2*math.pi*i/24), 3)] for i in range(24)]

tpl = {
  "schema": "i2p-pattern/1.0",
  "id": "teddy-bear-v1",
  "title": "Teddy bear - head and body (200 mm)",
  "units": "mm", "scale": 1.0, "reference_height_mm": 200,
  "derivation": {
    "head": {"gores": N, "sphere_r": R, "height_scale": round(S, 5),
             "gore_seam_mm": round(poly_len(left), 2), "meridian_mm": round(meridian, 2),
             "neck_total_mm": round(head_neck_total, 2)},
    "body": {"method": "two flat side panels + straight gusset: exactly developable",
             "panel_mm": [BW, BH], "gusset_width_mm": GUSSET,
             "outer_perimeter_mm": round(outer_len, 2),
             "neck_arc_mm": round(NECK_ARC, 2), "neck_total_mm": round(NECK_ARC * 2, 2)},
  },
  "notes": [
    "head neck and body neck must measure the same: 8 gores x their neck edge = 2 panel arcs",
    "the body is two flat panels joined by a strip, so nothing in it needs flattening",
  ],
  "pieces": [
    {"id": "GORE", "qty": N, "outline": gore_outline, "fold_edge_segments": [],
     "seam_edges": {"left": left, "right": right, "neck": bottom_cap, "pole": top_cap},
     "seams": [{"edge": "left", "pair": "GORE.right"}, {"edge": "pole", "pair": "GORE.pole"}]},
    {"id": "EAR", "qty": 4, "outline": ear, "fold_edge_segments": [],
     "seam_edges": {"rim": ear + [ear[0]]}, "seams": [{"edge": "rim", "pair": "EAR.rim"}]},
    {"id": "BODY", "qty": 2, "outline": panel, "fold_edge_segments": [],
     "seam_edges": {"neck_notch": notchedge, "outer": outer},
     "seams": [{"edge": "neck_notch", "pair": "GORE.neck*%d" % (N // 2)},
               {"edge": "outer", "pair": "GUSSET.edge"}]},
    {"id": "GUSSET", "qty": 1, "outline": gusset_outline, "fold_edge_segments": [],
     "seam_edges": {"edge": gusset_edge}, "seams": []},
  ],
}
json.dump(tpl, open(os.path.join(r"D:\BaiduSyncdisk\WorkSpace\My-Rooftop-Garden\experiments\pattern-lab", "teddy-bear-v1.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("head neck %.2f mm | body neck %.2f mm | gusset length %.2f mm | panel outer %.2f mm"
      % (head_neck_total, NECK_ARC*2, outer_len, outer_len))
