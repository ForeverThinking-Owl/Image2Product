"""Fixed concept worker for verified rectangular STEP variations, in millimetres."""
import hashlib
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from step_validation_engine import bounds, cq, match_box, read_solids, require
from structure_engine import build


def verify(path, digest, boxes):
    solids = sorted(read_solids(path, digest), key=bounds)
    require(len(solids) == len(boxes), "Changed solid count")
    return [match_box(solid, part) for solid, part in zip(solids, boxes)]


def run():
    data = json.loads(Path("input.json").read_bytes())
    original = verify(Path("source.step"), data["step_sha256"], data["original"])
    results = []
    for i, boxes in enumerate(data["variants"]):
        path = Path("candidate-%d.step" % i)
        compound = cq.Compound.makeCompound([build(cq, part) for part in boxes])
        cq.exporters.export(compound, str(path))
        # Neutralize only the exporter clock on newly generated files for deterministic replay.
        raw, count = re.subn(rb"(FILE_NAME\('[^']*',\s*')\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d'",
                             rb"\g<1>1970-01-01T00:00:00'", path.read_bytes(), count=1)
        require(count == 1 and len(raw) <= 1048576, "Unexpected STEP header or size")
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        results.append(dict(step_sha256=digest, parts=verify(path, digest, boxes)))
    return dict(ok=True, original=original, variants=results)


if __name__ == "__main__":
    try:
        print(json.dumps(run(), allow_nan=False))
    except Exception as error:
        print(json.dumps(dict(ok=False, error=str(error)[:400])))
        sys.exit(2)
