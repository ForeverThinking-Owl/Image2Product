"""Fixed nominal drilled-panel and cylindrical-dowel STEP worker; no CAM or release."""
import hashlib
import json
import math
import re
import sys
from pathlib import Path

import cadquery as cq
import OCP
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepBndLib import BRepBndLib
from OCP.Bnd import Bnd_Box
from OCP.IFSelect import IFSelect_RetDone
from OCP.Interface import Interface_CheckStatus
from OCP.STEPControl import STEPControl_Reader
from OCP.TColStd import TColStd_SequenceOfAsciiString
from OCP.TopAbs import TopAbs_COMPOUND, TopAbs_SOLID, TopAbs_VERTEX, TopAbs_EDGE, TopAbs_FACE
from OCP.TopoDS import TopoDS_Iterator

VERSIONS = {'cadquery': '2.8.0', 'ocp': '7.9.3.1'}
AXES = 'xyz'
EPS = 1e-5
MAX_CONNECTORS = 64
MAX_FILE = 16 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def runtime():
    actual = {'cadquery': cq.__version__, 'ocp': OCP.__version__}
    require(actual == VERSIONS, 'machined STEP requires reviewed CAD runtime')
    return actual


def xyz(row):
    values = tuple(float(row[k]) for k in AXES)
    require(all(math.isfinite(x) and abs(x) <= 200000 for x in values), 'invalid CAD coordinate')
    return values


def direction(row):
    d = xyz(row)
    require(sum(abs(x) for x in d) == 1 and all(x in (-1, 0, 1) for x in d), 'invalid axial direction')
    return d


def dimension(value):
    v = float(value)
    require(math.isfinite(v) and .1 <= v <= 100000, 'feature outside machined STEP resolution/range')
    return v


def add(a, b, scale=1):
    return tuple(x + scale*y for x, y in zip(a, b))


def near(a, b, eps=EPS):
    return math.isfinite(a) and math.isfinite(b) and abs(a-b) <= eps


def vector(a, b, eps=EPS):
    return len(a) == len(b) and all(near(x,y,eps) for x,y in zip(a,b))


def bounds(shape):
    box = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape.wrapped, box, False, False)
    values = tuple(box.Get())
    require(all(math.isfinite(x) for x in values), 'nonfinite STEP bounds')
    return values


def volume(shape):
    value = sum(s.Volume() for s in shape.Solids())
    require(math.isfinite(value) and value >= 0, 'invalid solid volume')
    return value


def solid(shape):
    solids = shape.Solids()
    require(len(solids) == 1 and solids[0].isValid(), 'expected one valid solid')
    s = solids[0]
    shells = s.Shells()
    require(len(shells) == 1 and BRep_Tool.IsClosed_s(shells[0].wrapped), 'solid shell not closed')
    require(all(BRep_Tool.MaxTolerance_s(s.wrapped, k) <= EPS for k in (TopAbs_VERTEX, TopAbs_EDGE, TopAbs_FACE)), 'B-Rep tolerance exceeds check limit')
    require(volume(s) > 0, 'nonpositive solid volume')
    return s


def cylinder(entry, inward, diameter, depth):
    r = dimension(diameter)/2
    h = dimension(depth)
    shape = cq.Solid.makeCylinder(r, h, cq.Vector(*entry), cq.Vector(*inward))
    return {'entry': entry, 'direction': inward, 'radius': r, 'depth': h, 'shape': shape,
            'bounds': bounds(shape), 'volume': math.pi*r*r*h}


