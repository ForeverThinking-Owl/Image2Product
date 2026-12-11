"""Generate and verify the closed mathematical knowledge index."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
directory = ROOT / "packages/dsh-image2project/engine/domain/src/i2p_math/knowledge"
metadata = json.loads((directory / "metadata.json").read_text(encoding="utf-8"))
order = metadata.pop("entry_order")
paths = metadata.pop("category_files")
assert set(paths) == set(metadata["kinds"]), "category file coverage"
by_id = {}
for kind, filename in paths.items():
    file = (directory / filename).resolve()
    assert directory.resolve() in file.parents, "category path escape"
    items = json.loads(file.read_text(encoding="utf-8"))
    assert isinstance(items, list)
    for item in items:
        assert item["kind"] == kind, item["id"]
        assert item["id"] not in by_id, item["id"]
        by_id[item["id"]] = item
assert len(order) == len(set(order)) and set(order) == set(by_id), "entry order/coverage"
generated = {**metadata, "entries": [by_id[key] for key in order]}
parser = argparse.ArgumentParser()
parser.add_argument("--write", action="store_true")
args = parser.parse_args()
target = directory / "catalog.json"
if args.write:
    target.write_text(json.dumps(generated, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
else:
    assert json.loads(target.read_text(encoding="utf-8")) == generated, "Run scripts/sync-math-knowledge.py --write"
print(f"Mathematical knowledge index: {len(by_id)} entries in {len(paths)} categories")
