"""Projective rectification; coordinates refer to the archived original raster."""
import math
from ..contracts import finite,require

def image_size(w,h):
    require(type(w) is int and type(h) is int and 16<=w<=100000 and 16<=h<=100000,"invalid image dimensions (16..100000 px)")
    return w,h

def point(p,w,h):
    require(isinstance(p,list) and len(p)==2,"point outside original image pixel coordinates")
    x,y=finite(p[0],"pixel x"),finite(p[1],"pixel y")
    require(0<=x<=w-1 and 0<=y<=h-1,"point outside original image pixel coordinates")
    return [x,y]

def solve_linear(A,b):
    n=len(b);m=[list(row)+[b[i]] for i,row in enumerate(A)]
    for j in range(n):
        pivot=max(range(j,n),key=lambda i:abs(m[i][j]))
        if abs(m[pivot][j])<1e-11:raise ValueError("degenerate homography")
        m[pivot],m[j]=m[j],m[pivot];q=m[j][j]
        for k in range(j,n+1):m[j][k]/=q
        for i in range(n):
            if i!=j:
                q=m[i][j]
                for k in range(j,n+1):m[i][k]-=q*m[j][k]
    return [row[n] for row in m]

def invert3(m):
    a,b,c,d,e,f,g,h,i=m
    cof=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d]
    det=a*cof[0]+b*cof[3]+c*cof[6]
    if not math.isfinite(det) or abs(det)<1e-10:raise ValueError("singular homography")
    return [x/det for x in cof]

def project(m,p):
    x,y=p;z=m[6]*x+m[7]*y+m[8]
    if not math.isfinite(z) or abs(z)<1e-10:raise ValueError("point at projective infinity")
    out=[(m[0]*x+m[1]*y+m[2])/z,(m[3]*x+m[4]*y+m[5])/z]
    if not all(math.isfinite(v) for v in out):raise ValueError("nonfinite projective coordinate")
    return out

def rectifier(inputs):
    w,h=image_size(inputs["image_width_px"],inputs["image_height_px"]);quad=inputs["quad_px"]
    require(isinstance(quad,list) and len(quad)==4,"four ordered corners TL,TR,BR,BL required")
    quad=[point(p,w,h) for p in quad];xs=[p[0] for p in quad];ys=[p[1] for p in quad]
    cx=sum(xs)/4;cy=sum(ys)/4;scale=max(max(xs)-min(xs),max(ys)-min(ys))
    if scale<8:raise ValueError("front face too small")
    qn=[[(x-cx)/scale,(y-cy)/scale] for x,y in quad]
    for k in range(4):
        a,b,c=qn[k],qn[(k+1)%4],qn[(k+2)%4]
        cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])
        if cross<=1e-5 or math.hypot(b[0]-a[0],b[1]-a[1])*scale<8:
            raise ValueError("corners must form a sufficiently large, convex clockwise quadrilateral")
    corners=[[0,0],[1,0],[1,1],[0,1]];A=[];rhs=[]
    for (u,v),(x,y) in zip(corners,qn):
        A.extend([[u,v,1,0,0,0,-x*u,-x*v],[0,0,0,u,v,1,-y*u,-y*v]])
        rhs.extend([x,y])
    H=solve_linear(A,rhs)+[1];inv=invert3(H)
    if any(H[6]*u+H[7]*v+1<=1e-5 for u,v in corners):raise ValueError("unstable face crossing camera horizon")
    pixels=[scale*H[0]+cx*H[6],scale*H[1]+cx*H[7],scale*H[2]+cx,
            scale*H[3]+cy*H[6],scale*H[4]+cy*H[7],scale*H[5]+cy,H[6],H[7],1]
    error=max(math.hypot(*(lambda p,q:(p[0]-q[0],p[1]-q[1]))(project(pixels,corners[i]),quad[i])) for i in range(4))
    if error>1e-5*scale:raise ValueError("homography corner mapping failed")
    def to_unit(p):
        p=point(p,w,h);return project(inv,[(p[0]-cx)/scale,(p[1]-cy)/scale])
    return {"to_unit":to_unit,"matrix_px":pixels,"corner_error_px":error,"width":w,"height":h,"quad":quad}

