"""Bounded image edge candidates; never infer semantic parts or physical dimensions."""
import json
import math
import sys
from pathlib import Path

import cv2 as cv
import numpy as np

VERSION = '1.0.0'
cv.setNumThreads(1)
cv.setRNGSeed(0)


def edges(gray):
    return cv.Canny(cv.GaussianBlur(gray, (3, 3), 0), 50, 150)


def order_quad(q):
    q = np.asarray(q, dtype=np.float64).reshape(4, 2)
    center = q.mean(axis=0)
    q = q[np.argsort(np.arctan2(q[:, 1]-center[1], q[:, 0]-center[0]))]
    q = np.roll(q, -int(np.argmin(q.sum(axis=1))), axis=0)
    return q


def valid_quad(q, width, height):
    q = np.asarray(q, dtype=np.float64)
    if q.shape != (4, 2) or not np.isfinite(q).all():
        raise ValueError('four finite original-raster points required')
    if (q < 0).any() or (q[:, 0] > width-1).any() or (q[:, 1] > height-1).any():
        raise ValueError('quad outside raster')
    v = np.roll(q, -1, axis=0)-q
    cross = v[:, 0]*np.roll(v[:, 1], -1)-v[:, 1]*np.roll(v[:, 0], -1)
    if (cross <= 1e-4).any() or (np.linalg.norm(v, axis=1) < 8).any():
        raise ValueError('quad must be convex and clockwise, with sides at least 8 px')
    return q


def contour_candidates(gray, bbox):
    h, w = gray.shape
    x0, y0, x1, y1 = bbox
    if not all(math.isfinite(v) for v in bbox) or not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        raise ValueError('invalid normalized subject bbox')
    left, top = math.floor(x0*w), math.floor(y0*h)
    right, bottom = math.ceil(x1*w), math.ceil(y1*h)
    crop = gray[top:bottom, left:right]
    ch, cw = crop.shape
    if min(ch, cw) < 16:
        raise ValueError('subject ROI too small')
    factor = min(1, 1400/max(ch, cw))
    sw, sh = max(1, round(cw*factor)), max(1, round(ch*factor))
    small = cv.resize(crop, (sw, sh), interpolation=cv.INTER_AREA) if factor < 1 else crop
    detected = edges(small)
    closed = cv.morphologyEx(detected, cv.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    contours, _ = cv.findContours(closed, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
    candidates = []
    for contour in sorted(contours, key=cv.contourArea, reverse=True)[:100]:
        if cv.contourArea(contour) < .10*sw*sh:
            continue
        length = cv.arcLength(contour, True)
        for eps in (.008, .015, .025):
            q = cv.approxPolyDP(contour, eps*length, True)
            if len(q) != 4 or not cv.isContourConvex(q):
                continue
            q = order_quad(q)
            area = abs(cv.contourArea(q.astype(np.float32)))/(sw*sh)
            q = q*np.array([cw/sw, ch/sh])+np.array([left, top])
            try:
                valid_quad(q, w, h)
            except ValueError:
                continue
            if any(np.max(np.linalg.norm(q-prev[1], axis=1)) < .018*math.hypot(cw, ch) for prev in candidates):
                continue
            candidates.append((area, q))
    candidates.sort(key=lambda x: (-x[0], tuple(x[1].ravel())))
    return [{'id': 'face-'+str(i+1), 'quad_px': q.tolist(), 'roi_area_fraction': float(area)}
            for i, (area, q) in enumerate(candidates[:6])]


def line_candidates(gray, quad):
    h, w = gray.shape
    q = valid_quad(quad, w, h)
    n = 800
    dst = np.array([[0, 0], [n-1, 0], [n-1, n-1], [0, n-1]], np.float32)
    H = cv.getPerspectiveTransform(q.astype(np.float32), dst)
    if not np.isfinite(H).all() or abs(np.linalg.det(H)) < 1e-12:
        raise ValueError('unstable selected face')
    flat = cv.warpPerspective(gray, H, (n, n))
    detected = edges(flat)
    lines = cv.HoughLinesP(detected, 1, np.pi/1800, 70, minLineLength=round(.30*n), maxLineGap=round(.025*n))
    groups = {'horizontal': [], 'vertical': []}
    if lines is None:
        return groups
    for x0, y0, x1, y1 in lines[:, 0].tolist():
        dx, dy = abs(x1-x0), abs(y1-y0)
        if dx >= .30*n and dy <= .012*n:
            axis, position, support = 'horizontal', (y0+y1)/(2*(n-1)), dx/(n-1)
        elif dy >= .30*n and dx <= .012*n:
            axis, position, support = 'vertical', (x0+x1)/(2*(n-1)), dy/(n-1)
        else:
            continue
        if not .008 <= position <= .992:
            continue
        source = cv.perspectiveTransform(np.array([[[x0, y0], [x1, y1]]], np.float64), np.linalg.inv(H))[0]
        if not np.isfinite(source).all() or (source < 0).any() or (source[:, 0] > w-1).any() or (source[:, 1] > h-1).any():
            continue
        groups[axis].append({'position_fraction': position, 'segment_support_fraction': support, 'edge_px': source.tolist()})
    for axis, candidates in groups.items():
        kept = []
        for v in sorted(candidates, key=lambda x: (-x['segment_support_fraction'], x['position_fraction'], x['edge_px'])):
            if all(abs(v['position_fraction']-p['position_fraction']) > .005 for p in kept):
                kept.append(v)
            if len(kept) >= 50:
                break
        groups[axis] = sorted(kept, key=lambda x: x['position_fraction'])
    return groups


def analyze(gray, bbox, quad=None):
    h, w = gray.shape
    if quad is None:
        return {'ok': True, 'mode': 'FACE_CANDIDATES', 'face_candidates': contour_candidates(gray, bbox), 'line_candidates': None, 'algorithm_version': VERSION, 'opencv_version': cv.__version__, 'image_size_px': [w, h], 'authority': 'UNCONFIRMED_PIXEL_CANDIDATES'}
    return {'ok': True, 'mode': 'LINE_CANDIDATES', 'face_candidates': [], 'line_candidates': line_candidates(gray, quad), 'algorithm_version': VERSION, 'opencv_version': cv.__version__, 'image_size_px': [w, h], 'authority': 'UNCONFIRMED_PIXEL_CANDIDATES'}


def main():
    if sys.argv[1:] == ['--probe']:
        print(json.dumps({'ok': True, 'opencv_version': cv.__version__, 'algorithm_version': VERSION}))
        return
    if len(sys.argv) != 2:
        raise ValueError('expected request.json')
    request = Path(sys.argv[1]).resolve()
    data = json.loads(request.read_text(encoding='utf-8'))
    image = request.parent / 'image.bin'
    w, h = data['image_size_px']
    if not (16 <= w <= 100000 and 16 <= h <= 100000 and w*h <= 40_000_000):
        raise ValueError('reference raster exceeds supported pixel budget')
    if image.stat().st_size > 20*1024*1024:
        raise ValueError('image exceeds byte budget')
    gray = cv.imdecode(np.fromfile(str(image), dtype=np.uint8), cv.IMREAD_GRAYSCALE | cv.IMREAD_IGNORE_ORIENTATION)
    if gray is None or gray.shape != (h, w):
        raise ValueError('decoded raw raster does not match archived pixel size')
    print(json.dumps(analyze(gray, data['bbox_normalized'], data.get('front_quad_px')), allow_nan=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}))
        sys.exit(2)
