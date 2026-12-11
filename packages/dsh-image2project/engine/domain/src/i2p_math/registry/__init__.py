"""Closed algorithm registry loaded from the single packaged contract manifest."""
import copy
import json
from pathlib import Path
from ..contracts import require

_MANIFEST = json.loads(Path(__file__).with_name("algorithms.json").read_text(encoding="utf-8"))
NATIVE_VERSION = _MANIFEST["native_version"]
_ALGORITHMS = {item["id"]: item for item in _MANIFEST["algorithms"]}
cabinet_fields = tuple(tuple(row) for row in _MANIFEST["cabinet_fields"])
require(len(_ALGORITHMS) == len(_MANIFEST["algorithms"]), "duplicate registered algorithm")


def lookup(algorithm_id):
    require(isinstance(algorithm_id, str) and algorithm_id in _ALGORITHMS, "ALGORITHM_NOT_REGISTERED")
    return copy.deepcopy(_ALGORITHMS[algorithm_id])


def catalog(group=None):
    return [copy.deepcopy(item) for item in _ALGORITHMS.values() if not group or item["group"] == group]
