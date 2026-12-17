from decimal import Decimal
import math
from library import require
from .material_plan import canonical_decimal

AXES = ('x', 'y', 'z')


LOCAL = ('u', 'v', 'n')


EPS = 1e-7


def number(value):
    require(type(value) in (int, float) and math.isfinite(value), 'nonfinite nominal coordinate')
    return float(value)


def point_dict(values, axes=AXES):
    return dict(zip(axes, values))


def part_frame(part):
    lo = [number(part['origin_mm'][k]) for k in AXES]
    size = [number(part['size_mm'][k]) for k in AXES]
    require(all(0 < s <= 100000 for s in size), 'invalid nominal panel extent')
    axes = [part['local_axes'][k] for k in ('u', 'v', 'normal')]
    require(all(isinstance(a, str) and len(a) == 2 and a[0] in '+-' and a[1] in AXES for a in axes) and
            len({a[1] for a in axes}) == 3, 'invalid local panel axes')
    return lo, size, [(AXES.index(a[1]), 1 if a[0] == '+' else -1) for a in axes]


def hole(part, entry, axis, sign, depth, radius, spec, ident, connector_id):
    depth_text=canonical_decimal(depth); depth=float(depth)
    lo,size,frame = part_frame(part); hi=[a+b for a,b in zip(lo,size)]
    edge = float(spec['min_edge_web_mm']); bottom=float(spec['min_bottom_web_mm'])
    require(size[axis]-depth >= bottom, 'blind hole breaks through or lacks bottom web: '+ident)
    require(all(min(entry[k]-lo[k],hi[k]-entry[k]) >= radius+edge for k in range(3) if k!=axis), 'hole lacks panel edge web: '+ident)
    # Entry exactly on the part face, including when the contact rectangle has tiny numerical noise.
    entry=list(entry); entry[axis]=lo[axis] if sign>0 else hi[axis]
    end=entry.copy(); end[axis]+=sign*depth
    lower=[min(a,b) if k==axis else a-radius for k,(a,b) in enumerate(zip(entry,end))]
    upper=[max(a,b) if k==axis else a+radius for k,(a,b) in enumerate(zip(entry,end))]
    local=[entry[k]-lo[k] if s>0 else hi[k]-entry[k] for k,s in frame]
    local_axis=next(i for i,(k,s) in enumerate(frame) if k==axis); local_sign=sign*frame[local_axis][1]
    direction=[sign if k==axis else 0 for k in range(3)]
    local_direction=[local_sign if k==local_axis else 0 for k in range(3)]
    record={'hole_id':ident,'connector_id':connector_id,'part_id':part['id'],'kind':'BLIND_CYLINDRICAL',
            'entry_mm':point_dict(entry),'direction':point_dict(direction),'end_mm':point_dict(end),
            'local_entry_mm':point_dict(local,LOCAL),'local_direction':point_dict(local_direction,LOCAL),
            'entry_face':LOCAL[local_axis]+('_min' if local_sign>0 else '_max'),
            'diameter_mm':spec['diameter_mm'],'depth_mm':depth_text}
    return record,lower,upper


def check_separation(prior, lower, upper, web, ident):
    # Conservative separation of cylinder bounding boxes. Reject uncertain crossing or close holes.
    for other,lo,hi,margin in prior:
        gap=max(max(a-d,c-b) for a,b,c,d in zip(lower,upper,lo,hi))
        require(gap >= max(web,margin), 'hole envelopes intersect or lack separation: '+other+' / '+ident)
