"""Exact continuous translation of one axis-aligned envelope against stationary bounds."""
from fractions import Fraction
from .contracts import require
from .assembly_motion import swept_overlap, shifted


def point(values):
    require(isinstance(values,list) and len(values)==3 and
            all(type(v) is int and abs(v)<=10**14 for v in values), "Expected three bounded integer ticks")
    return tuple(map(Fraction,values))


def bounds(pair):
    require(isinstance(pair,list) and len(pair)==2, "Expected lower and upper bounds")
    lo,hi = map(point,pair)
    require(all(a<b for a,b in zip(lo,hi)), "Empty box")
    return lo,hi


def solve(mover, offsets, obstacles, workspace):
    require(isinstance(offsets,list) and 1<=len(offsets)<=6 and
            isinstance(obstacles,list) and len(obstacles)<=128, "Invalid sweep size")
    body = bounds(mover)
    fixed = list(map(bounds,obstacles))
    room = bounds(workspace) if workspace is not None else None
    hits, outside = [], []
    for delta in map(point,offsets):
        hits.append([i for i,box in enumerate(fixed) if swept_overlap(body,box,delta) is not None])
        outside.append(room is not None and any(lo<a or hi>b for pose in (body,shifted(body,delta))
                                                for lo,hi,a,b in zip(*pose,*room)))
    return dict(hits=hits, outside=outside)