def rectify_plane(inputs):
    r=rectifier(inputs);points=inputs["points_px"]
    require(isinstance(points,list) and len(points)<=1024,"points_px must be an array of at most 1024 points")
    return {"rectified_uv":[r["to_unit"](p) for p in points],"unit_to_image_matrix":r["matrix_px"],
            "corner_mapping_error_px":r["corner_error_px"],"authority":"PROJECTIVE_COORDINATES_ONLY",
            "note":"Maps an annotated plane to unit coordinates. Four-corner residual is a numerical check, not measurement accuracy. No metric aspect or physical scale is implied."}

def camera_columns(H,camera):
    fx,fy,cx,cy=(camera[k] for k in ("fx","fy","cx","cy"))
    u=[(H[0]-cx*H[6])/fx,(H[3]-cy*H[6])/fy,H[6]]
    v=[(H[1]-cx*H[7])/fx,(H[4]-cy*H[7])/fy,H[7]]
    nu,nv=math.hypot(*u),math.hypot(*v)
    if nu<=1e-10 or nv<=1e-10 or not math.isfinite(nu/nv):raise ValueError("degenerate calibrated axes")
    a=[x/nu for x in u];b=[x/nv for x in v]
    return {"aspect":nu/nv,"u":a,"v":b,"axis_dot":sum(x*y for x,y in zip(a,b))}

def fit_metric_aspect(quad,rect,camera,w,h):
    if not camera or camera.get("mode")=="unknown":
        return {"method":"NONE","aspect":None,"reason":"Ordinary perspective view: unknown metric aspect."}
    if camera.get("mode") not in ("front_parallel","calibrated") or not isinstance(camera.get("reference"),str) or not camera["reference"].strip() or len(camera["reference"])>1000:
        raise ValueError("camera mode requires explicit evidence reference")
    if camera["mode"]=="calibrated":
        require(camera.get("undistorted") is True and all(type(camera.get(k)) in (int,float) and math.isfinite(camera[k]) for k in ("fx","fy","cx","cy"))
                and 0<camera["fx"]<=1e7 and 0<camera["fy"]<=1e7 and abs(camera["cx"])<=10*w and abs(camera["cy"])<=10*h,
                "calibrated mode requires undistorted pixel coordinates and valid zero-skew intrinsics")
        m=camera_columns(rect["matrix_px"],camera)
        if abs(m["axis_dot"])>.05:
            return {"method":"REJECTED_CALIBRATION_FIT","aspect":None,"orthogonality_residual":abs(m["axis_dot"]),
                    "reason":"Calibrated face axes are not sufficiently orthogonal for a rectangular front."}
        return {"method":"CALIBRATED_RECTANGLE","aspect":m["aspect"],"orthogonality_residual":abs(m["axis_dot"]),
                "axes":{"u":m["u"],"v":m["v"]},"authority":"ESTIMATED","reference":camera["reference"]}
    if camera.get("square_pixels") is not True or camera.get("undistorted") is not True:
        raise ValueError("front_parallel mode requires explicitly confirmed square pixels and negligible/corrected distortion")
    edges=[[quad[(i+1)%4][0]-p[0],quad[(i+1)%4][1]-p[1]] for i,p in enumerate(quad)]
    lens=[math.hypot(*e) for e in edges];units=[[x/lens[i] for x in e] for i,e in enumerate(edges)]
    dot=lambda a,b:a[0]*b[0]+a[1]*b[1]
    lr=max(abs(lens[0]-lens[2])/max(lens[0],lens[2]),abs(lens[1]-lens[3])/max(lens[1],lens[3]))
    ar=max([abs(dot(a,units[(i+1)%4])) for i,a in enumerate(units)]+[
        abs(units[0][0]+units[2][0]),abs(units[0][1]+units[2][1]),abs(units[1][0]+units[3][0]),abs(units[1][1]+units[3][1])])
    if lr>.025 or ar>.04:
        return {"method":"REJECTED_FRONT_PARALLEL_FIT","aspect":None,"length_residual":lr,"angle_residual":ar,
                "reason":"Annotated face does not fit the asserted front-parallel view."}
    return {"method":"ASSERTED_FRONT_PARALLEL","aspect":(lens[0]+lens[2])/(lens[1]+lens[3]),
            "length_residual":lr,"angle_residual":ar,"authority":"ESTIMATED","reference":camera["reference"]}
