"""Shared domain constraints; no host, provider or project I/O dependencies."""
import json
import math
from pathlib import Path

CONTRACT = json.loads(Path(__file__).with_name("contracts.json").read_text(encoding="utf-8"))
DOMAINS = {key: (unit, lo, hi) for key, _, unit, lo, hi in CONTRACT["cabinet_fields"]}
SOURCE_KINDS = CONTRACT["source_kinds"]
# Preserve ECMAScript trim and UTF-16 length at the historic record boundary.
JS_SPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def trim(value):
    return value.strip(JS_SPACE)


def length(value):
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def text(value, label, maximum):
    require(isinstance(value, str) and trim(value) and length(value) <= maximum, "invalid " + label)
    return trim(value)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def same_number(a, b):
    return number(a) and number(b) and a == b


def valid_parameter(key, value):
    if key not in DOMAINS or not number(value):
        return False
    unit, lo, hi = DOMAINS[key]
    return lo <= value <= hi and (unit != "count" or value == int(value))
