"""Fixed rectangular cabinet adapter. Accepts data, never generated Python."""
import csv
import html
import json
import math
import sys
from pathlib import Path


def emit(data):
    print(json.dumps(data, ensure_ascii=True, allow_nan=False))


def display_number(value):
    """Human-readable engineering number, without quantizing machine geometry."""
    value = float(value)
    if not math.isfinite(value):
        raise ValueError("nonfinite display value")
    if value == 0:
        return "0"
    fixed = f"{value:.8f}".rstrip("0").rstrip(".")
    if abs(value) >= 1e21 or fixed in ("0", "-0"):
        mantissa, exponent = f"{value:.8e}".split("e")
        return mantissa.rstrip("0").rstrip(".") + "e" + str(int(exponent))
    return fixed


def near(a, b):
    return math.isclose(float(a), float(b), rel_tol=2e-6, abs_tol=1e-5)


def main():
    import cadquery as cq
    import trimesh
    version = str(cq.__version__)
    if sys.argv[1:] == ['--probe']:
        emit({'ok': True, 'version': version, 'mesh_validator': str(trimesh.__version__)})
        return
    if len(sys.argv) != 2:
        raise ValueError('expected request.json')
    req = Path(sys.argv[1]).resolve()
    if req.name != 'request.json':
        raise ValueError('invalid request filename')
    data = json.loads(req.read_text(encoding='utf-8'))
    root = req.parent.parent if req.parent.name == 'inputs' else req.parent
    ir = data['product_ir']
    model = ir['nominal_geometry']
    revision = data['revision_sha256']
    scale = data['print_scale']
    if not isinstance(scale, (float, int)) or not math.isfinite(scale) or not 0.01 <= scale <= 1:
        raise ValueError('print scale outside 0.01..1')
    if model['profile_id'] != 'frameless_open_equal_shelves' or not 4 <= len(model['parts']) <= 55:
        raise ValueError('unsupported cabinet profile')
    W, D, H = [model['nominal_inputs'][k] for k in ('width_mm', 'depth_mm', 'height_mm')]
    expected_volume = model['derived']['solid_volume_mm3']
    expected = [W, D, H]
    def stats(shape):
        solids = shape.Solids()
        b = shape.BoundingBox()
        return {'solids': len(solids), 'valid': all(s.isValid() for s in solids),
                'bbox_mm': [b.xlen, b.ylen, b.zlen], 'min_mm': [b.xmin, b.ymin, b.zmin],
                'volume_mm3': sum(s.Volume() for s in solids)}
    def verify(s, size, origin, volume, count):
        if not s['valid'] or s['solids'] != count or not near(s['volume_mm3'], volume) or not all(near(a,b) for a,b in zip(s['bbox_mm'],size)) or not all(near(a,b) for a,b in zip(s['min_mm'],origin)):
            raise ValueError('B-Rep mismatch: '+str(s))
    def write_json(p, value):
        with p.open('x', encoding='utf-8') as f:
            json.dump(value, f, indent=2, ensure_ascii=True, allow_nan=False)
            f.write('\n')
    web, printing, engineering = [root / n for n in ('web','print','engineering')]
    for p in (web,printing,engineering): p.mkdir()
    parts_dir = engineering / 'parts'
    parts_dir.mkdir()
    assembly = cq.Assembly(name='cabinet')
    appearance = cq.Assembly(name='cabinet')
    shapes, panel_report = [], []
    for p in model['parts']:
        pid = p['id']
        if not pid or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_' for c in pid):
            raise ValueError('unsafe part id')
        size = [p['size_mm'][a] for a in 'xyz']
        origin = [p['origin_mm'][a] for a in 'xyz']
        if not all(math.isfinite(v) and 0 < v <= 100000 for v in size) or not all(math.isfinite(v) and 0 <= v <= 100000 for v in origin):
            raise ValueError('invalid part extent')
        shape = cq.Solid.makeBox(*size, cq.Vector(*origin))
        verify(stats(shape), size, origin, p['volume_mm3'], 1)
        shapes.append(shape)
        color = cq.Color(0.68, 0.50, 0.31) if p['role'] != 'applied_back' else cq.Color(0.55, 0.40, 0.24)
        assembly.add(shape, name=pid, color=color)
        # glTF uses metres; CadQuery does not implicitly change model scale.
        appearance.add(shape.scale(0.001), name=pid, color=color)
        uv = p['finished_panel_mm']
        local_size = [uv['u'], uv['v'], uv['thickness']]
        local = cq.Solid.makeBox(*local_size)
        target = parts_dir / (pid+'.step')
        cq.exporters.export(local, str(target))
        measured = stats(cq.importers.importStep(str(target)).val())
        verify(measured, local_size, [0,0,0], p['volume_mm3'], 1)
        panel_report.append({'part_id':pid, 'local_step':str(target.relative_to(root)).replace('\\','/'), 'roundtrip':measured})
    assembly.export(str(engineering/'assembly.step'))
    after = stats(cq.importers.importStep(str(engineering/'assembly.step')).val())
    verify(after, expected, [0,0,0], expected_volume, len(shapes))
    appearance.export(str(web/'model.glb'))
    scene = trimesh.load(str(web/'model.glb'), force='scene')
    ext = list(scene.bounds[1]-scene.bounds[0])
    if not all(near(a,b) for a,b in zip(ext,[W*.001,H*.001,D*.001])):
        raise ValueError('GLB appearance extent mismatch')
    fused = shapes[0].fuse(*shapes[1:]).clean()
    verify(stats(fused), expected, [0,0,0], expected_volume, 1)
    fused.scale(scale).exportStl(str(printing/'prototype.stl'), tolerance=0.001, angularTolerance=0.1, relative=False)
    mesh = trimesh.load(str(printing/'prototype.stl'), force='mesh')
    if not mesh.is_watertight or not mesh.is_winding_consistent or mesh.volume <= 0 or len(mesh.split(only_watertight=False)) != 1 or not all(near(a,b) for a,b in zip(mesh.extents,[v*scale for v in expected])) or not near(mesh.volume, expected_volume*scale**3):
        raise ValueError('STL digital mesh check failed')
    print_record = {'revision_sha256':revision,'purpose':'shape prototype only','scale':scale,'units':'mm','bbox_mm':[float(v) for v in mesh.extents],'volume_mm3':float(mesh.volume),'watertight':True,'winding_consistent':True,'connected_components':1,'nominal_min_panel_mm':min(p['finished_panel_mm']['thickness'] for p in model['parts'])*scale,'device_fit':'NOT_CHECKED','production_release':'NONE'}
    write_json(printing/'prototype.json',print_record)
    with (engineering/'panel-schedule.csv').open('x', encoding='utf-8-sig', newline='') as f:
        w=csv.writer(f)
        w.writerow(['part_id','role','finished_u_mm','finished_v_mm','thickness_mm','quantity','material_grade','status'])
        for p in model['parts']:
            uv=p['finished_panel_mm'];w.writerow([p['id'],p['role'],uv['u'],uv['v'],uv['thickness'],1,'UNSPECIFIED','NOMINAL_NOT_CUT_LIST'])
    # Mathematical projection of nominal rectangles. It is not a hidden-line drawing.
    svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 930" width="1200" height="930">','<rect width="1200" height="930" fill="white"/>','<g font-family="sans-serif" font-size="16" fill="#172733">','<text x="40" y="38" font-size="24" font-weight="bold">CABINET / NOMINAL ENGINEERING DRAFT</text>','<text x="40" y="65">All dimensions in mm | revision '+html.escape(revision[:16])+' | not for production</text>']
    for label,u,v,ox,oy,boxw,boxh,dim_u,dim_v in [('FRONT','x','z',80,120,500,440,W,H),('RIGHT','y','z',720,120,380,440,D,H),('TOP','x','y',80,650,500,200,W,D)]:
        s=min(boxw/dim_u,boxh/dim_v)
        svg.append(f'<text x="{ox}" y="{oy-20}" font-weight="bold">{label} (projected bounds)</text>')
        for p in model['parts']:
            a=p['origin_mm'];b=p['size_mm'];x=ox+a[u]*s;y=oy+(dim_v-a[v]-b[v])*s
            svg.append(f'<rect x="{x:.4f}" y="{y:.4f}" width="{b[u]*s:.4f}" height="{b[v]*s:.4f}" fill="none" stroke="#253747" stroke-width="1"/>')
        x2=ox+dim_u*s;y2=oy+dim_v*s
        svg.append(f'<path d="M {ox} {y2+14} H {x2} M {ox} {y2+8} V {y2+20} M {x2} {y2+8} V {y2+20} M {ox-14} {oy} V {y2} M {ox-20} {oy} H {ox-8} M {ox-20} {y2} H {ox-8}" fill="none" stroke="#45617a"/>')
        svg.append(f'<text x="{(ox+x2)/2}" y="{y2+34}" text-anchor="middle">{display_number(dim_u)}</text><text x="{ox-22}" y="{(oy+y2)/2}" text-anchor="middle" transform="rotate(-90 {ox-22} {(oy+y2)/2})">{display_number(dim_v)}</text>')
    svg.append('<text x="720" y="650" font-weight="bold">Unresolved engineering inputs</text>')
    for i,label in enumerate(['Material / grade and tolerances','Edge treatment and cut compensation','Hardware / joint design and drilling','Load, racking and anchoring','Machine/process profile and release']):
        svg.append(f'<text x="720" y="{680+i*28}">{html.escape(label)}</text>')
    svg.append('</g></svg>')
    (engineering/'cabinet-views.svg').write_text('\n'.join(svg),encoding='utf-8')
    report={'ok':True,'version':version,'mesh_validator':str(trimesh.__version__),'revision_sha256':revision,'geometry_units':'mm','glb_units':'m','step_roundtrip':after,'panel_roundtrip':panel_report,'glb_extent_m':[float(v) for v in ext],'prototype':print_record,'production_release':'NONE','warnings':model['engineering_blockers']}
    reports = root / 'reports'
    reports.mkdir(exist_ok=True)
    write_json(reports/'geometry-report.json',report)
    summary = [
        "# Cabinet digital verification summary",
        "",
        "Revision: " + revision,
        "Units: mm; nominal engineering draft; no production release.",
        "",
        "| Dimension | Value |",
        "|---|---:|",
        "| Overall width | " + display_number(model["nominal_inputs"]["width_mm"]) + " |",
        "| Overall height | " + display_number(model["nominal_inputs"]["height_mm"]) + " |",
        "| Overall depth | " + display_number(model["nominal_inputs"]["depth_mm"]) + " |",
        "| Internal width | " + display_number(model["derived"]["internal_width_mm"]) + " |",
        "| Clear opening | " + display_number(model["derived"]["clear_opening_mm"]) + " |",
        "| Print scale | " + display_number(scale) + " |",
        "",
        "Machine-readable reports and CAD files retain full precision."
    ]
    (reports/'summary.md').write_text("\n".join(summary)+"\n",encoding="utf-8")
    emit(report)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        emit({'ok':False,'error':str(e)})
        sys.exit(2)
