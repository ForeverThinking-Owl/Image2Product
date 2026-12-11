"""Paired BOM and dimension-labelled nominal panel DXF intake (not machining data)."""
import csv
import io
import re
from decimal import Decimal

from .contracts import require
from .material_plan import normalize_material_plan, inventory_status, decimal

TYPE = 'nominal_cabinet_bom_dxf'
MAX_BOM = 512 * 1024
MAX_DXF = 512 * 1024
HEADER = ['revision_sha256', 'item_id', 'category', 'part_ids', 'code', 'grade', 'description', 'specification', 'source',
          'quantity', 'unit', 'finished_u_mm', 'finished_v_mm', 'thickness_mm']
NUM = re.compile(r'-?[0-9]{1,10}(?:\.[0-9]{1,12})?')
LABEL = re.compile(r'PART=([A-Za-z0-9_-]+);U=([0-9.]+);V=([0-9.]+);T=([0-9.]+);MAT=([A-Za-z0-9_-]+)')
EPS = Decimal('0.00001')
LABEL_EPS = Decimal('0.00000001')


def describe():
    return {'artifact_type': TYPE, 'tool': 'i2p_external_artifact_import',
            'provider': {'id': 'image2project.external_bom_dxf_intake', 'version': '1.0.0', 'transport': 'file_exchange'},
            'capability_id': 'documentation.bom', 'profile_id': 'frameless_open_equal_shelves',
            'max_bytes': MAX_BOM, 'header': list(HEADER), 'input_directory': 'work/external',
            'filename_pattern': r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.csv$',
            'source_path': 'inputs/external-bom.csv', 'output_path': 'engineering/bom.csv', 'output_kind': 'reviewed_material_bom',
            'companion': {'max_bytes': MAX_DXF, 'filename_pattern': r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.dxf$',
                          'source_path': 'inputs/external-panels.dxf', 'output_path': 'engineering/panels.dxf', 'output_kind': 'nominal_panel_drawing'},
            'material_plan_required': True, 'units': 'mm', 'authority': 'ENGINEERING_DRAFT', 'production_release': 'NONE'}


def coordinate(value):
    require(isinstance(value, str) and NUM.fullmatch(value), 'invalid DXF/nominal coordinate')
    n = Decimal(value)
    require(abs(n) <= 1000000, 'DXF coordinate outside range')
    return n


def expected_rows(revision, parts, plan):
    expected = {}
    for part in parts:
        pid = part['id']; material = plan['panels'][pid]; dims = part['finished_panel_mm']
        expected['panel:' + pid] = [revision, 'panel:' + pid, 'panel', pid, material['code'], material['grade'], part['role'],
                                     material['specification'], material['source'], '1', 'count',
                                     Decimal(str(dims['u'])), Decimal(str(dims['v'])), Decimal(str(dims['thickness']))]
    for item in plan['items']:
        ident = 'item:' + item['id']
        expected[ident] = [revision, ident, item['category'], '|'.join(item['part_ids']), item['code'], '', item['description'],
                           item['specification'], item['source'], item['quantity'], item['unit'], '', '', '']
    return expected


def validate_bom(raw, revision, parts, plan):
    expected = expected_rows(revision, parts, plan)
    try:
        rows = list(csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline=''), strict=True))
    except (csv.Error, UnicodeError):
        raise ValueError('invalid BOM CSV') from None
    require(len(rows) == len(expected) + 1 and rows[0] == HEADER, 'BOM header or item count mismatch')
    seen = set()
    for row in rows[1:]:
        require(len(row) == len(HEADER) and row[1] in expected and row[1] not in seen, 'unknown or duplicate BOM item')
        ref = expected[row[1]]
        require(row[:9] == ref[:9] and decimal(row[9]) == decimal(ref[9]) and row[10] == ref[10], 'BOM item declaration mismatch: ' + row[1])
        for actual, target in zip(row[11:], ref[11:]):
            require((actual == '' if target == '' else 0 < coordinate(actual) and abs(coordinate(actual) - target) <= LABEL_EPS), 'BOM dimension mismatch: ' + row[1])
        seen.add(row[1])
    require(seen == set(expected), 'incomplete BOM inventory')
    return len(seen)


