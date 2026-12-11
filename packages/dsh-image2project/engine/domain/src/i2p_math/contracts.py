"""Strict, JSON-compatible mathematical contracts; no coercion of missing values."""
import math


def require(condition, message):
    if not condition:
        raise ValueError(message)


def exact(value, fields, label="algorithm inputs"):
    require(isinstance(value, dict) and set(value) == set(fields), label + ": fields must match contract")
    return value


def finite(value, label="number", low=-math.inf, high=math.inf):
    require(type(value) in (int, float), label + ": finite number required")
    try:
        result = float(value)
    except (OverflowError, ValueError):
        raise ValueError(label + ": finite number required") from None
    require(math.isfinite(result) and low <= result <= high, label + ": out of numeric domain")
    return result


def integer(value, label, low, high):
    result = finite(value, label, low, high)
    require(result.is_integer(), label + ": invalid count")
    return int(result)


def finite_tree(value):
    if type(value) in (int, float):
        finite(value, "result")
    elif isinstance(value, dict):
        for item in value.values():
            finite_tree(item)
    elif isinstance(value, list):
        for item in value:
            finite_tree(item)
    elif value is not None and not isinstance(value, (str, bool)):
        raise ValueError("non-JSON result")


def vector(value, size, label, low=-math.inf, high=math.inf):
    require(isinstance(value, list) and len(value) == size, label + ": invalid numeric array")
    return [finite(v, label, low, high) for v in value]
