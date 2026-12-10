"""Turn one photo's subject into a binary mask.

The subject is assumed to sit on a background that is roughly uniform and
touches the border (a studio shot, a table, a plain wall). Pixels connected to
the border that stay within a colour tolerance are background; everything else
is subject. The confidence reported here is the fraction of the border that the
flood fill actually consumed: if the subject touches the border, that number
drops and the caller can say the cut-out is unreliable instead of pretending.

Usage: python mask.py --photo <in> --out <mask.png>   # spec JSON on stdin
    {"bbox": [x0,y0,x1,y1], "tolerance": 26, "max_side": 512}
"""
from __future__ import annotations

import json
import os
import sys
from collections import deque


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

    tolerance = int(spec.get("tolerance") or 26)
    max_side = int(spec.get("max_side") or 512)

    with Image.open(photo) as source:
        image = source.convert("RGB")
        width, height = image.size
        box = spec.get("bbox")
        if isinstance(box, list) and len(box) == 4:
            left = max(0, min(width - 1, int(round(float(box[0]) * width))))
            upper = max(0, min(height - 1, int(round(float(box[1]) * height))))
            right = max(left + 1, min(width, int(round(float(box[2]) * width))))
            lower = max(upper + 1, min(height, int(round(float(box[3]) * height))))
            image = image.crop((left, upper, right, lower))
        scale = min(1.0, max_side / max(image.size))
        if scale < 1.0:
            image = image.resize((max(1, int(image.width * scale)), max(1, int(image.height * scale))), Image.LANCZOS)

        width, height = image.size
        pixels = image.load()

        # A single background colour, taken as the median of the four corners.
        corners = [pixels[0, 0], pixels[width - 1, 0], pixels[0, height - 1], pixels[width - 1, height - 1]]
        background = tuple(sorted(colour[channel] for colour in corners)[len(corners) // 2] for channel in range(3))

        def is_background(colour):
            return (abs(colour[0] - background[0]) <= tolerance
                    and abs(colour[1] - background[1]) <= tolerance
                    and abs(colour[2] - background[2]) <= tolerance)

        background_pixels = bytearray(width * height)
        queue = deque()
        for x in range(width):
            for y in (0, height - 1):
                if not background_pixels[y * width + x] and is_background(pixels[x, y]):
                    background_pixels[y * width + x] = 1
                    queue.append((x, y))
        for y in range(height):
            for x in (0, width - 1):
                if not background_pixels[y * width + x] and is_background(pixels[x, y]):
                    background_pixels[y * width + x] = 1
                    queue.append((x, y))

        while queue:
            x, y = queue.popleft()
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if nx < 0 or ny < 0 or nx >= width or ny >= height:
                    continue
                index = ny * width + nx
                if background_pixels[index]:
                    continue
                if is_background(pixels[nx, ny]):
                    background_pixels[index] = 1
                    queue.append((nx, ny))

        border_total = 2 * width + 2 * height - 4
        border_background = 0
        for x in range(width):
            border_background += background_pixels[x] + background_pixels[(height - 1) * width + x]
        for y in range(height):
            border_background += background_pixels[y * width] + background_pixels[y * width + width - 1]
        confidence = round(min(1.0, border_background / float(border_total)), 4)

        subject_pixels = 0
        sum_r = sum_g = sum_b = 0
        mask = Image.new("L", (width, height), 0)
        values = mask.load()
        for y in range(height):
            row = y * width
            for x in range(width):
                if not background_pixels[row + x]:
                    values[x, y] = 255
                    subject_pixels += 1
                    colour = pixels[x, y]
                    sum_r += colour[0]
                    sum_g += colour[1]
                    sum_b += colour[2]

        ratio = subject_pixels / float(width * height)
        if ratio < 0.01:
            emit({"ok": False, "error": {"code": "SUBJECT_TOO_SMALL",
                  "message": "less than 1% of the photo survived the background cut: %.2f%%" % (ratio * 100)}}, 2)

        # Soften the one-pixel staircase: a cast outline, not a pixel grid.
        from PIL import ImageFilter
        mask = mask.filter(ImageFilter.GaussianBlur(1.1)).point(lambda value: 255 if value >= 128 else 0)

        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        mask.save(out, format="PNG")
        average = [round(sum_r / subject_pixels), round(sum_g / subject_pixels), round(sum_b / subject_pixels)] if subject_pixels else [200, 200, 200]
        emit({
            "ok": True,
            "average_colour": average,
            "mask": os.path.basename(out),
            "bytes": os.path.getsize(out),
            "width": width,
            "height": height,
            "background": list(background),
            "tolerance": tolerance,
            "subject_ratio": round(ratio, 4),
            "border_confidence": confidence,
            "note": "confidence is the fraction of the photo border the cut removed; low means the subject touches the edge and the outline is unreliable.",
        })


if __name__ == "__main__":
    main()