def dxf_entities(raw):
    # A deliberately narrow ASCII R2000 model-space exchange subset. No general DXF importer.
    require(all(b in (10, 13) or 32 <= b <= 126 for b in raw), 'DXF requires ASCII text groups')
    lines = raw.decode('ascii').replace('\r\n', '\n').split('\n')
    if lines and lines[-1] == '':
        lines.pop()
    require(0 < len(lines) <= 10000 and len(lines) % 2 == 0, 'invalid DXF group framing')
    pairs = []
    for i in range(0, len(lines), 2):
        g, value = lines[i].strip(), lines[i+1].strip()
        require(re.fullmatch(r'[0-9]{1,3}', g) and value and len(value) <= 512 and all(c.isprintable() for c in value), 'invalid DXF group')
        pairs.append((int(g), value))
    header = [(0,'SECTION'), (2,'HEADER'), (9,'$ACADVER'), (1,'AC1015'), (9,'$INSUNITS'), (70,'4'), (0,'ENDSEC'), (0,'SECTION'), (2,'ENTITIES')]
    require(pairs[:len(header)] == header and pairs[-2:] == [(0,'ENDSEC'),(0,'EOF')], 'DXF requires the restricted R2000 mm header and ENTITIES only')
    entities, current = [], None
    for group, value in pairs[len(header):-2]:
        if group == 0:
            require(value in ('LWPOLYLINE','TEXT'), 'unsupported DXF entity')
            current = [value, []]; entities.append(current)
        else:
            require(current is not None, 'DXF entity missing')
            current[1].append((group,value))
    return entities


def entity_payload(groups, subclass, codes):
    # The exact allowed groups exclude bulges, widths, extrusion, hidden entities and transforms.
    require(len(groups) >= 3 and groups[0] == (100,'AcDbEntity') and groups[1][0] == 8 and groups[2] == (100,subclass), 'invalid DXF entity subclass/layer')
    payload = groups[3:]
    require([g for g,v in payload] == codes, 'unsupported DXF entity fields')
    return groups[1][1], [v for g,v in payload]


def validate_dxf(raw, revision, parts, plan):
    nominal = {p['id']: p for p in parts}; layers = {'I2P_' + pid: pid for pid in nominal}
    outlines, labels, meta = {}, {}, 0
    entities = dxf_entities(raw)
    require(len(entities) == 2*len(parts)+1, 'DXF panel or revision label count mismatch')
    for kind, groups in entities:
        if kind == 'LWPOLYLINE':
            layer, values = entity_payload(groups, 'AcDbPolyline', [90,70,10,20,10,20,10,20,10,20])
            require(layer in layers and layer not in outlines and values[:2] == ['4','1'], 'unknown/duplicate/open DXF panel outline')
            points = [(coordinate(values[i]), coordinate(values[i+1])) for i in range(2,10,2)]
            x0,x1 = min(p[0] for p in points),max(p[0] for p in points); y0,y1 = min(p[1] for p in points),max(p[1] for p in points)
            require(x0 < x1 and y0 < y1 and set(points) == {(x0,y0),(x0,y1),(x1,y0),(x1,y1)} and
                    all((a[0]==b[0]) != (a[1]==b[1]) for a,b in zip(points,points[1:]+points[:1])), 'DXF outline is not a simple axis-aligned rectangle')
            dims = nominal[layers[layer]]['finished_panel_mm']
            require(abs(x1-x0-Decimal(str(dims['u']))) <= EPS and abs(y1-y0-Decimal(str(dims['v']))) <= EPS, 'DXF outline dimensions differ: ' + layers[layer])
            outlines[layer]=(x0,y0,x1,y1)
        else:
            layer, values = entity_payload(groups, 'AcDbText', [10,20,30,40,1,100])
            x,y,z,height = [coordinate(v) for v in values[:4]]
            require(z == 0 and 0 < height <= 1000 and values[-1]=='AcDbText', 'invalid DXF label plane/height')
            if layer == 'I2P_META':
                require(meta == 0 and values[4] == 'REVISION=' + revision, 'DXF revision label mismatch'); meta += 1
                continue
            require(layer in layers and layer not in labels, 'unknown or duplicate DXF panel label')
            match = LABEL.fullmatch(values[4]); pid = layers[layer]
            require(match is not None and match[1] == pid and match[5] == plan['panels'][pid]['code'], 'DXF label material/part mismatch')
            dims = nominal[pid]['finished_panel_mm']
            require(all(0 < coordinate(v) and abs(coordinate(v)-Decimal(str(dims[k]))) <= LABEL_EPS for v,k in zip(match.groups()[1:4],('u','v','thickness'))), 'DXF dimension annotation mismatch')
            labels[layer]=(x,y)
    require(meta == 1 and set(outlines) == set(labels) == set(layers), 'DXF missing panel or revision label')
    boxes = list(outlines.values())
    for layer, (x0,y0,x1,y1) in outlines.items():
        x,y = labels[layer]
        require(x0 < x < x1 and y0 < y < y1, 'DXF label anchor outside its panel')
    for i, a in enumerate(boxes):
        for b in boxes[i+1:]:
            require(min(a[2],b[2]) <= max(a[0],b[0]) or min(a[3],b[3]) <= max(a[1],b[1]), 'DXF panel outlines overlap')
    return sorted(nominal)


