"""Draw the "Try Undersigned" link's icon: the outcome map, simplified to an icon.

The map shows every request as a dot, stacked by topic in a ring. The icon keeps that shape with a
few stacks: the lead rule's requests (undersigned/map/data/graph.json) are split into 16 slices
around the ring, and each slice becomes one stack of 2 to 4 dots, longer where the slice holds more
requests. Each dot takes the verdict of a request drawn evenly from its slice, so the colours keep
the map's mix (mostly declined). Site light-theme verdict colours; transparent background.

Usage: python3 blog/tools/map_icon.py   (writes blog/undersigned/map-icon.svg)
"""
import json
import math
from pathlib import Path

BLOG = Path(__file__).resolve().parent.parent
COLOUR = {"adopted": "#12a06a", "partly_adopted": "#c48a0c", "already_required": "#7c5ce6",
          "clarified": "#64748b", "declined": "#dc4646"}
SLICES = 16
SIZE, INNER, STEP, DOT = 32, 6.2, 2.6, 1.15


def main() -> None:
    nodes = json.loads((BLOG / "undersigned/map/data/graph.json").read_text())["nodes"]
    asks = [n for n in nodes if n["kind"] == "ask" and n.get("verdict") in COLOUR]
    slices = [[] for _ in range(SLICES)]
    for n in asks:
        angle = math.atan2(n["y"], n["x"]) % (2 * math.pi)
        slices[int(angle / (2 * math.pi) * SLICES) % SLICES].append((math.hypot(n["x"], n["y"]), n["verdict"]))
    sizes = [len(s) for s in slices]
    least, most = min(sizes), max(sizes)
    c = SIZE / 2
    parts = []
    for i, s in enumerate(slices):
        length = 2 + round(2 * (len(s) - least) / max(1, most - least))  # 2 to 4 dots
        s = sorted(s)  # inner to outer, as on the map
        verdicts = [s[int((k + 0.5) / length * len(s))][1] for k in range(length)] if s else ["clarified"] * length
        angle = (i + 0.5) / SLICES * 2 * math.pi - math.pi / 2
        for k in range(length):
            r = INNER + k * STEP
            x, y = c + r * math.cos(angle), c + r * math.sin(angle)
            parts.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{DOT}" fill="{COLOUR[verdicts[k]]}"/>')
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}">' + "".join(parts) + "</svg>\n"
    (BLOG / "undersigned/map-icon.svg").write_text(svg)
    print(f"map-icon.svg: {len(asks)} requests in {SLICES} stacks, {len(svg)} bytes")


if __name__ == "__main__":
    main()
