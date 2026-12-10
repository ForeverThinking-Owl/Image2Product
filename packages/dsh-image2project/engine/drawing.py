"""Compose an A3 landscape drawing sheet from the orthographic views.

Dimensions come from the declared size, never from a measurement: a Tripo GLB
has no units. The sheet says so in the notes, and the title block records the
number the user declared.

Usage: python drawing.py --png <out.png> --pdf <out.pdf>   # spec JSON on stdin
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


BG = (247, 244, 238)
INK = (28, 28, 28)
SUB = (95, 92, 86)
RULE = (208, 202, 192)
DIM = (176, 58, 46)


def font(size, bold=False):
    from PIL import ImageFont
    candidates = []
    env = os.environ.get("I2P_FONT")
    if env:
        candidates.append(env)
    candidates += [
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\msyhbd.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/System/Library/Fonts/PingFang.ttc",
    ]
    if bold:
        candidates = candidates[1:2] + candidates[:1] + candidates[2:]
    for candidate in candidates:
        if candidate and os.path.isfile(candidate):
            try:
                return ImageFont.truetype(candidate, size)
            except Exception:
                continue
    return ImageFont.load_default()


def content_box(picture, background=(247, 244, 238), tolerance=10):
    """Bounding box of the model inside a render, ignoring the flat background."""
    grey = picture.convert("RGB")
    width, height = grey.size
    pixels = grey.load()
    left, top, right, bottom = width, height, -1, -1
    step = 2
    for y in range(0, height, step):
        for x in range(0, width, step):
            r, g, b = pixels[x, y]
            if abs(r - background[0]) > tolerance or abs(g - background[1]) > tolerance or abs(b - background[2]) > tolerance:
                if x < left:
                    left = x
                if y < top:
                    top = y
                if x > right:
                    right = x
                if y > bottom:
                    bottom = y
    if right < left or bottom < top:
        return None
    return left, top, right, bottom


def arrow(draw, x, y, direction, size=9, fill=DIM):
    if direction == "left":
        draw.polygon([(x, y), (x + size, y - size // 2), (x + size, y + size // 2)], fill=fill)
    elif direction == "right":
        draw.polygon([(x, y), (x - size, y - size // 2), (x - size, y + size // 2)], fill=fill)
    elif direction == "up":
        draw.polygon([(x, y), (x - size // 2, y + size), (x + size // 2, y + size)], fill=fill)
    else:
        draw.polygon([(x, y), (x - size // 2, y - size), (x + size // 2, y - size)], fill=fill)


def dimension_h(draw, x0, x1, y, label, label_font):
    draw.line([x0, y, x1, y], fill=DIM, width=2)
    draw.line([x0, y - 8, x0, y + 8], fill=DIM, width=2)
    draw.line([x1, y - 8, x1, y + 8], fill=DIM, width=2)
    arrow(draw, x0, y, "right")
    arrow(draw, x1, y, "left")
    text_width = label_font.getlength(label)
    cx = (x0 + x1) / 2
    draw.rectangle([cx - text_width / 2 - 6, y - 26, cx + text_width / 2 + 6, y - 4], fill=BG)
    draw.text((cx - text_width / 2, y - 26), label, font=label_font, fill=DIM)


def dimension_v(draw, y0, y1, x, label, label_font):
    draw.line([x, y0, x, y1], fill=DIM, width=2)
    draw.line([x - 8, y0, x + 8, y0], fill=DIM, width=2)
    draw.line([x - 8, y1, x + 8, y1], fill=DIM, width=2)
    arrow(draw, x, y0, "down")
    arrow(draw, x, y1, "up")
    draw.text((x + 12, (y0 + y1) / 2 - 12), label, font=label_font, fill=DIM)


def main():
    try:
        from PIL import Image, ImageDraw
    except Exception as exc:
        emit({"ok": False, "error": {"code": "PILLOW_MISSING", "message": str(exc)}}, 3)

    spec = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    argv = sys.argv[1:]
    png = argv[argv.index("--png") + 1] if "--png" in argv else spec.get("png")
    pdf = argv[argv.index("--pdf") + 1] if "--pdf" in argv else spec.get("pdf")
    if not png:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--png is required"}}, 2)

    width = int(spec.get("width") or 2400)
    height = int(spec.get("height") or 1697)
    margin = 64
    sheet = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(sheet)

    f_title = font(46, True)
    f_label = font(24)
    f_dim = font(22)
    f_small = font(19)
    f_head = font(22, True)

    draw.rectangle([margin, margin, width - margin, height - margin], outline=INK, width=3)

    title = spec.get("title") or "Image2Project"
    draw.text((margin + 34, margin + 26), title, font=f_title, fill=INK)
    subtitle = spec.get("subtitle") or ""
    if subtitle:
        draw.text((margin + 34, margin + 88), subtitle, font=f_small, fill=SUB)

    # views: a row of three plus the axon
    views = spec.get("views") or []
    top = margin + 150
    cell_w = 520
    gap = 26
    x = margin + 34
    for view in views:
        path = view.get("path")
        cell_h = 700
        draw.rectangle([x, top, x + cell_w, top + cell_h], outline=RULE, width=2)
        if path and os.path.isfile(path):
            with Image.open(path) as source:
                picture = source.convert("RGB")
                picture.thumbnail((cell_w - 16, cell_h - 16), Image.LANCZOS)
                sheet.paste(picture, (x + (cell_w - picture.width) // 2, top + (cell_h - picture.height) // 2))
                box = content_box(picture)
                if box:
                    left, upper, right, lower = box
                    offset_x = x + (cell_w - picture.width) // 2
                    offset_y = top + (cell_h - picture.height) // 2
                    label_h = view.get("h_label")
                    label_v = view.get("v_label")
                    if label_h:
                        dimension_h(draw, offset_x + left, offset_x + right, offset_y + lower + 18, label_h, f_dim)
                    if label_v:
                        dimension_v(draw, offset_y + upper, offset_y + lower, offset_x + right + 26, label_v, f_dim)
        draw.text((x + 10, top + cell_h + 10), view.get("label") or "", font=f_head, fill=INK)
        x += cell_w + gap

    # title block, bottom right
    block_w = 760
    block_h = 300
    bx = width - margin - block_w
    by = height - margin - block_h
    draw.rectangle([bx, by, bx + block_w, by + block_h], outline=INK, width=3)
    rows = spec.get("fields") or []
    row_h = block_h / max(len(rows) + 1, 1)
    draw.text((bx + 18, by + 12), "记录 / RECORD", font=f_head, fill=SUB)
    y = by + row_h
    for entry in rows:
        name = str(entry[0])
        value = str(entry[1])
        draw.text((bx + 18, y + 8), name, font=f_small, fill=SUB)
        draw.text((bx + 250, y + 6), value, font=f_label, fill=INK)
        draw.line([bx + 12, y, bx + block_w - 12, y], fill=RULE, width=1)
        y += row_h

    # notes, bottom left
    notes = spec.get("notes") or []
    ny = by
    draw.text((margin + 34, ny), "说明 / NOTES", font=f_head, fill=SUB)
    ny += 34
    for note in notes:
        draw.text((margin + 34, ny), "· " + str(note), font=f_small, fill=SUB)
        ny += 30

    os.makedirs(os.path.dirname(os.path.abspath(png)), exist_ok=True)
    sheet.save(png, format="PNG", optimize=True)
    outputs = {"ok": True, "png": os.path.basename(png), "bytes": os.path.getsize(png), "width": width, "height": height}
    if pdf:
        os.makedirs(os.path.dirname(os.path.abspath(pdf)), exist_ok=True)
        sheet.save(pdf, format="PDF", resolution=150.0)
        outputs["pdf"] = os.path.basename(pdf)
        outputs["pdf_bytes"] = os.path.getsize(pdf)
    emit(outputs)


if __name__ == "__main__":
    main()