def expected(ir):
    model = ir['nominal_geometry']; joint = ir['joinery_model']
    require(model['profile_id'] == 'frameless_open_equal_shelves' and joint['schema_version'] == 'i2p-cabinet-joinery/1.0' and
            joint['status'] == 'NOMINAL_CONNECTIONS_COMPLETE' and joint['production_release'] == 'NONE', 'complete reviewed nominal joinery required')
    parts = model['parts']; connectors = joint['connectors']; holes = joint['holes']
    require(4 <= len(parts) <= 55 and 1 <= len(connectors) <= MAX_CONNECTORS and len(holes) == 2*len(connectors) and
            joint['connector_count'] == len(connectors) and joint['hole_count'] == len(holes), 'machined STEP inventory outside supported range')
    panels = {}; pins = []; hole_map = {}; seen = set()
    for p in parts:
        pid = p['id']
        require(isinstance(pid,str) and re.fullmatch(r'[A-Za-z0-9_-]{1,60}',pid) and pid not in panels, 'invalid panel identity')
        origin = xyz(p['origin_mm']); size = xyz(p['size_mm'])
        require(all(.1 <= v <= 100000 for v in size), 'panel outside machined STEP resolution/range')
        box = cq.Solid.makeBox(*size,cq.Vector(*origin))
        panels[pid] = {'id':pid,'path':'parts/'+pid+'.step','box':box,'bounds':bounds(box),'volume':math.prod(size),'holes':[]}
    for h in holes:
        ident = h['hole_id']; pid=h['part_id']; entry=xyz(h['entry_mm']); d=direction(h['direction'])
        require(pid in panels and ident not in hole_map and h['kind']=='BLIND_CYLINDRICAL', 'invalid hole identity')
        bore=cylinder(entry,d,h['diameter_mm'],h['depth_mm'])
        require(vector(add(entry,d,bore['depth']),xyz(h['end_mm'])), 'hole endpoint mismatch')
        # Check the finite cylinder is inside the blank and opens on its stated face.
        panel=panels[pid]; bb=panel['bounds']; axis=next(i for i,x in enumerate(d) if x)
        require(near(entry[axis],bb[axis if d[axis]>0 else axis+3]) and all(
            bore['bounds'][i]>=bb[i]-EPS and bore['bounds'][i+3]<=bb[i+3]+EPS for i in range(3)), 'hole outside nominal blank')
        bore.update(id=ident,part_id=pid,connector_id=h['connector_id'])
        panel['holes'].append(bore); hole_map[ident]=bore
    for i,c in enumerate(connectors,1):
        ids=c['hole_ids']; ident=c['connector_id']; pair=c['part_ids']
        require(ident not in seen and len(ids)==2 and ids[0]!=ids[1] and len(pair)==2 and pair[0]!=pair[1] and all(h in hole_map for h in ids), 'invalid connector identity')
        a,b=(hole_map[h] for h in ids)
        require([a['part_id'],b['part_id']]==pair and a['connector_id']==b['connector_id']==ident and
                vector(a['entry'],b['entry']) and a['direction']==tuple(-v for v in b['direction']) and
                vector(a['entry'],xyz(c['interface_center_mm'])) and c['axis']==AXES[next(k for k,v in enumerate(a['direction']) if v)], 'connector/hole axis mismatch')
        radius=dimension(c['diameter_mm'])/2; length=dimension(c['length_mm'])
        ea,eb=(dimension(c['embed_mm'][p]) for p in pair)
        require(near(ea+eb,length) and ea<a['depth'] and eb<b['depth'] and near(radius,a['radius']) and near(radius,b['radius']), 'connector embedding mismatch')
        pin=cylinder(add(a['entry'],a['direction'],ea),b['direction'],2*radius,length)
        pin.update(id=ident,path=f'connectors/pin-{i:03d}.step',part_ids=pair,holes=[a,b])
        pins.append(pin); seen.add(ident)
    require(len(seen)==len(connectors) and {h['id'] for p in pins for h in p['holes']}==set(hole_map), 'unallocated hole')
    return list(panels.values()),pins


