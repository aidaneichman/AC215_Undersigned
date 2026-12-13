"""Per-frame changed rectangle of a GIF: gifstat.py FILE"""
import sys
from PIL import Image
im = Image.open(sys.argv[1])
rows = []
for i in range(im.n_frames):
    im.seek(i)
    box = im.tile[0][1] if im.tile else (0, 0, 0, 0)
    rows.append((i, box, (box[2] - box[0]) * (box[3] - box[1])))
tot = sum(r[2] for r in rows)
print("frames", len(rows), "area sum", tot, "size", im.size)
for r in rows: print(r[0], r[1], r[2])