def validate(revision, ir, raw, drawing, source_sha256, drawing_sha256, provenance):
    plan = ir.get('material_plan')
    require(plan is not None, 'REVIEWED_MATERIAL_PLAN_REQUIRED')
    parts = ir['nominal_geometry']['parts']; normalized = normalize_material_plan(parts, plan)
    require(normalized == plan and ir.get('material_inventory_status') == inventory_status(plan), 'invalid reviewed material plan')
    require(inventory_status(plan) == 'DECLARATION_COMPLETE', 'MATERIAL_INVENTORY_INCOMPLETE')
    rows = validate_bom(raw, revision, parts, plan)
    panels = validate_dxf(drawing, revision, parts, plan)
    return {'schema_version':'i2p-external-artifact-validation/1.0', 'artifact_type':TYPE, 'validator':describe()['provider'],
            'revision_sha256':revision, 'source_sha256':source_sha256, 'drawing_sha256':drawing_sha256,
            'size_bytes':len(raw), 'drawing_size_bytes':len(drawing), 'bom_item_count':rows, 'panel_ids':panels,
            'inventory_status':'DECLARATION_COMPLETE', 'provenance':provenance, 'provenance_authority':'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
            'checks':[{'id':'external_digest','status':'PASS','method':'SHA256 of both supplied files','scope':'Byte and revision identity only.'},
                      {'id':'reviewed_bom','status':'PASS','method':'Exact declared material inventory, quantities, part associations and nominal dimensions','scope':'All reviewed declarations; not independent procurement or engineering completeness.'},
                      {'id':'bom_dxf_association','status':'PASS','method':'DXF mm panel rectangles and dimension/material labels matched to BOM and Product IR by part ID','scope':'Nominal finished dimensions; outline comparison 1e-5 mm, label comparison 1e-8 mm; no machining data.'},
                      {'id':'manufacturing_validation','status':'NOT_RUN','method':'Outside intake contract','scope':'Joinery, drilling, edge machining, tolerances, material suitability, loads and production release.'}],
            'warnings':['Completeness means the user-reviewed material declaration only; source claims, quantities and engineering suitability are not independently verified.',
                        'DXF is a nominal dimension-labelled panel drawing, not a cut layout, CNC program, toleranced drawing or assembly instruction.',
                        'No manufacturing or purchasing authorization; external provider execution remains host-declared.'],
            'authority':'ENGINEERING_DRAFT','production_release':'NONE'}
