"""Bounded contact graph diagnostics."""
import re
from .contracts import require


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
