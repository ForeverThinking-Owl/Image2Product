"""Correlate two restrained, nested meshes at identical owner/position triples."""
from functools import lru_cache
from math import fsum, hypot

from .contracts import exact, finite, integer, require, vector

ALGORITHM = "engineering.modal_correlation"


def samples(record):
    exact(record, ("nodes_mm", "owners", "modes"))
    points, owners, modes = record["nodes_mm"], record["owners"], record["modes"]
    require(isinstance(points, list) and isinstance(owners, list) and 1 <= len(points) == len(owners) <= 7200,
            "Expected paired node positions and owners")
    ids = {}
    for i, (p, owner) in enumerate(zip(points, owners)):
        require(isinstance(owner, str) and 0 < len(owner) <= 32, "Expected body identity")
        key = owner, tuple(vector(p, 3, "node", -200000, 200000))
        require(key not in ids, "Repeated node on one body")
        ids[key] = i
    require(isinstance(modes, list) and 1 <= len(modes) <= 12, "Expected 1 to 12 shapes")
    frequencies, shapes = [], []
    for i, row in enumerate(modes, 1):
        exact(row, ("mode", "frequency_Hz", "relative_xyz"))
        integer(row["mode"], "mode", i, i)
        hz = finite(row["frequency_Hz"], "frequency", 1e-16, 1e24)
        require(not frequencies or hz >= frequencies[-1], "Expected ordered frequencies")
        frequencies.append(hz)
        raw = row["relative_xyz"]
        require(isinstance(raw, list) and len(raw) == len(ids), "Expected one translation per node")
        shapes.append([vector(v, 3, "translation", -1, 1) for v in raw])
    return ids, frequencies, shapes


def dot(x, y):
    return fsum(a*b for a, b in zip(x, y))


def basis(rows):
    result = []
    for row in rows:
        v = row
        for _ in range(2):
            for b in result:
                d = dot(b, v)
                v = [x-d*y for x, y in zip(v, b)]
        length = hypot(*v)
        if length < 1e-10:
            return []
        result.append([x/length for x in v])
    return result


def assignment(scores):
    """Maximize total MAC with a deterministic one-to-one permutation."""
    n = len(scores)

    @lru_cache(None)
    def best(mask):
        i = bin(mask).count("1")
        if i == n:
            return 0., ()
        optimum = -1., ()
        for j in range(n):
            if not mask & (1 << j):
                cost, rest = best(mask | (1 << j))
                cost += scores[i][j]
                if cost > optimum[0]:
                    optimum = cost, (j,)+rest
        return optimum

    return best(0)[1]


def correlate(previous, current):
    left, f, a = samples(previous)
    right, g, b = samples(current)
    require(len(f) == len(g), "Use the same mode count")
    shared = [k for k in left if k in right]

    def restrict(ids, shape):
        v = [x for k in shared for x in shape[ids[k]]]
        length = hypot(*v)
        return [x/length for x in v] if length > 1e-10 else []

    x = [restrict(left, row) for row in a]
    y = [restrict(right, row) for row in b]
    scores = [[min(1., dot(v, w)**2) for w in y] for v in x]
    order = assignment(scores)
    pairs = []
    clusters = []
    for i, j in enumerate(order):
        pairs.append(dict(previous=i+1, current=j+1, mac=scores[i][j],
                          relative_frequency_change=abs(f[i]-g[j])/g[j]))
        if i == 0 or f[i]-f[i-1] > 1e-5*f[i]:
            clusters.append([])
        clusters[-1].append(i)
    for cluster in clusters:
        # A conservative worst-direction bound from the total projection loss.
        u = basis([x[i] for i in cluster])
        v = basis([y[order[i]] for i in cluster])
        overlap = fsum(dot(p, q)**2 for p in u for q in v)
        bound = max(0., min(1., 1-len(cluster)+overlap))
        for i in cluster:
            pairs[i].update(cluster_size=len(cluster), similarity_lower_bound=bound)
    return dict(shared_nodes=len(shared), previous_nodes=len(left), complete_coverage=len(shared) == len(left),
                matches=pairs, min_similarity=min(p["similarity_lower_bound"] for p in pairs),
                production_release="NONE")
