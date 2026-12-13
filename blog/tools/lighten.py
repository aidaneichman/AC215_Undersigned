"""Turn the Oversight map's dark colours into a light theme, for the blog's embedded copy only.

Rewrites every colour literal (#rgb, #rrggbb, rgb(...), rgba(...)) in the files given:
- the verdict colours become Oversight's own light-theme verdict colours (web/src/store.css);
- greys have their lightness inverted, so a near-black background becomes white and white text
  becomes dark ink;
- white overlays (rgba(255,255,255,a)) become dark overlays of the same strength, and dark
  translucent fills become white fills (opaque) or faint shadows (translucent);
- any other bright colour keeps its hue and is darkened until it reads on white.

Usage: python3 blog/tools/lighten.py FILE [FILE ...]   (rewrites the files in place)
"""
import colorsys
import re
import sys

# Oversight's dark-theme accents and their light-theme counterparts (store.css, light block).
KNOWN = {
    "3ddc97": "12a06a",  # adopted
    "f5c451": "c48a0c",  # partly adopted
    "a98bff": "7c5ce6",  # already in the rule
    "8b9bb4": "64748b",  # explained, no change
    "ff6b6b": "dc4646",  # declined
    "8fb6ff": "2f6fdb",  # accent
    "6ea8ff": "2f6fdb",  # topic
    "2fd4e6": "0e8fa8",  # section, and lead in the deck
}
INK = (15, 23, 42)

HEX = re.compile(r"(?<![\w$])#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])")
RGB = re.compile(r"rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([0-9.]+)\s*)?\)")


def light(r: int, g: int, b: int) -> tuple[int, int, int]:
    key = f"{r:02x}{g:02x}{b:02x}"
    if key in KNOWN:
        k = KNOWN[key]
        return int(k[0:2], 16), int(k[2:4], 16), int(k[4:6], 16)
    h, lum, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    if s < 0.25 or lum < 0.12 or lum > 0.94:  # greys, near-black and near-white: invert lightness
        lum = 1 - lum
        lum = 0.11 + lum * 0.89 if lum < 0.5 else lum  # keep inverted white as ink, not pure black
    elif lum > 0.5:  # bright accents: darken until they read on white
        lum = 0.42
    else:  # dark accents used as fills: lighten into pale tints
        lum = 0.9
        s = min(s, 0.6)
    r2, g2, b2 = colorsys.hls_to_rgb(h, lum, s)
    return round(r2 * 255), round(g2 * 255), round(b2 * 255)


def hex_sub(m: re.Match) -> str:
    v = m.group(1)
    if len(v) == 3:
        v = "".join(c * 2 for c in v)
    r, g, b = light(int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16))
    return f"#{r:02x}{g:02x}{b:02x}"


def rgb_sub(m: re.Match) -> str:
    r, g, b = (int(m.group(i)) for i in (1, 2, 3))
    a = m.group(4)
    if a is None:
        return "rgb(%d,%d,%d)" % light(r, g, b)
    alpha = float(a)
    if min(r, g, b) > 200:  # a white overlay on dark becomes a dark overlay on white
        return "rgba(%d,%d,%d,%s)" % (*INK, a)
    if max(r, g, b) < 60:  # a dark fill: opaque ones become white, translucent ones faint shadows
        if alpha >= 0.7:
            return "rgba(255,255,255,%s)" % a
        return "rgba(%d,%d,%d,%.3f)" % (*INK, alpha * 0.25)
    return "rgba(%d,%d,%d,%s)" % (*light(r, g, b), a)


def main() -> None:
    for path in sys.argv[1:]:
        text = open(path, encoding="utf-8").read()
        text = HEX.sub(hex_sub, text)
        text = RGB.sub(rgb_sub, text)
        open(path, "w", encoding="utf-8").write(text)
        print(f"lightened {path}")


if __name__ == "__main__":
    main()
