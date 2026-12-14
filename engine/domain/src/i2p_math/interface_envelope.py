"""Independent dimensional intervals and simultaneous scalar service demands."""
from decimal import Decimal
from .contracts import exact, finite, require

ALGORITHM = "engineering.interface_envelope"


def number(value, low=0):
    finite(value, "interface input", low, 1e9)
    return Decimal(str(value))


def solve(first, second, limits_mm, forces_N, capacity_N):
    def interval(row):
        exact(row, ("nominal_mm", "plus_minus_mm"))
        n, t = number(row["nominal_mm"], 1e-9), number(row["plus_minus_mm"])
        require(t < n, "Nonpositive lower dimension")
        return n - t, n + t

    fit = dict(difference_mm=None, fit_margin_mm=None, fit="INCOMPLETE")
    if any(v is not None for v in (first, second, limits_mm)):
        a, b = interval(first), interval(second)
        require(isinstance(limits_mm, list) and len(limits_mm) == 2, "Expected two difference limits")
        lower, upper = (number(v, -1e9) for v in limits_mm)
        require(lower <= upper, "Reversed difference limits")
        lo, hi = a[0] - b[1], a[1] - b[0]
        fit = dict(difference_mm=[float(lo), float(hi)], fit_margin_mm=float(min(lo-lower, upper-hi)),
                   fit="PASS" if lower <= lo and hi <= upper else "FAIL")
    require(isinstance(forces_N, list) and len(forces_N) <= 64, "Too many service forces")
    demand = sum(number(f, 1e-9) for f in forces_N)
    capacity = number(capacity_N, 1e-9) if capacity_N is not None else None
    return dict(**fit,
                demand_N=float(demand) if forces_N else None,
                reserve_N=float(capacity-demand) if capacity is not None and forces_N else None,
                load="INCOMPLETE" if not forces_N or capacity is None else "PASS" if demand <= capacity else "FAIL")
