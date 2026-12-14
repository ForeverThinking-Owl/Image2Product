"""Bounded static GLB and binary STL subsets for nominal cabinet verification.

No external resources, decompression, arbitrary extensions or executable content.
"""
import json
import math
import struct

from .contracts import require
from .mesh_geometry import MAX_TRIANGLES, cross, sub, dot

MAX_BYTES=2*1024*1024


def stl_triangles(raw):
    require(84<=len(raw)<=MAX_BYTES,"invalid binary STL size")
    count=struct.unpack_from('<I',raw,80)[0]
    require(0<count<=MAX_TRIANGLES and len(raw)==84+50*count,"invalid STL framing or triangle count")
    out=[]
    for i in range(count):
        row=struct.unpack_from('<12fH',raw,84+50*i)
        require(all(math.isfinite(x) for x in row[:12]) and row[12]==0,"invalid STL facet or attribute")
        triangle=tuple(tuple(row[j:j+3]) for j in (3,6,9))
        # A zero STL normal is permitted; otherwise the declared normal must agree with winding.
        geometric=cross(sub(triangle[1],triangle[0]),sub(triangle[2],triangle[0]))
        require(not any(row[:3]) or dot(row[:3],geometric)>0,"STL facet normal contradicts winding")
        out.append(triangle)
    return out


def fields(obj, allowed, required=()):
    require(isinstance(obj,dict) and set(required)<=set(obj)<=set(allowed.split()),"unsupported GLB object fields")
    for k in ("name","generator","copyright"):
        if k in obj: require(isinstance(obj[k],str) and len(obj[k])<=1024,"invalid GLB metadata")


def array(value, maximum, minimum=1):
    require(isinstance(value,list) and minimum<=len(value)<=maximum,"invalid GLB array size")
    return value


def integer(x, lo, hi):
    require(type(x) is int and lo<=x<=hi,"invalid GLB integer")
    return x


def number(x):
    require(type(x) in (float,int) and math.isfinite(x) and abs(x)<=1e12,"invalid GLB number")
    return x


def vector(value,n):
    return tuple(number(x) for x in array(value,n,n))


def unique(pairs):
    result={}
    for k,v in pairs:
        require(k not in result,"duplicate GLB JSON field"); result[k]=v
    return result


def identity():
    return ((1,0,0,0),(0,1,0,0),(0,0,1,0),(0,0,0,1))


def multiply(a,b):
    return tuple(tuple(number(math.fsum(a[i][k]*b[k][j] for k in range(4))) for j in range(4)) for i in range(4))


def transform(node):
    if 'matrix' in node:
        require(not {'translation','rotation','scale'}&set(node),"mixed GLB matrix/TRS")
        v=vector(node['matrix'],16); m=tuple(tuple(v[j*4+i] for j in range(4)) for i in range(4))
    else:
        x,y,z,w=vector(node.get('rotation',[0,0,0,1]),4)
        require(abs(x*x+y*y+z*z+w*w-1)<=1e-6,"invalid GLB quaternion")
        s=vector(node.get('scale',[1,1,1]),3); t=vector(node.get('translation',[0,0,0]),3)
        require(min(s)>0,"nonpositive GLB scale")
        r=((1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)),(2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)),(2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)))
        m=tuple(tuple(r[i][j]*s[j] for j in range(3))+(t[i],) for i in range(3))+((0,0,0,1),)
    require(m[3]==(0,0,0,1) and dot(m[0][:3],cross(m[1][:3],m[2][:3]))>0,"non-affine or reflected GLB node transform")
    return m


def parse_glb(raw, *, max_bytes=MAX_BYTES):
    require(28<=len(raw)<=max_bytes and struct.unpack_from('<4sII',raw)==(b'glTF',2,len(raw)),"invalid GLB header")
    n,kind=struct.unpack_from('<I4s',raw,12)
    require(kind==b'JSON' and 0<n<=512*1024 and n%4==0 and 28+n<=len(raw),"invalid GLB JSON chunk")
    size,kind=struct.unpack_from('<I4s',raw,20+n)
    require(kind==b'BIN\0' and size%4==0 and 28+n+size==len(raw),"invalid GLB binary chunk")
    doc=json.loads(raw[20:20+n].decode('utf-8'),object_pairs_hook=unique,parse_constant=lambda x: number(float(x)))
    return doc,raw[28+n:]