def read_step(file, maximum):
    with file.open('rb') as stream:
        raw = stream.read(MAX_FILE + 1)
    require(0 < len(raw) <= MAX_FILE and raw.strip().startswith(b'ISO-10303-21;') and raw.strip().endswith(b'END-ISO-10303-21;'), 'invalid STEP framing or size')
    raw.decode('ascii')
    require(not re.search(rb"\b(?:(?:REFERENCE|ANCHOR|SIGNATURE)\s*;|EXTERNAL[A-Z0-9_]*\s*\(|(?:APPLIED_)?DOCUMENT_[A-Z0-9_]*\s*\()",raw,re.I), 'unsupported STEP external reference')
    reader=STEPControl_Reader()
    require(reader.ReadFile(str(file))==IFSelect_RetDone and reader.Model().NbEntities()<=300000 and 1<=reader.NbRootsForTransfer()<=maximum, 'STEP read/root/entity check failed')
    lengths,angles,solid_angles=(TColStd_SequenceOfAsciiString() for _ in range(3))
    reader.FileUnits(lengths,angles,solid_angles)
    require(lengths.Length()>0 and all(lengths.Value(i).ToCString().lower()=='millimetre' for i in range(1,lengths.Length()+1)), 'STEP unit mismatch')
    reader.SetSystemLengthUnit(1.0)
    require(reader.WS().ModelCheckList(True).Status()!=Interface_CheckStatus.Interface_CheckFail and
            reader.TransferRoots()==reader.NbRootsForTransfer() and reader.NbShapes()>0 and
            reader.WS().TransferReader().LastCheckList().Status()!=Interface_CheckStatus.Interface_CheckFail, 'STEP transfer failed')
    pending=[reader.OneShape()]; result=[]; count=0
    while pending:
        item=pending.pop();count+=1
        require(count<=1024 and not item.IsNull(), 'invalid STEP structure')
        if item.ShapeType()==TopAbs_SOLID:
            result.append(solid(cq.Shape.cast(item)))
            require(len(result)<=maximum, 'too many STEP solids')
        else:
            require(item.ShapeType()==TopAbs_COMPOUND, 'non-solid STEP member')
            iterator=TopoDS_Iterator(item);require(iterator.More(),'empty STEP compound')
            while iterator.More():
                pending.append(iterator.Value());require(len(pending)<=1024,'STEP structure too large');iterator.Next()
    with file.open('rb') as stream:
        require(stream.read(MAX_FILE + 1)==raw, 'STEP changed during readback')
    return result,hashlib.sha256(raw).hexdigest()


def check_wall(face, feature):
    surf=BRepAdaptor_Surface(face.wrapped).Cylinder(); axis=surf.Axis(); d=axis.Direction().Coord(); o=axis.Location().Coord()
    expected=feature['direction']; k=next(i for i,v in enumerate(expected) if v)
    return (near(surf.Radius(),feature['radius']) and near(abs(d[k]),1,1e-8) and
            all(abs(d[j])<=1e-8 and near(o[j],feature['entry'][j]) for j in range(3) if j!=k) and
            vector(bounds(face),feature['bounds']) and near(face.Area(),2*math.pi*feature['radius']*feature['depth'],max(1e-6,1e-8*face.Area())))


def match_walls(shape, features, plane_count):
    faces=shape.Faces(); walls=[f for f in faces if f.geomType()=='CYLINDER']
    require(len(faces)==plane_count+len(features) and len(walls)==len(features) and sum(f.geomType()=='PLANE' for f in faces)==plane_count, 'unexpected STEP face inventory')
    for feature in features:
        matches=[i for i,f in enumerate(walls) if check_wall(f,feature)]
        require(len(matches)==1,'missing, misplaced or ambiguous cylindrical wall: '+feature['id'])
        walls.pop(matches[0])


def verify_panel(shape,panel):
    s=solid(shape); holes=panel['holes']; nominal=panel['volume']; removed=math.fsum(h['volume'] for h in holes); target=nominal-removed
    require(target>0 and vector(bounds(s),panel['bounds']),'drilled panel envelope mismatch: '+panel['id'])
    tol=max(1e-6,1e-10*nominal)
    if holes: tol=min(tol,1e-3*min(h['volume'] for h in holes))
    measured=volume(s)
    require(near(measured,target,tol) and near(volume(s.intersect(panel['box'])),measured,tol),'drilled panel retained/outside volume mismatch: '+panel['id'])
    match_walls(s,holes,6+len(holes))
    for h in holes:
        require(volume(s.intersect(h['shape']))<=min(tol,max(1e-8,1e-8*h['volume'])),'blind-hole void blocked: '+h['id'])
    return {'id':panel['id'],'hole_ids':[h['id'] for h in holes],'bounds_mm':list(bounds(s)),'volume_mm3':measured,'nominal_removed_mm3':removed}


