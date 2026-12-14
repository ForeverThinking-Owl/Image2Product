"""Classified mathematical knowledge; no executable formulas loaded from data."""
import json
from pathlib import Path

from ..registry import catalog
from ..contracts import require


def describe(group=None, knowledge_kind=None):
    knowledge = json.loads(Path(__file__).with_name("catalog.json").read_text(encoding="utf-8"))
    require(knowledge_kind is None or knowledge_kind in knowledge["kinds"], "unknown knowledge kind")
    algorithms = []
    for record in catalog(group):
        if record.get("historical_only"):
            continue
        item = {k: v for k, v in record.items() if k not in ("native_operation", "native_transport", "input_adapter")}
        item["knowledge_ids"] = [e["id"] for e in knowledge["entries"] if record["id"] in e["algorithms"]]
        algorithms.append(item)
    archived = {r["id"] for r in catalog() if r.get("historical_only")}
    knowledge["entries"] = [e for e in knowledge["entries"] if not e["algorithms"]
                            or set(e["algorithms"]) - archived]
    for entry in knowledge["entries"]:
        entry["algorithms"] = [a for a in entry["algorithms"] if a not in archived]
    knowledge["entries"] = [e for e in knowledge["entries"] if not knowledge_kind or e["kind"] == knowledge_kind]
    return {"ok": True, "algorithms": algorithms, "knowledge": knowledge}
