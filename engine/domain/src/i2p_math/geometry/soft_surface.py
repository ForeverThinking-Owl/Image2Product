"""Bicubic graph and independent-column compression in millimetres and kPa."""
from math import fsum, hypot
from ..contracts import exact, finite, require, vector

ALGORITHM = "engineering.soft_surface"
INTERVALS = 48


def grid(rows, label, low, high):
    require(isinstance(rows, list) and len(rows) == 4, label + " requires four Y rows")
    return [vector(row, 4, label, low, high) for row in rows]


def basis(t):
    s = 1-t
    return (s**3, 3*t*s*s, 3*t*t*s, t**3), (-3*s*s, 3*s*s-6*t*s, 6*t*s-3*t*t, 3*t*t)


def sample(size, poles, n=INTERVALS):
    """Return height, dz/dx and dz/dy at each node, Y rows and X columns."""
    w, d = size
    weights = [basis(i/n) for i in range(n+1)]
    rows = []
    for by, dy in weights:
        columns = list(zip(*poles))
        line = [fsum(a*b for a, b in zip(by, col)) for col in columns]
        slope = [fsum(a*b for a, b in zip(dy, col))/d for col in columns]
        rows.append([(fsum(a*b for a, b in zip(bx, line)),
                      fsum(a*b for a, b in zip(dx, line))/w,
                      fsum(a*b for a, b in zip(bx, slope))) for bx, dx in weights])
    return rows


def mean(values):
    # Composite trapezoid rule on a uniform grid, including both endpoints.
    return (fsum(values[1:-1]) + (values[0]+values[-1])/2)/(len(values)-1)


def average(rows):
    return mean([mean(row) for row in rows])


def describe(size, poles, nodes):
    heights = [z for row in nodes for z, _, _ in row]
    area = size[0]*size[1]
    return dict(heights_mm=poles, volume_mm3=area*fsum(map(fsum, poles))/16,
                sampled_top_area_mm2=area*average([[hypot(1, dx, dy) for _, dx, dy in row] for row in nodes]),
                sampled_min_mm=min(heights), sampled_max_mm=max(heights))


def pressure(curve, strain):
    for (a, p), (b, q) in zip(curve, curve[1:]):
        if strain <= b:
            return p+(strain-a)*(q-p)/(b-a)
    # The control-pair check bounds the entire field. Allow only numerical noise.
    require(strain <= curve[-1][0]+1e-12, "Compression curve exceeded")
    return curve[-1][1]


def solve(size_mm, relief_mm, compression):
    w, d, h = vector(size_mm, 3, "width, depth, reference thickness", 1, 10000)
    size = (w, d)
    relief = grid(relief_mm, "relief_mm", -10000, 10000)
    top = [[finite(h+z, "free thickness", 1, 10000) for z in row] for row in relief]
    free = sample(size, top)
    result = dict(size_mm=[w, d, h], intervals=INTERVALS, free=describe(size, top, free),
                  compressed=None, response=dict(status="NOT_RUN"))
    if compression is None:
        return result
    exact(compression, ("indent_mm", "curve"), "compression")
    indent = grid(compression["indent_mm"], "indent_mm", 0, 10000)
    raw = compression["curve"]
    require(isinstance(raw, list) and 2 <= len(raw) <= 32, "Expected 2 to 32 strain-pressure pairs")
    curve = [vector(pair, 2, "strain, pressure kPa", 0, 1e6) for pair in raw]
    require(curve[0] == [0, 0] and curve[-1][0] < 1 and
            all(a < b and p <= q for (a, p), (b, q) in zip(curve, curve[1:])),
            "Curve must start at zero with increasing strain below one and nondecreasing pressure")
    # Nonnegative Bernstein weights preserve 0 <= indentation <= limit * thickness.
    require(all(delta <= height*curve[-1][0] and height-delta >= 1
                for row, changes in zip(top, indent) for height, delta in zip(row, changes)),
            "Compression exceeds declared domain or leaves less than 1 mm")
    loaded = [[a-b for a, b in zip(row, changes)] for row, changes in zip(top, indent)]
    deformed = sample(size, loaded)
    result["compressed"] = describe(size, loaded, deformed)
    strains = [[max(0, 1-b[0]/a[0]) for a, b in zip(row, other)] for row, other in zip(free, deformed)]
    pressures = [[pressure(curve, s) for s in row] for row in strains]
    result["response"] = dict(status="PRESCRIBED_INDENTATION", sampled_peak_strain=max(map(max, strains)),
                              sampled_peak_pressure_kpa=max(map(max, pressures)),
                              sampled_reaction_N=w*d*average(pressures)/1000,
                              pressure_kpa=pressures)
    return result
