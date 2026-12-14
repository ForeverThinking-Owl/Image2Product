"""Rectangular strip development with a common registration map for shared seams."""
from math import asin, ceil, degrees, hypot, fsum
from ..contracts import exact, finite, integer, require, vector
from ..geometry.soft_surface import INTERVALS, grid, mean, sample

ALGORITHM = "manufacturing.cover_development"


def metrics(nodes, lengths, widths, i0, i1, limits):
    worst = dict(warp_extension=0, weft_extension=0, excess=0, shear_deg=0)
    for j in range(i0, i1+1):
        for i, (_, x, y) in enumerate(nodes[j]):
            a, b = hypot(1, x), hypot(1, y)
            warp, weft = a/lengths[i]-1, b/widths[j]-1
            shear = degrees(asin(min(1, abs(x*y)/(a*b))))
            worst["warp_extension"] = max(worst["warp_extension"], warp)
            worst["weft_extension"] = max(worst["weft_extension"], weft)
            worst["excess"] = max(worst["excess"], -warp, -weft)
            worst["shear_deg"] = max(worst["shear_deg"], shear)
    if limits is None:
        return dict(peaks=worst, exceeded=None, status="NOT_EVALUATED")
    failed = [k for k in worst if worst[k] > limits[k]+1e-12]
    return dict(peaks=worst, exceeded=failed, status="EXCEEDS_LIMIT" if failed else "WITHIN_SAMPLED_LIMITS")


def stations(rates, step):
    ends = [0.0]
    for a, b in zip(rates, rates[1:]):
        ends.append(ends[-1]+step*(a+b)/2)
    return ends


def solve(span_mm, free_mm, compressed_mm, pattern):
    w, d = vector(span_mm, 2, "XY span", 1, 10000)
    exact(pattern, ("warp_axis", "strips", "allowance_mm", "reduction", "limits"), "cover")
    axis = pattern["warp_axis"]
    require(axis in ("x", "y"), "Warp must follow X or Y")
    count = integer(pattern["strips"], "strips", 1, 8)
    margin = finite(pattern["allowance_mm"], "seam allowance", 0, 100)
    rx, ry = vector(pattern["reduction"], 2, "warp and weft reduction fractions", 0, 0.5)
    limits = pattern["limits"]
    if limits is not None:
        exact(limits, ("warp_extension", "weft_extension", "excess", "shear_deg"), "limits")
        for key, value in limits.items():
            finite(value, key, 0, 90 if key == "shear_deg" else 1)
    n = ceil(INTERVALS/count)*count
    free = grid(free_mm, "free_mm", 1, 10000)
    states = {"free": free}
    if compressed_mm is not None:
        other = grid(compressed_mm, "compressed_mm", 1, 10000)
        require(all(a >= b for row, new in zip(free, other) for a, b in zip(row, new)), "Expansion is unsupported")
        states["compressed"] = other
    if axis == "y":
        w, d = d, w
        states = {key: list(zip(*rows)) for key, rows in states.items()}
    fields = {key: sample((w, d), rows, n) for key, rows in states.items()}
    # The same flat pattern is screened against both configurations.
    warp = [(1-rx)*mean([hypot(1, x) for _, x, _ in col]) for col in zip(*fields["free"])]
    weft = [(1-ry)*mean([hypot(1, y) for _, _, y in row]) for row in fields["free"]]
    u, v = stations(warp, w/n), stations(weft, d/n)
    strips = []
    for i in range(count):
        lo, hi = i*n//count, (i+1)*n//count
        width = v[hi]-v[lo]
        checks = {key: metrics(nodes, warp, weft, lo, hi, limits) for key, nodes in fields.items()}
        strips.append(dict(id="P"+str(i+1), seam_mm=[u[-1], width], blank_mm=[u[-1]+2*margin, width+2*margin],
                           transverse_rows=[lo, hi], checks=checks))
    failed = [p["id"] for p in strips if any(c["exceeded"] for c in p["checks"].values())]
    status = "EXCEEDS_LIMIT" if failed else "WITHIN_SAMPLED_LIMITS"
    return dict(status=status if limits is not None else "NOT_EVALUATED", failed_strips=failed,
                warp_axis=axis, allowance_mm=margin, intervals=n, strips=strips,
                warp_stations_mm=u, weft_stations_mm=v,
                total_blank_area_mm2=fsum(a*b for a, b in (p["blank_mm"] for p in strips)))
