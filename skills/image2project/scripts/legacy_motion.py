"""Frozen panel motion reference for embedded and comparison runs only."""


def evaluate(inputs):
    from fractions import Fraction as F
    from i2p_math.geometry.assembly_pose import UNIT, box, rotate, rotation, separated, add, sub
    def shape(p):
        half = tuple(F(str(p["size_mm"][k]))/2 for k in range(3))
        lo = tuple(F(str(p["origin_mm"][k])) for k in range(3))
        return box(add(lo,half),UNIT,half)
    p, *obstacles = inputs["boxes"]
    request = inputs["motion"]
    origin,axes,half,*_ = shape(p)
    tests = []
    if "axis" in request:
        delta = [F(0)]*3
        delta["xyz".index(request["axis"])] = F(str(request["travel_mm"]))/2
        tests.append(box(add(origin,delta),axes,add(half,tuple(map(abs,delta)))))
        transform = dict(travel_mm=[float(x*2) for x in delta])
    else:
        pivot = (origin[0]+request["x_edge"]*half[0],origin[1]+request["y_edge"]*half[1],origin[2])
        sign = request["direction"]
        transform = dict(pivot_mm=list(map(float,pivot)),angle_deg=sign*90)
        for i in range(9):
            rot = rotation(["8","0","0",str(sign*i)])
            tests.append(box(add(rotate(rot,sub(origin,pivot)),pivot),tuple(rotate(rot,v) for v in UNIT),half))
    hits = [i for i,p in enumerate(obstacles,1) if any(not separated(t,shape(p)) for t in tests)]
    return dict(transform, poses=len(tests), obstructions=hits)
