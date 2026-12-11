"""Explicit existing millimetre and count domains; no implicit unit conversion."""
from .contracts import finite, integer


def mm(value, label, low=0.000001, high=100000):
    return finite(value, label, low, high)


def count(value, label, low=0, high=50):
    return integer(value, label, low, high)