def verify_pin(shape,pin):
    s=solid(shape); measured=volume(s); tol=max(1e-8,1e-8*pin['volume'])
    require(vector(bounds(s),pin['bounds']) and near(measured,pin['volume'],tol) and near(volume(s.intersect(pin['shape'])),measured,tol),'dowel cylinder mismatch: '+pin['id'])
    match_walls(s,[pin],2)
    return {'id':pin['id'],'bounds_mm':list(bounds(s)),'volume_mm3':measured}


def generate(folder,panels,pins):
    folder.mkdir();(folder/'parts').mkdir();(folder/'connectors').mkdir();shapes=[]
    for p in panels:
        shape=p['box'].cut(*(h['shape'] for h in p['holes'])).clean() if p['holes'] else p['box']
        shape=solid(shape);cq.exporters.export(shape,str(folder/p['path']));shapes.append(shape)
    for p in pins:
        shape=solid(p['shape']);cq.exporters.export(shape,str(folder/p['path']));shapes.append(shape)
    cq.exporters.export(cq.Compound.makeCompound(shapes),str(folder/'assembly.step'))


def verify(folder,panels,pins,revision):
    specs=[(p,verify_panel) for p in panels]+[(p,verify_pin) for p in pins]; rows=[]
    for p,check in specs:
        shapes,digest=read_step(folder/p['path'],1);require(len(shapes)==1,'individual STEP solid count mismatch')
        rows.append({**check(shapes[0],p),'path':p['path'],'sha256':digest})
    actual,digest=read_step(folder/'assembly.step',len(specs));require(len(actual)==len(specs),'machined assembly solid count mismatch')
    remaining=[(s,bounds(s)) for s in actual]; placed=[]
    for p,check in specs:
        matches=[i for i,(_,b) in enumerate(remaining) if vector(b,p['bounds'])]
        require(len(matches)==1,'missing, misplaced or ambiguous assembly member: '+p['id'])
        s,bb=remaining.pop(matches[0]);check(s,p);placed.append((p['id'],s,bb,volume(s)))
    require(not remaining,'extra assembly solid')
    # Check actual assembly interference independently of the analytic hole model.
    # Face/edge contact is intentional; only positive-volume overlap is rejected.
    checked=0;max_overlap=0.0
    for i,(aid,a,ab,av) in enumerate(placed):
        for bid,b,bb,bv in placed[i+1:]:
            if not all(min(ab[k+3],bb[k+3])-max(ab[k],bb[k])>EPS for k in range(3)):
                continue
            checked+=1; overlap=volume(a.intersect(b))
            max_overlap=max(max_overlap,overlap)
            require(overlap<=min(1e-5,max(1e-8,1e-10*min(av,bv))), 'assembly solid interference: '+aid+' / '+bid)
    return {'ok':True,'runtime':runtime(),'revision_sha256':revision,'units':'mm','coordinate_system':'x right, y front to back, z up; mm',
            'assembly_sha256':digest,'assembly_solids':len(actual),'panel_count':len(panels),'connector_count':len(pins),
            'hole_count':sum(len(p['holes']) for p in panels),'members':rows,
            'assembly_interference':{'status':'PASS','positive_bounds_overlap_pairs':checked,'max_common_volume_mm3':max_overlap},'production_release':'NONE'}


def main():
    runtime()
    if sys.argv[1:]==['--probe']:
        result={'ok':True,'runtime':runtime()}
    else:
        require(sys.argv[1:] in (['--generate'],['--verify']), 'unsupported machined STEP operation')
        request=json.loads(Path('request.json').read_text(encoding='utf-8')); revision=request['revision_sha256']
        require(re.fullmatch(r'[a-f0-9]{64}',revision),'invalid revision digest')
        panels,pins=expected(request['product_ir']);folder=Path('machined')
        if sys.argv[1:]==['--generate']:
            generate(folder,panels,pins);result={'ok':True,'runtime':runtime()}
        else: result=verify(folder,panels,pins,revision)
    print(json.dumps(result,ensure_ascii=True,allow_nan=False,separators=(',',':')))


if __name__=='__main__':
    try: main()
    except Exception as error:
        print(json.dumps({'ok':False,'error':str(error)[:500]},ensure_ascii=True))
