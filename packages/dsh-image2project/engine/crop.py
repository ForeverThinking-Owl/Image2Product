"""Crop the photo to the subject the user actually chose.

Tripo's image-to-model models whatever is in the frame, so an image with a
chair next to the toy produces a chair next to the toy. The selection already
exists in the run; this is the step that feeds it to the generator.

Usage: python crop.py --photo <in> --out <out>   # spec JSON on stdin
    {"bbox": [x0, y0, x1, y1], "margin": 0.08, "min_side": 512}
"""
from __future__ import annotations

import json
import os
import sys


def emit(payload, code=0):
    data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    raise SystemExit(code)


def main():
    try:
        from PIL import Image
    except Exception as exc:
        emit({"ok": False, "error": {"code": "PILLOW_MISSING", "message": str(exc)}}, 3)

    argv = sys.argv[1:]
    photo = argv[argv.index("--photo") + 1] if "--photo" in argv else None
    out = argv[argv.index("--out") + 1] if "--out" in argv else None
    try:
        spec = json.loads(sys.stdin.buffer.read().decode("utf-8") or "{}")
    except Exception as exc:
        emit({"ok": False, "error": {"code": "BAD_JSON", "message": str(exc)}}, 2)
    if not photo or not out:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--photo and --out are required"}}, 2)

    margin = float(spec.get("margin") or 0.08)
    min_side = int(spec.get("min_side") or 512)

    with Image.open(photo) as source:
        image = source.convert("RGB")
        width, height = image.size
        box = spec.get("bbox")
        if isinstance(box, list) and len(box) == 4:
            x0, y0, x1, y1 = [float(value) for value in box]
        else:
            x0, y0, x1, y1 = 0.0, 0.0, 1.0, 1.0
        pad_x = (x1 - x0) * margin
        pad_y = (y1 - y0) * margin
        left = max(0, int(round((x0 - pad_x) * width)))
        upper = max(0, int(round((y0 - pad_y) * height)))
        right = min(width, int(round((x1 + pad_x) * width)))
        lower = min(height, int(round((y1 + pad_y) * height)))
        if right - left < 8 or lower - upper < 8:
            emit({"ok": False, "error": {"code": "BBOX_TOO_SMALL", "message": str([left, upper, right, lower])}}, 2)
        cropped = image.crop((left, upper, right, lower))

        # square-pad so the generator sees one object with room around it
        side = max(cropped.width, cropped.height)
        square = Image.new("RGB", (side, side), (255, 255, 255))
        square.paste(cropped, ((side - cropped.width) // 2, (side - cropped.height) // 2))
        if side < min_side:
            square = square.resize((min_side, min_side), Image.LANCZOS)

        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        square.save(out, format="PNG")
        emit({
            "ok": True,
            "out": os.path.basename(out),
            "crop_px": [left, upper, right, lower],
            "size": [square.width, square.height],
            "bbox": [x0, y0, x1, y1],
            "margin": margin,
            "note": "the generator only sees the selected subject, not the rest of the photo",
        })


if __name__ == "__main__":
    main()
