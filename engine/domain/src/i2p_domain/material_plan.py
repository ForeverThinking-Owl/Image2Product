"""Reviewed, declared cabinet material inventory; never infer unknown components."""
import re
from decimal import Decimal

from .contracts import require

CATEGORIES = ('hardware', 'edge_band', 'finish', 'consumable', 'other')
UNITS = ('count', 'm', 'm2', 'm3', 'kg', 'L')
CODE = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,59}')
DECIMAL = re.compile(r'[0-9]{1,10}(?:\.[0-9]{1,8})?')


def exact(value, keys, label):
    require(isinstance(value, dict) and set(value) == set(keys), 'invalid ' + label + ' fields')


def code(value):
    require(isinstance(value, str) and CODE.fullmatch(value), 'invalid inventory identifier')
    return value


def text(value, maximum=240):
    require(isinstance(value, str) and 0 < len(value) <= maximum and value == value.strip() and
            value[0] not in '=+-@' and all(c.isprintable() for c in value), 'invalid inventory text')
    return value


def known_text(value):
    value = text(value)
    require(value.upper() not in ('UNKNOWN', 'UNSPECIFIED', 'TBD', 'N/A', 'NONE', 'NOT_CHECKED'),
            'use an unresolved declaration instead of a placeholder')
    return value


def decimal(value):
    require(isinstance(value, str) and DECIMAL.fullmatch(value), 'positive decimal string required')
    result = Decimal(value)
    require(0 < result <= Decimal('1000000000'), 'inventory decimal outside range')
    return result


def canonical_decimal(value):
    return format(value.normalize(), 'f')


def normalize_material_plan(parts, material_plan):
    exact(material_plan, ('panels', 'categories', 'items'), 'material plan')
    nominal = {p['id']: p for p in parts}
    require(4 <= len(parts) <= 55 and len(nominal) == len(parts), 'invalid nominal panel inventory')
    exact(material_plan['panels'], nominal, 'panel material assignment')
    panels, definitions = {}, {}
    for pid in sorted(nominal):
        row = material_plan['panels'][pid]
        if row is None:
            panels[pid] = None
            continue
        exact(row, ('code', 'grade', 'specification', 'source', 'thickness_mm'), 'panel material')
        thickness = decimal(row['thickness_mm'])
        require(abs(thickness - Decimal(str(nominal[pid]['finished_panel_mm']['thickness']))) <= Decimal('0.00000001'),
                'material thickness differs from reviewed panel: ' + pid)
        value = {'code': code(row['code']), 'grade': known_text(row['grade']), 'specification': known_text(row['specification']),
                 'source': known_text(row['source']), 'thickness_mm': canonical_decimal(thickness)}
        require(definitions.setdefault(value['code'], value) == value, 'inconsistent panel material code')
        panels[pid] = value
    exact(material_plan['categories'], CATEGORIES, 'material categories')
    categories = {}
    for cat in CATEGORIES:
        row = material_plan['categories'][cat]
        exact(row, ('state', 'note'), 'category declaration')
        require(row['state'] in ('DECLARED', 'NONE', 'UNRESOLVED'), 'invalid category state')
        categories[cat] = {'state': row['state'], 'note': text(row['note'], 500)}
    items, seen, component_defs = [], set(), {}
    raw_items = material_plan['items']
    require(isinstance(raw_items, list) and len(raw_items) <= 150, 'invalid additional material inventory')
    for row in raw_items:
        exact(row, ('id', 'category', 'code', 'description', 'specification', 'source', 'quantity', 'unit', 'part_ids'), 'material item')
        ident, cat, sku = code(row['id']), row['category'], code(row['code'])
        require(ident not in seen and cat in CATEGORIES and categories[cat]['state'] != 'NONE', 'duplicate item or undeclared category')
        require(sku not in definitions, 'component code collides with panel material code')
        ids = row['part_ids']
        require(isinstance(ids, list) and 1 <= len(ids) <= len(nominal) and all(isinstance(p, str) and p in nominal for p in ids) and
                len(set(ids)) == len(ids), 'unknown or duplicate component part association')
        qty, unit = decimal(row['quantity']), row['unit']
        require(unit in UNITS and (unit != 'count' or qty == qty.to_integral_value()) and (cat != 'hardware' or unit == 'count'), 'invalid component quantity/unit')
        desc, spec, source = known_text(row['description']), known_text(row['specification']), known_text(row['source'])
        definition = (cat, desc, spec, source, unit)
        require(component_defs.setdefault(sku, definition) == definition, 'inconsistent component code')
        seen.add(ident)
        items.append({'id': ident, 'category': cat, 'code': sku, 'description': desc, 'specification': spec,
                      'source': source, 'quantity': canonical_decimal(qty), 'unit': unit, 'part_ids': sorted(ids)})
    for cat, declaration in categories.items():
        require(declaration['state'] != 'DECLARED' or any(row['category'] == cat for row in items), 'declared category has no items: ' + cat)
    return {'panels': panels, 'categories': categories, 'items': sorted(items, key=lambda row: row['id'])}


def inventory_status(plan):
    return 'INCOMPLETE' if any(row is None for row in plan['panels'].values()) or any(
        row['state'] == 'UNRESOLVED' for row in plan['categories'].values()) else 'DECLARATION_COMPLETE'
