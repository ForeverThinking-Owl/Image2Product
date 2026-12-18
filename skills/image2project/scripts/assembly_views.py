"""Rasterize the verified assembly, including every untagged fitting, in three views."""
from base64 import b64encode, b64decode
from math import hypot, ceil
from zlib import compress, decompress

VIEWS = ("front","right","oblique")
GRID = 128


def project(v,view):
    x,y,z = v
    if view=="front":
        return x,-z,-y
    if view=="right":
        return y,-z,x
    # Unit orthogonal basis looking from the front right and slightly above.
    u,d = .8*x+.6*y,.6*x-.8*y
    return u,.28*d-.96*z,.96*d+.28*z


def raster(meshes,view,size,colors=None,*,frame=None):
    tris = [(key,tuple(project(p,view) for p in tri)) for key,group in meshes.items() for tri in group]
    x0 = min(p[0] for _,t in tris for p in t)
    y0 = min(p[1] for _,t in tris for p in t)
    x1 = max(p[0] for _,t in tris for p in t)
    y1 = max(p[1] for _,t in tris for p in t)
    step = max(x1-x0,y1-y0)/(size-4)
    left,top = (x0+x1-step*size)/2,(y0+y1-step*size)/2
    if frame is not None:
        left,top,step = frame
    pixels = bytearray(size*size*(3 if colors else 1))
    depth = [-float("inf")]*(size*size) if colors else None
    owner = [None]*(size*size) if colors else None
    for key,t in tris:
        a,b,c = sorted(((x-left)/step,(y-top)/step,d) for x,y,d in t)
        if colors:
            u,v,w = [x-y for x,y in zip(b,a)]
            i,j,k = [x-y for x,y in zip(c,a)]
            nx,ny,nz = v*k-w*j,w*i-u*k,u*j-v*i
            light = .5+.49*abs(-.25*nx-.42*ny+.87*nz*step)/max(hypot(nx,ny,nz*step),1e-20)
            shade = bytes(int(light*ch) for ch in colors[key])
        for y in range(ceil(min(a[1],b[1],c[1])-.5),ceil(max(a[1],b[1],c[1])-.5)):
            cuts = []
            for p,q in ((a,b),(b,c),(c,a)):
                if (p[1]>y+.5)!=(q[1]>y+.5):
                    f = (y+.5-p[1])/(q[1]-p[1])
                    cuts.append((p[0]+f*(q[0]-p[0]),p[2]+f*(q[2]-p[2])))
            if len(cuts)!=2:
                continue
            (x,d),(r,e) = sorted(cuts)
            start,end = ceil(x-.5),ceil(r-.5)
            if end<=start:
                continue
            idx = y*size+start
            if not colors:
                pixels[idx:y*size+end] = b"\x01"*(end-start)
                continue
            slope = (e-d)/(r-x)
            d += (start+.5-x)*slope
            for at in range(idx,y*size+end):
                if d>depth[at]:
                    depth[at] = d
                    owner[at] = key
                    pixels[3*at:3*at+3] = shade
                d += slope
    if colors:
        for i,key in enumerate(owner):
            if key and (owner[i-1]!=key or owner[i-size]!=key):
                pixels[3*i:3*i+3] = b"\x33\x20\x19"
    return dict(frame=[left,top,step],bounds=[x0,y0,x1,y1],
                data=b64encode(compress(pixels)).decode())


def silhouettes(meshes):
    return {view:raster(meshes,view,GRID) for view in VIEWS}


def difference(before,after):
    """Compare occupied area, including holes, without independently fitting each view."""
    changes = {}
    for view in VIEWS:
        a,b = before[view],after[view]
        if a==b:
            continue
        x,y,scale = a["frame"]
        u,v,other = b["frame"]
        old,new = (decompress(b64decode(row["data"])) for row in (a,b))
        def lost(src,dst,x,y,s,u,v,t):
            count = 0
            for index,on in enumerate(src):
                if on:
                    j,i = divmod(index,GRID)
                    l,h = int((x+(i+.5)*s-u)//t),int((y+(j+.5)*s-v)//t)
                    if not (0<=l<GRID and 0<=h<GRID and dst[h*GRID+l]):
                        count += 1
            return count*s*s
        removed = lost(old,new,x,y,scale,u,v,other)
        added = lost(new,old,u,v,other,x,y,scale)
        area = max(sum(old),1)*scale*scale
        extent = max(abs(m-n) for m,n in zip(a["bounds"],b["bounds"]))/(scale*(GRID-4))
        changes[view] = dict(added_ratio=round(added/area,6),removed_ratio=round(removed/area,6),
            extent_ratio=round(extent,6),review=(added+removed)/area>.02 or extent>.02)
    return changes