def glb_panels(raw, *, max_meshes=55, max_bytes=MAX_BYTES, max_triangles=MAX_TRIANGLES):
    """Keep external intake limits by default. Local curved CAD uses a separate budget."""
    doc,bin_data=parse_glb(raw, max_bytes=max_bytes)
    fields(doc,'asset scene scenes nodes meshes accessors bufferViews buffers materials',('asset','scenes','nodes','meshes','accessors','bufferViews','buffers'))
    fields(doc['asset'],'version generator copyright minVersion',('version',))
    require(doc['asset']['version']=='2.0' and doc['asset'].get('minVersion','2.0')=='2.0',"unsupported glTF version")
    buffers=array(doc['buffers'],1,1); fields(buffers[0],'byteLength',('byteLength',))
    length=integer(buffers[0]['byteLength'],1,len(bin_data)); require(len(bin_data)-length<=3 and not any(bin_data[length:]),"invalid GLB buffer padding")
    views=array(doc['bufferViews'],8192); accessors=array(doc['accessors'],8192)
    for v in views:
        fields(v,'buffer byteOffset byteLength byteStride target name',('buffer','byteLength'))
        integer(v['buffer'],0,0); off=integer(v.get('byteOffset',0),0,length); size=integer(v['byteLength'],1,length-off)
        if 'byteStride' in v: require(integer(v['byteStride'],4,252)%4==0,"invalid GLB stride")
        if 'target' in v: require(v['target'] in (34962,34963),"invalid GLB buffer target")
    used_accessors=set(); used_views=set(); cache={}
    def read_accessor(index,position=False,normal=False):
        index=integer(index,0,len(accessors)-1); key=(index,position,normal)
        if key in cache: return cache[key]
        a=accessors[index]; fields(a,'bufferView byteOffset componentType count type min max name',('bufferView','componentType','count','type'))
        j=integer(a['bufferView'],0,len(views)-1); view=views[j]; used_accessors.add(index); used_views.add(j)
        count=integer(a['count'],1,max_triangles*3); component=a['componentType']
        if position or normal:
            require(component==5126 and a['type']=='VEC3' and view.get('target',34962)==34962,"unsupported GLB vertex accessor"); fmt='<3f'
        else:
            require(type(component) is int and component in (5121,5123,5125) and a['type']=='SCALAR' and view.get('target',34963)==34963 and 'byteStride' not in view,"unsupported GLB index accessor"); fmt={5121:'<B',5123:'<H',5125:'<I'}[component]
        width=struct.calcsize(fmt); stride=view.get('byteStride',width); off=integer(a.get('byteOffset',0),0,view['byteLength']); begin=view.get('byteOffset',0)+off
        require(stride>=width and off+(count-1)*stride+width<=view['byteLength'] and begin%(4 if position or normal else width)==0,"GLB accessor outside/alignment of buffer view")
        data=[tuple(number(x) for x in struct.unpack_from(fmt,bin_data,begin+i*stride)) for i in range(count)]
        if position: require('min' in a and 'max' in a,"GLB position bounds missing")
        for k,fn in (('min',min),('max',max)):
            if k in a:
                claimed=vector(a[k],len(data[0])); actual=[fn(row[i] for row in data) for i in range(len(data[0]))]
                require(all(abs(x-y)<=max(1e-8,abs(y)*2e-7) for x,y in zip(claimed,actual)),"GLB accessor bounds mismatch")
        if normal: require(all(abs(sum(x*x for x in p)-1)<=1e-4 for p in data),"invalid GLB normals")
        cache[key]=data; return data
    materials=array(doc.get('materials',[]),512,0)
    for m in materials:
        fields(m,'name pbrMetallicRoughness doubleSided alphaMode alphaCutoff emissiveFactor')
        require(m.get('alphaMode','OPAQUE')=='OPAQUE' and 'alphaCutoff' not in m,"only opaque GLB materials supported")
        require(type(m.get('doubleSided',False)) is bool,"invalid GLB material flag")
        pbr=m.get('pbrMetallicRoughness',{}); fields(pbr,'baseColorFactor metallicFactor roughnessFactor')
        color=vector(pbr.get('baseColorFactor',[1,1,1,1]),4)
        require(all(0<=x<=1 for x in color) and color[3]==1 and all(0<=number(pbr.get(k,1))<=1 for k in ('metallicFactor','roughnessFactor')),"invalid GLB opaque color/material")
        require(all(0<=x<=1 for x in vector(m.get('emissiveFactor',[0,0,0]),3)),"invalid GLB emissive factor")
    meshes=array(doc['meshes'],max_meshes); nodes=array(doc['nodes'],512); scenes=array(doc['scenes'],1,1)
    integer(doc.get('scene',0),0,0); fields(scenes[0],'name nodes',('nodes',))
    roots=array(scenes[0]['nodes'],512); seen=set(); used_meshes=set(); groups=[]; total=0
    pending=[(i,identity(),0) for i in roots]
    while pending:
        index,parent,depth=pending.pop(); index=integer(index,0,len(nodes)-1)
        require(depth<=32 and index not in seen,"GLB scene cycle, shared node or excessive depth"); seen.add(index)
        node=nodes[index]; fields(node,'name children mesh matrix translation rotation scale'); world=multiply(parent,transform(node))
        if 'children' in node: pending.extend((i,world,depth+1) for i in array(node['children'],512,0))
        if 'mesh' not in node: continue
        j=integer(node['mesh'],0,len(meshes)-1); used_meshes.add(j); mesh=meshes[j]; fields(mesh,'name primitives',('primitives',)); triangles=[]
        for p in array(mesh['primitives'],max_triangles):
            fields(p,'attributes indices material mode',('attributes','indices')); require(p.get('mode',4)==4,"only GLB triangle primitives supported")
            attr=p['attributes']; fields(attr,'POSITION NORMAL',('POSITION',)); positions=read_accessor(attr['POSITION'],position=True)
            if 'NORMAL' in attr: require(len(read_accessor(attr['NORMAL'],normal=True))==len(positions),"GLB normal count mismatch")
            if 'material' in p: integer(p['material'],0,len(materials)-1)
            indices=[v[0] for v in read_accessor(p['indices'])]; require(len(indices)%3==0 and set(indices)==set(range(len(positions))),"GLB invalid or unused vertex indices")
            total+=len(indices)//3; require(total<=max_triangles,"GLB triangle limit exceeded")
            verts=[]
            for pos in positions:
                x,y,z=[number(math.fsum(world[i][k]*(*pos,1)[k] for k in range(4))) for i in range(3)]
                verts.append((1000*x,-1000*z,1000*y))  # glTF +Y up, +Z front, metres -> cabinet mm
            triangles.extend(tuple(verts[k] for k in indices[i:i+3]) for i in range(0,len(indices),3))
        groups.append(triangles); require(len(groups)<=max_meshes,"too many GLB mesh instances")
    require(len(seen)==len(nodes) and len(used_meshes)==len(meshes) and len(used_accessors)==len(accessors) and len(used_views)==len(views),"unreferenced GLB scene or buffer objects")
    return groups
