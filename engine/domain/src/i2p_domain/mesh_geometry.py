"""Restricted, deterministic orthogonal triangle-boundary checks; no mesh repair."""
import itertools
import math
from collections import Counter, defaultdict

from .contracts import require

MAX_TRIANGLES = 4096


def sub(a, b):
    return tuple(x-y for x, y in zip(a, b))


def cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])


def dot(a, b):
    return math.fsum(x*y for x, y in zip(a, b))


def boxes(parts, scale=1):
    require(isinstance(parts, list) and 4 <= len(parts) <= 55, "unsupported nominal panel inventory")
    out = []
    for p in parts:
        lo = tuple(p['origin_mm'][k]*scale for k in 'xyz')
        hi = tuple(lo[i]+p['size_mm'][k]*scale for i, k in enumerate('xyz'))
        require(all(math.isfinite(x) and abs(x) <= 200000 for x in lo+hi) and all(a < b for a,b in zip(lo,hi)), "invalid nominal box")
        out.append((p['id'], lo, hi))
    require(len({p[0] for p in out}) == len(out), "duplicate nominal part ID")
    return out


def epsilon(items):
    return max(1e-5, 2e-7*max(abs(x) for _,lo,hi in items for x in lo+hi))


def grid_for(items, eps):
    # Nominal double rounding can create adjacent nearly identical contact coordinates.
    # Merge only numerical noise, never a feature near the mesh comparison limit.
    axes = []
    for axis in range(3):
        values = sorted({v[axis] for _,lo,hi in items for v in (lo,hi)})
        axis_grid = []
        for x in values:
            if axis_grid and abs(x-axis_grid[-1]) <= 1e-9:
                continue
            require(not axis_grid or x-axis_grid[-1] > 20*eps, "nominal feature below mesh validation resolution")
            axis_grid.append(x)
        axes.append(axis_grid)
    require(math.prod(len(a)-1 for a in axes) <= 50000, "nominal grid too large")
    return axes


def snap(point, grid, eps):
    require(len(point)==3 and all(math.isfinite(x) for x in point), "nonfinite mesh vertex")
    out = []
    for x, coords in zip(point, grid):
        i = min(range(len(coords)), key=lambda j: abs(coords[j]-x))
        require(abs(coords[i]-x) <= eps, "mesh vertex off nominal grid")
        out.append(i)
    return tuple(out)


def edge_add(count, a, b):
    require(a != b, "collapsed mesh edge")
    key = (a,b) if a<b else (b,a)
    count[key] += 1 if a<b else -1
    if count[key] == 0:
        del count[key]


def planar_edge(count, a, b):
    diff = [i for i in range(3) if a[i]!=b[i]]
    if len(diff) == 1:
        i = diff[0]; step = 1 if b[i]>a[i] else -1
        for k in range(a[i], b[i], step):
            p, q = list(a), list(a); p[i]=k; q[i]=k+step
            edge_add(count,tuple(p),tuple(q))
    else:
        edge_add(count,a,b)


def expected_boundary(items, grid, eps):
    cells = set()
    for _,lo,hi in items:
        a,b = snap(lo,grid,eps),snap(hi,grid,eps)
        for cell in itertools.product(*(range(x,y) for x,y in zip(a,b))):
            require(cell not in cells, "nominal boxes overlap")
            cells.add(cell)
    boundary = defaultdict(Counter)
    area, volume = [], []
    for cell in sorted(cells):
        d = [grid[i][cell[i]+1]-grid[i][cell[i]] for i in range(3)]
        volume.append(math.prod(d))
        for axis in range(3):
            u,v = (axis+1)%3,(axis+2)%3
            for sign in (-1,1):
                neighbor = list(cell); neighbor[axis]+=sign
                if tuple(neighbor) in cells:
                    continue
                p = list(cell); p[axis]+=int(sign>0)
                ring=[]
                for du,dv in ((0,0),(1,0),(1,1),(0,1)):
                    q=p.copy(); q[u]+=du; q[v]+=dv; ring.append(tuple(q))
                if sign<0:
                    ring.reverse()
                counter=boundary[(axis,p[axis],sign)]
                for a,b in zip(ring,ring[1:]+ring[:1]):
                    planar_edge(counter,a,b)
                area.append(d[u]*d[v])
    return dict(boundary), math.fsum(area), math.fsum(volume)


