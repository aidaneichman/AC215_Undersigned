"""Looping GIF from a folder of PNG frames, small enough for a blog.

    mkgif.py FRAMES_DIR OUT.gif FPS COLORS THRESHOLD

One palette for the whole clip. A pixel is redrawn only when it moved more than THRESHOLD (0-255, any
channel) away from what the viewer already sees, so video noise does not redraw the whole frame.
"""
import glob
import sys

import numpy as np
from PIL import Image

src, out, fps, colors, thr = sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
files = sorted(glob.glob(f"{src}/*.png"))
frames = [np.asarray(Image.open(f).convert("RGB")).astype(np.int16) for f in files]
h, w, _ = frames[0].shape

# palette from a sample of frames, with the last index kept for "transparent"
sample = np.concatenate(frames[:: max(1, len(frames) // 24)], axis=0).astype(np.uint8)
pal_img = Image.fromarray(sample).quantize(colors=colors - 1, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
pal = pal_img.getpalette()[: 3 * (colors - 1)]
TRANSPARENT = colors - 1
pal_full = pal + [0, 0, 0] * (256 - (colors - 1))


def to_index(rgb):
    """Nearest palette colour for every pixel, no dithering."""
    p = Image.fromarray(rgb.astype(np.uint8)).quantize(palette=pal_img, dither=Image.Dither.NONE)
    return np.asarray(p)


shown = None
out_frames = []
for k, fr in enumerate(frames):
    idx = to_index(fr)
    # compare with the source colour each pixel had when it was last drawn
    changed = np.ones((h, w), bool) if shown is None else np.abs(fr - shown).max(axis=2) > thr
    data = np.where(changed, idx, TRANSPARENT).astype(np.uint8)
    if shown is None:
        shown = fr.copy()
    else:
        shown[changed] = fr[changed]
    im = Image.fromarray(data, "P")
    im.putpalette(pal_full)
    out_frames.append(im)

ms = round(1000 / fps)
out_frames[0].save(out, save_all=True, append_images=out_frames[1:], duration=ms, loop=0, disposal=1,
                   transparency=TRANSPARENT, optimize=False)
print(out, len(out_frames), "frames")
