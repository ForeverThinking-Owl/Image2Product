"""Render a Prompt Card PNG from a JSON spec (stdin) using Pillow.

The card is a text artifact: the full reconstruction constraint, laid out with
pixel-accurate wrapping. It is NOT an AI-generated picture and never becomes a
reconstruction input.

Usage:
    python card.py --out <card.png>        # spec JSON on stdin
    python card.py --probe                # report Pillow availability

stdout: one JSON object. exit 0 ok / 2 refused / 3 dependency missing.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

W_DEFAULT = 1600
H_DEFAULT = 2400
MIN_HEIGHT = 1400
FOOTER_H = 130
MARGIN = 90
BG = (247, 244, 238)
INK = (28, 28, 28)
SUB = (95, 92, 86)
RULE = (208, 202, 192)
ACCENT = {"STRUCTURE": (176, 58, 46), "TEXTURE": (39, 92, 138)}
LH_FACTOR = 1.52

# (regular, bold) pairs; first existing wins. Bold is optional.
FONT_PAIRS = [
    (r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\msyhbd.ttc"),
    (r"C:\Windows\Fonts\NotoSansSC-VF.ttf", r"C:\Windows\Fonts\NotoSansSC-VF.ttf"),
    (r"C:\Windows\Fonts\simhei.ttf", r"C:\Windows\Fonts\simhei.ttf"),
    (r"C:\Windows\Fonts\simsun.ttc", r"C:\Windows\Fonts\simsun.ttc"),
    ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
     "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"),
    ("/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
     "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc"),
    ("/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/PingFang.ttc"),
    ("/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/Hiragino Sans GB.ttc"),
]


class CardError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def emit(payload, code=0):
    # Never rely on the platform code page: the parent always speaks UTF-8.
    data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    raise SystemExit(code)


def resolve_fonts(explicit=None):
    candidates = []
    if explicit:
        candidates.append((explicit, explicit))
    env = os.environ.get("I2P_FONT")
    if env:
        candidates.append((env, env))
    candidates.extend(FONT_PAIRS)
    for regular, bold in candidates:
        if os.path.isfile(regular):
            return regular, bold if os.path.isfile(bold) else regular
    raise CardError("FONT_MISSING", "no CJK-capable font found; set I2P_FONT or install Noto Sans SC")


def load_font(path, size, bold=False):
    from PIL import ImageFont
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.truetype(path, size, index=0)


def wrap_by_pixels(text, font, max_width):
    lines, cur = [], ""
    for ch in text:
        trial = cur + ch
        if font.getlength(trial) <= max_width:
            cur = trial
        else:
            if not cur.strip() and ch == " ":
                continue
            lines.append(cur.rstrip())
            cur = "" if ch == " " else ch
    if cur or not lines:
        lines.append(cur)
    return lines


def measure(blocks, size, fonts, width):
    regular, bold = fonts
    body = load_font(regular, size)
    head = load_font(bold, size + 5, bold=True)
    lh = int(size * LH_FACTOR)
    hh = int((size + 5) * LH_FACTOR)
    total = 0
    for block in blocks:
        total += len(wrap_by_pixels(block.get("heading", ""), head, width)) * hh + 10
        for line in block.get("lines", []):
            total += len(wrap_by_pixels(line, body, width)) * lh + 3
        total += 12
    return total


def choose_size(blocks, max_h, fonts, width):
    for size in range(28, 12, -1):
        total = measure(blocks, size, fonts, width)
        if total <= max_h:
            return size, total
    return 13, measure(blocks, 13, fonts, width)


def render(spec, out_path):
    try:
        from PIL import Image, ImageDraw
    except Exception as exc:
        raise CardError("PILLOW_MISSING", "Pillow is required: " + str(exc))

    mode = str(spec.get("mode") or "STRUCTURE").upper()
    if mode not in ACCENT:
        raise CardError("BAD_SPEC", "mode must be STRUCTURE or TEXTURE")
    accent = tuple(spec["accent"]) if isinstance(spec.get("accent"), list) and len(spec["accent"]) == 3 else ACCENT[mode]
    width_px = int(spec.get("width") or W_DEFAULT)
    max_height = int(spec.get("height") or H_DEFAULT)
    min_height = int(spec.get("min_height") or MIN_HEIGHT)
    blocks = [b for b in (spec.get("blocks") or []) if isinstance(b, dict)]
    if not blocks:
        raise CardError("BAD_SPEC", "spec.blocks is empty")
    fonts = resolve_fonts(spec.get("font"))

    # Fixed header geometry: the canvas height is decided afterwards.
    header_bottom = MARGIN + 140 + 44 + 26
    body_width = width_px - 2 * MARGIN
    size, total = choose_size(blocks, max_height - FOOTER_H - 22 - header_bottom, fonts, body_width)
    height_px = max(min_height, min(max_height, header_bottom + total + 22 + FOOTER_H + 60))
    footer_top = height_px - FOOTER_H
    avail = footer_top - 22 - header_bottom
    if total > avail:
        size, total = choose_size(blocks, avail, fonts, body_width)
    if total > avail:
        raise CardError("CARD_OVERFLOW", "card text does not fit: need %d px > %d px" % (total, avail))

    img = Image.new("RGB", (width_px, height_px), BG)
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, width_px, 14], fill=accent)

    f_small = load_font(fonts[0], 28)
    f_title = load_font(fonts[1], 58, bold=True)
    f_badge = load_font(fonts[1], 32, bold=True)

    draw.text((MARGIN, MARGIN - 4), str(spec.get("brand") or ""), font=f_small, fill=SUB)
    draw.text((MARGIN, MARGIN + 38), str(spec.get("title") or ""), font=f_title, fill=INK)
    badge = str(spec.get("badge") or "")
    if badge:
        badge_w = f_badge.getlength(badge) + 40
        draw.rounded_rectangle(
            [width_px - MARGIN - badge_w, MARGIN + 36, width_px - MARGIN, MARGIN + 36 + 58],
            radius=29, fill=accent)
        draw.text((width_px - MARGIN - badge_w + 20, MARGIN + 48), badge, font=f_badge, fill=(255, 255, 255))

    y = MARGIN + 140
    draw.text((MARGIN, y), str(spec.get("meta_line") or ""), font=f_small, fill=SUB)
    y += 44
    draw.line([MARGIN, y, width_px - MARGIN, y], fill=RULE, width=2)

    f_foot = load_font(fonts[0], 22)
    draw.line([MARGIN, footer_top, width_px - MARGIN, footer_top], fill=RULE, width=2)
    foot_lines = [str(x) for x in (spec.get("footer") or [])][:2]
    for index, line in enumerate(foot_lines):
        draw.text((MARGIN, footer_top + 18 + index * 34), line, font=f_foot, fill=SUB)

    body_font = load_font(fonts[0], size)
    head_font = load_font(fonts[1], size + 5, bold=True)
    lh = int(size * LH_FACTOR)
    hh = int((size + 5) * LH_FACTOR)
    y = header_bottom + max(0, (avail - total) // 2)
    for block in blocks:
        for heading_line in wrap_by_pixels(block.get("heading", ""), head_font, body_width):
            draw.text((MARGIN, y), heading_line, font=head_font, fill=accent)
            y += hh
        for line in block.get("lines", []):
            for wrapped in wrap_by_pixels(str(line), body_font, body_width):
                draw.text((MARGIN, y), wrapped, font=body_font, fill=INK)
                y += lh
            y += 3
        y += 12

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp = out_path + ".tmp.png"
    img.save(tmp, format="PNG", optimize=True)
    os.replace(tmp, out_path)
    return {
        "ok": True,
        "width": width_px,
        "height": height_px,
        "bytes": os.path.getsize(out_path),
        "body_font_px": size,
        "font": fonts[0],
        "blocks": len(blocks),
    }


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--out")
    parser.add_argument("--probe", action="store_true")
    args = parser.parse_args(argv)

    if args.probe:
        try:
            from PIL import Image  # noqa: F401
        except Exception as exc:
            emit({"ok": False, "error": {"code": "PILLOW_MISSING", "message": str(exc)}}, 3)
        regular, _ = resolve_fonts(None)
        emit({"ok": True, "pillow": True, "font": regular})

    if not args.out:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--out is required"}}, 2)
    try:
        spec = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    except Exception as exc:
        emit({"ok": False, "error": {"code": "BAD_JSON", "message": str(exc)}}, 2)
    try:
        emit(render(spec, args.out))
    except CardError as exc:
        emit({"ok": False, "error": {"code": exc.code, "message": str(exc)}}, 2)
    except Exception as exc:  # pragma: no cover
        emit({"ok": False, "error": {"code": "RENDER_FAILED", "message": str(exc)}}, 2)


if __name__ == "__main__":
    main()