def connected(adjacency):
    seen=set(); pending=[next(iter(adjacency))]
    while pending:
        a=pending.pop()
        if a not in seen:
            seen.add(a); pending.extend(adjacency[a]-seen)
    return len(seen)==len(adjacency)


def validate_surface(triangles, items, exact_weld=False):
    require(0 < len(triangles) <= MAX_TRIANGLES, "mesh triangle limit exceeded")
    eps=epsilon(items); grid=grid_for(items,eps)
    target, area, volume=expected_boundary(items,grid,eps)
    actual=defaultdict(Counter); uses=defaultdict(list); links=defaultdict(lambda:defaultdict(set))
    seen_faces=set(); raw_vertices=[]; raw_volumes=[]; welded={}
    for index, triangle in enumerate(triangles):
        a,b,c = tri=tuple(snap(p,grid,eps) for p in triangle)
        key=frozenset(tri)
        require(len(key)==3 and key not in seen_faces, "duplicate or collapsed triangle")
        seen_faces.add(key)
        planar=[i for i in range(3) if a[i]==b[i]==c[i]]
        require(len(planar)==1, "triangle not on a nominal orthogonal plane")
        axis=planar[0]; points=[tuple(grid[i][p[i]] for i in range(3)) for p in tri]
        normal=cross(sub(points[1],points[0]),sub(points[2],points[0]))[axis]
        raw_normal=cross(sub(triangle[1],triangle[0]),sub(triangle[2],triangle[0]))[axis]
        require(normal!=0 and normal*raw_normal>0, "degenerate or inverted triangle")
        plane=(axis,a[axis],1 if normal>0 else -1)
        require(plane in target, "triangle on internal, inverted or unexpected surface")
        for p,q,r in ((a,b,c),(b,c,a),(c,a,b)):
            planar_edge(actual[plane],p,q)
            edge=(p,q) if p<q else (q,p)
            uses[edge].append((index,1 if p<q else -1))
            links[p][q].add(r); links[p][r].add(q)
        if exact_weld:
            for key,point in zip(tri,triangle):
                require(welded.setdefault(key,point)==point, "STL seam has distinct raw vertices")
        raw_vertices.extend(triangle)
        raw_volumes.append(dot(triangle[0],cross(triangle[1],triangle[2]))/6)
    require(dict(actual)==target, "nominal surface coverage mismatch")
    adjacent={i:set() for i in range(len(triangles))}
    for pair in uses.values():
        require(len(pair)==2 and pair[0][1]+pair[1][1]==0, "mesh is not closed and consistently oriented")
        a,b=pair[0][0],pair[1][0]; adjacent[a].add(b); adjacent[b].add(a)
    require(connected(adjacent), "mesh has disconnected surface components")
    for link in links.values():
        require(all(len(v)==2 for v in link.values()) and connected(link), "nonmanifold mesh vertex")
    measured=math.fsum(raw_volumes)
    require(math.isfinite(measured) and measured>0 and abs(measured-volume)<=max(1e-8, volume*1e-6, 4*area*eps), "mesh volume mismatch")
    return {"triangles":len(triangles),"vertices":len(links),"coordinate_comparison_mm":eps,
            "min_mm":[min(p[i] for p in raw_vertices) for i in range(3)],
            "max_mm":[max(p[i] for p in raw_vertices) for i in range(3)],
            "volume_mm3":measured,"nominal_volume_mm3":volume,"nominal_area_mm2":area}


def validate_panels(groups, items):
    require(len(groups)==len(items), "GLB must contain one mesh instance per nominal panel")
    remaining=list(items); rows=[]
    for triangles in groups:
        points=[p for t in triangles for p in t]
        require(points,"empty GLB panel")
        lo=tuple(min(p[i] for p in points) for i in range(3)); hi=tuple(max(p[i] for p in points) for i in range(3))
        matches=[item for item in remaining if all(abs(x-y)<=epsilon([item]) for x,y in zip(lo+hi,item[1]+item[2]))]
        require(len(matches)==1,"GLB panel missing, misplaced or ambiguous")
        item=matches[0]; remaining.remove(item)
        rows.append({"part_id":item[0],**validate_surface(triangles,[item])})
    return sorted(rows,key=lambda r:r['part_id'])
