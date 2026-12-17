from panel_contract import fields as _fields, require
from .contracts import text

def _name(value, label, limit=128):
    require(text(value, label, limit) == value and value.isprintable(), "Invalid " + label)
    return value


def _items(value, maximum, label):
    require(isinstance(value, list) and len(value) <= maximum, "Invalid " + label)
    return value
