import json, math, os

def plen(p):
    return sum(math.hypot(p[i+1][0]-p[i][0], p[i+1][1]-p[i][1]) for i in range(len(p)-1))
def circle(r, n=48, cx=0.0, cy=0.0):
    return [[round(cx+r*math.cos(2*math.pi*i/n),3), round(cy+r*math.sin(2*math.pi*i/n),3)] for i in range(n)]

# ---- head ----
R, N, NECK_RATIO, TIP_R, SIDE = 52.0, 8, 0.54, 1.6, 160
NECK_R = R*NECK_RATIO
phi_n = math.pi - math.asin(NECK_R/R)
wmax = math.pi*R/N
phi0 = math.asin(TIP_R/wmax)
meridian = R*phi_n
def gore_left(s):
    return [(-wmax*math.sin(phi0+(phi_n-phi0)*i/SIDE), s*R*(phi0+(phi_n-phi0)*i/SIDE)) for i in range(SIDE+1)]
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
head_neck = plen(bottom_cap)*N

# ---- body ----
A, B, G = 46.0, 66.0, 42.0
NECK_HALF = head_neck/2 - G
X0 = NECK_HALF/2
phi = math.acos(min(0.999, X0/A))
Y0 = -B*math.sin(phi)
arc = [[round(A*math.cos(-phi+(math.pi+2*phi)*i/120),3), round(B*math.sin(-phi+(math.pi+2*phi)*i/120),3)] for i in range(121)]

# the strip is longer than a page, so it is cut in two and joined: normal for plush
half = 60
arc_a, arc_b = arc[:half+1], arc[half:]
len_a, len_b = plen(arc_a), plen(arc_b)

def strip(length):
    return [[0,0],[round(length,3),0],[round(length,3),G],[0,G]]

g_a, g_b = strip(len_a), strip(len_b)

# ---- limbs ----
def cone(r_small, r_big, length, n=72):
    slant = math.hypot(length, r_big-r_small)
    Rout = slant*r_big/(r_big-r_small); Rin = Rout-slant
    theta = 2*math.pi*r_big/Rout
    big, small = [], []
    for i in range(n+1):
        a = -theta/2 + theta*i/n
        big.append([round(Rout*math.sin(a),3), round(-Rout*math.cos(a),3)])
        small.append([round(Rin*math.sin(a),3), round(-Rin*math.cos(a),3)])
    return {"outline": big+list(reversed(small)), "big": big, "small": small,
            "seam_low": [big[0], small[0]], "seam_high": [big[-1], small[-1]]}
leg, arm = cone(22.0, 26.0, 55.0), cone(15.0, 18.0, 48.0)
leg_pad, arm_cap = circle(26.0, 64), circle(15.0, 64)
LEG_C, ARM_C = (0.0, 30.0), (0.0, -24.0)
leg_seam, arm_seam = circle(22.0, cx=LEG_C[0], cy=LEG_C[1]), circle(18.0, cx=ARM_C[0], cy=ARM_C[1])

