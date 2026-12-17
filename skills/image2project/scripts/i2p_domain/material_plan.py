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
