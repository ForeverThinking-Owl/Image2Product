"""Synthetic raster checks for the optional OpenCV software connector."""
from pathlib import Path
import importlib.util
import cv2 as cv
import numpy as np

engine = Path(__file__).resolve().parents[1] / 'packages/dsh-image2project/engine/opencv_reference.py'
spec = importlib.util.spec_from_file_location('vision', engine)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
n = 800
flat = np.full((n,n),35,np.uint8)
cv.rectangle(flat,(0,0),(799,799),190,-1)
for a,b in [(20,200),(215,395),(410,590),(605,779)]:
    cv.rectangle(flat,(20,a),(779,b),55,-1)
q = np.array([[140,100],[770,160],[700,850],[100,790]],np.float32)
H = cv.getPerspectiveTransform(np.array([[0,0],[799,0],[799,799],[0,799]],np.float32),q)
im = cv.warpPerspective(flat,H,(950,950),borderValue=15)
r = m.analyze(im,[.06,.06,.88,.95])
assert r['face_candidates']
assert min(np.max(np.linalg.norm(np.array(c['quad_px'])-q,axis=1)) for c in r['face_candidates']) < 12
r = m.analyze(im,[.06,.06,.88,.95],q.tolist())
pos = [a['position_fraction'] for a in r['line_candidates']['horizontal']]
assert all(any(abs(p-e/799)<.018 for p in pos) for e in [200,215,395,410,590,605])
assert not m.analyze(np.zeros((400,400),np.uint8),[0,0,1,1])['face_candidates']
assert not m.analyze(np.zeros((400,400),np.uint8),[0,0,1,1],[[20,20],[300,20],[300,300],[20,300]])['line_candidates']['horizontal']
try:
    m.analyze(im,[0,0,1,1],[[0,0],[1,1],[2,2],[3,3]])
except ValueError:
    pass
else:
    raise AssertionError('degenerate quad accepted')
print('OpenCV',cv.__version__,'synthetic contour, shelf-line, blank and degenerate checks PASS')
