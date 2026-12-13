"""Hover check: rowcheck.py DIR FIRST LAST. For each frame, the brightest 60-px band in an empty strip of the
table (x 1500-1650 of the 2560-wide capture, below the table header) and the darkest, so a hovered row shows up
as a band brighter than the rest."""
import sys
import numpy as np
from PIL import Image
d, a, b = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
for f in range(a, b + 1):
    im = np.asarray(Image.open(f"{d}/{f:05d}.jpg").convert("L")).astype(float)
    strip = im[300:1440, 1500:1650].mean(axis=1)
    bands = [strip[i:i + 60].mean() for i in range(0, len(strip) - 60, 10)]
    print(f, round(max(bands), 1), round(np.median(bands), 1))