tpl = {
  "schema": "i2p-pattern/1.0", "id": "teddy-bear-v6",
  "title": "Teddy bear v6 - strip split so every piece prints (200 mm)",
  "units": "mm", "scale": 1.0, "reference_height_mm": 200,
  "derivation": {
    "head": {"gores": N, "height_scale": round(S,5), "neck_total_mm": round(head_neck,2)},
    "body": {"panel_A": A, "panel_B": B, "gusset_width": G, "neck_half_mm": round(NECK_HALF,2)},
    "strip_split": {"reason": "one strip of 302 mm cannot be printed on A4 (281 mm usable)",
                    "a_mm": round(len_a,2), "b_mm": round(len_b,2),
                    "join": "the two far ends sew to each other; the two near ends are the neck"},
    "holes": {"leg_r": 22.0, "arm_r": 18.0, "leg_at": LEG_C, "arm_at": ARM_C, "clearance_rule_mm": 12.0},
  },
  "pieces": [
    {"id":"GORE","qty":N,"outline":gore,"fold_edge_segments":[],
     "seam_edges":{"left":left,"right":right,"neck":bottom_cap,"pole":top_cap},
     "seams":[{"edge":"left","pair":"GORE.right"},{"edge":"pole","pair":"GORE.pole"}]},
    {"id":"EAR","qty":4,"outline":circle(17.0,24),"fold_edge_segments":[],
     "seam_edges":{"rim":circle(17.0,24)+[circle(17.0,24)[0]]},"seams":[{"edge":"rim","pair":"EAR.rim"}]},
    {"id":"BODY","qty":2,"outline":arc,"fold_edge_segments":[],
     "holes":[leg_seam, arm_seam],
     "seam_edges":{"outer_a":arc_a,"outer_b":arc_b,"top":[[-X0,Y0],[X0,Y0]],
                   "leg_hole":leg_seam+[leg_seam[0]],"arm_hole":arm_seam+[arm_seam[0]]},
     "seams":[{"edge":"outer_a","pair":"GUSSET_A.long"},
              {"edge":"outer_b","pair":"GUSSET_B.long"},
              {"edge":"leg_hole","pair":"LEG.small_rim"},
              {"edge":"arm_hole","pair":"ARM.big_rim"}]},
    {"id":"GUSSET_A","qty":1,"outline":g_a,"fold_edge_segments":[],
     "seam_edges":{"long":[[0,0],[round(len_a,3),0]],"end_neck":[[0,0],[0,G]],"end_join":[[round(len_a,3),0],[round(len_a,3),G]]},
     "seams":[{"edge":"end_join","pair":"GUSSET_B.end_join"}]},
    {"id":"GUSSET_B","qty":1,"outline":g_b,"fold_edge_segments":[],
     "seam_edges":{"long":[[0,0],[round(len_b,3),0]],"end_neck":[[0,0],[0,G]],"end_join":[[round(len_b,3),0],[round(len_b,3),G]]},
     "seams":[]},
    {"id":"LEG","qty":2,"outline":leg["outline"],"fold_edge_segments":[],
     "seam_edges":{"seam_low":leg["seam_low"],"seam_high":leg["seam_high"],"small_rim":leg["small"],"big_rim":leg["big"]},
     "seams":[{"edge":"seam_low","pair":"LEG.seam_high"},{"edge":"big_rim","pair":"LEG_PAD.rim"},
              {"edge":"small_rim","pair":"BODY.leg_hole"}]},
    {"id":"LEG_PAD","qty":2,"outline":leg_pad,"fold_edge_segments":[],
     "seam_edges":{"rim":leg_pad+[leg_pad[0]]},"seams":[]},
    {"id":"ARM","qty":2,"outline":arm["outline"],"fold_edge_segments":[],
     "seam_edges":{"seam_low":arm["seam_low"],"seam_high":arm["seam_high"],"small_rim":arm["small"],"big_rim":arm["big"]},
     "seams":[{"edge":"seam_low","pair":"ARM.seam_high"},{"edge":"small_rim","pair":"ARM_CAP.rim"},
              {"edge":"big_rim","pair":"BODY.arm_hole"}]},
    {"id":"ARM_CAP","qty":2,"outline":arm_cap,"fold_edge_segments":[],
     "seam_edges":{"rim":arm_cap+[arm_cap[0]]},"seams":[]},
  ],
  "rings":[{"id":"neck","note":"body neck rim against the head's neck rim",
            "a":[{"piece":"BODY","edge":"top","copies":2},
                 {"piece":"GUSSET_A","edge":"end_neck","copies":1},
                 {"piece":"GUSSET_B","edge":"end_neck","copies":1}],
            "b":[{"piece":"GORE","edge":"neck","copies":N}]}],
}
json.dump(tpl, open(os.path.join(r"D:\BaiduSyncdisk\WorkSpace\My-Rooftop-Garden\experiments\pattern-lab","teddy-bear-v6.json"),"w",encoding="utf-8"), ensure_ascii=False, indent=2)
print("strip %.2f + %.2f = %.2f | neck %.2f vs %.2f" % (len_a, len_b, len_a+len_b, NECK_HALF*2+G*2, head_neck))
