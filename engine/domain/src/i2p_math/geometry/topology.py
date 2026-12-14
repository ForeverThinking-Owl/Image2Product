"""Contact graph diagnostics and bounded bicubic subdivision for design studies."""
from math import fsum
import re

from ..contracts import exact, finite, integer, require, vector
from .spatial import contact_rectangles

GRAPH = "geometry.contact_graph"
PATCHES = "geometry.adaptive_surface"


def graph(nodes, edges):
    require(isinstance(nodes, list) and 1 <= len(nodes) <= 64, "Expected 1 to 64 nodes")
    require(all(isinstance(k, str) and re.fullmatch("[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}", k) for k in nodes)
            and len(set(nodes)) == len(nodes), "Invalid or duplicate graph node")
    require(isinstance(edges, list) and len(edges) <= 2016, "Invalid graph edges")
    adjacent = {k: set() for k in nodes}
    for pair in edges:
        require(isinstance(pair, list) and len(pair) == 2 and all(k in nodes for k in pair), "Unknown edge endpoint")
        a, b = pair
        require(a != b and b not in adjacent[a], "Self edge or duplicate edge")
        adjacent[a].add(b)
        adjacent[b].add(a)

    order, low, bridges, cuts, groups = {}, {}, [], set(), []

    def visit(key, parent):
        order[key] = low[key] = len(order)
        groups[-1].append(key)
        children = 0
        for other in sorted(adjacent[key]):
            if other == parent:
                continue
            if other in order:
                low[key] = min(low[key], order[other])
                continue
            children += 1
            visit(other, key)
            low[key] = min(low[key], low[other])
            if low[other] > order[key]:
                bridges.append(sorted([key, other]))
            if parent is not None and low[other] >= order[key]:
                cuts.add(key)
        if parent is None and children > 1:
            cuts.add(key)

    for key in sorted(nodes):
        if key not in order:
            groups.append([])
            visit(key, None)
    return dict(components=groups, connected=len(groups) == 1, bridges=sorted(bridges),
                articulation_nodes=sorted(cuts), degree={k: len(v) for k, v in adjacent.items()},
                cycle_rank=len(edges)-len(nodes)+len(groups))


def _across(net):
    return [list(column) for column in zip(*net)]


def _split(rows):
    left, right = [], []
    for a, b, c, d in rows:
        ab, bc, cd = (a+b)/2, (b+c)/2, (c+d)/2
        e, f = (ab+bc)/2, (bc+cd)/2
        middle = (e+f)/2
        left.append([a, ab, e, middle])
        right.append([middle, f, cd, d])
    return left, right


def _bend(rows):
    return max(abs(row[i]-((3-i)*row[0]+i*row[3])/3) for row in rows for i in (1, 2))


def _joins(rows, axis, smooth):
    result = []
    for i in range(3, len(rows[0])-1, 3):
        # Uniform patch spans. Single shared boundary row guarantees C0.
        delta = max(abs(row[i-1]+row[i+1]-2*row[i]) for row in rows)
        require(not smooth or delta <= 1e-8, "Tangent discontinuity on " + axis + " at pole " + str(i))
        result.append(dict(axis=axis, pole=i, continuity="C1" if delta <= 1e-8 else "C0"))
    return result


def subdivide(span_mm, heights_mm, policy):
    w, d = vector(span_mm, 2, "plan spans", 1, 10000)
    require(isinstance(heights_mm, list) and len(heights_mm) in (4, 7, 10)
            and isinstance(heights_mm[0], list) and len(heights_mm[0]) in (4, 7, 10),
            "Expected a shared 4, 7 or 10 pole grid on each axis")
    net = [vector(row, len(heights_mm[0]), "height poles", 1, 10000) for row in heights_mm]
    exact(policy, ("max_span_mm", "max_deviation_mm", "max_cells", "continuity"), "subdivision policy")
    limits = vector(policy["max_span_mm"], 2, "span limits", 1, 10000)
    tolerance = finite(policy["max_deviation_mm"], "deviation", 0.001, 10000)
    budget = integer(policy["max_cells"], "max_cells", 1, 32)
    require(policy["continuity"] in ("C0", "C1"), "Expected C0 or C1")
    smooth = policy["continuity"] == "C1"
    joins = _joins(net, "x", smooth) + _joins(_across(net), "y", smooth)
    nx, ny = len(net[0])//3, len(net)//3
    pending = [(i*w/nx, j*d/ny, w/nx, d/ny, [row[3*i:3*i+4] for row in net[3*j:3*j+4]])
               for j in range(ny) for i in range(nx)]
    require(len(pending) <= budget, "Patch count exceeds cell budget")
    cells, splits = [], []
    while pending:
        x, y, a, b, poles = pending.pop()
        bend = [_bend(poles), _bend(_across(poles))]
        ratios = [a/limits[0], b/limits[1]]
        # Apply linear interpolation in X then Y. Positive Bernstein weights
        # bound both residuals by the largest directional control departure.
        bound = fsum(bend)
        if max(ratios) <= 1 and bound <= tolerance:
            cells.append(dict(origin_mm=[x, y], span_mm=[a, b], heights_mm=poles, deviation_bound_mm=bound))
            continue
        require(len(cells)+len(pending)+2 <= budget, "Cell budget exhausted before meeting subdivision criteria")
        by_size = max(ratios) > 1
        scores = ratios if by_size else bend
        axis = int(scores[1] > scores[0])
        require([a, b][axis] >= 2, "Subdivision would create a cell narrower than 1 mm")
        splits.append(dict(axis="xy"[axis], origin_mm=[x, y], span_mm=[a, b],
                           reason="SPAN" if by_size else "DEVIATION"))
        if axis:
            low, high = _split(_across(poles))
            pending.extend([(x, y, a, b/2, _across(low)), (x, y+b/2, a, b/2, _across(high))])
        else:
            left, right = _split(poles)
            pending.extend([(x, y, a/2, b, left), (x+a/2, y, a/2, b, right)])
    boxes = []
    cells.sort(key=lambda item: item["origin_mm"][::-1])
    for i, cell in enumerate(cells, 1):
        cell["id"] = f"zone_{i:02d}"
        x, y = cell["origin_mm"]
        a, b = cell["span_mm"]
        boxes.append(dict(id=cell["id"], origin_mm=dict(x=x, y=y, z=0), size_mm=dict(x=a, y=b, z=1)))
    # A one-millimetre virtual depth makes the shared face area numerically
    # equal to the shared edge length in plan. Trimming may remove this edge.
    candidates = []
    for row in contact_rectangles({"parts": boxes})["contacts"]:
        pair = {key: row[key] for key in ("from", "to", "normal_axis", "coordinate_mm")}
        candidates.append(dict(pair, length_mm=row["area_mm2"]))
    return dict(cells=cells, potential_interfaces=candidates, splits=splits, joins=joins,
                patch_count=nx*ny, max_deviation_bound_mm=max(c["deviation_bound_mm"] for c in cells))
