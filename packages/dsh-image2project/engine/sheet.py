"""Compose labelled renders into one contact sheet (Pillow).

Usage: python sheet.py --out <sheet.png>   # spec JSON on stdin
    {"title": "...", "columns": 3, "tile": 520, "label_height": 40,
     "images": [{"path": "...", "label": "front"}, ...]}

stdout: one JSON object. exit 0 ok / 2 refused / 3 dependency missing.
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


def load_font(size):
    from PIL import ImageFont
    for candidate in (os.environ.get("I2P_FONT"), r"C:\Windows\Fonts\msyh.ttc",
                      "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
                      "/System/Library/Fonts/PingFang.ttc"):
        if candidate and os.path.isfile(candidate):
            try:
                return ImageFont.truetype(candidate, size)
            except Exception:
                continue
    return ImageFont.load_default()


def main():
    try:
        from PIL import Image, ImageDraw
    except Exception as exc:
        emit({"ok": False, "error": {"code": "PILLOW_MISSING", "message": str(exc)}}, 3)

    spec = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    argv = sys.argv[1:]
    out = argv[argv.index("--out") + 1] if "--out" in argv and len(argv) > argv.index("--out") + 1 else spec.get("out")
    images = spec.get("images") or []
    if not out or not images:
        emit({"ok": False, "error": {"code": "BAD_SPEC", "message": "out and images are required"}}, 2)

    tile = int(spec.get("tile") or 520)
    pad = 18
    label_h = int(spec.get("label_height") or 38)
    title = spec.get("title") or ""
    title_h = 64 if title else 0
    columns = int(spec.get("columns") or 3)
    rows = (len(images) + columns - 1) // columns
    width = pad + columns * (tile + pad)
    height = title_h + pad + rows * (tile + label_h + pad)

    bg = (247, 244, 238)
    ink = (28, 28, 28)
    sub = (95, 92, 86)
    sheet = Image.new("RGB", (width, height), bg)
    draw = ImageDraw.Draw(sheet)
    font_title = load_font(28)
    font_label = load_font(22)

    if title:
        draw.text((pad + 6, 16), title, font=font_title, fill=ink)

    for index, item in enumerate(images):
        column = index % columns
        row = index // columns
        x = pad + column * (tile + pad)
        y = title_h + pad + row * (tile + label_h + pad)
        path = item.get("path")
        label = str(item.get("label") or "")
        if not path or not os.path.isfile(path):
            draw.rectangle([x, y, x + tile, y + tile], outline=(200, 60, 60), width=3)
            draw.text((x + 12, y + 12), "missing", font=font_label, fill=(200, 60, 60))
            continue
        with Image.open(path) as source:
            picture = source.convert("RGB")
            picture.thumbnail((tile, tile), getattr(Image, "Resampling", Image).LANCZOS)
            offset_x = x + (tile - picture.width) // 2
            offset_y = y + (tile - picture.height) // 2
            sheet.paste(picture, (offset_x, offset_y))
        draw.text((x + 4, y + tile + 8), label, font=font_label, fill=sub)

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    tmp = out + ".tmp.png"
    sheet.save(tmp, format="PNG", optimize=True)
    os.replace(tmp, out)
    emit({"ok": True, "width": width, "height": height, "bytes": os.path.getsize(out), "tiles": len(images)})


if __name__ == "__main__":
    main()
