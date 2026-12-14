# Showcase booth files

Download a file and double-click it. None of them need wifi.

| File | What it is |
|---|---|
| `sec-3d.html` | Starts the pitch. The SEC draws itself, then you can explore it |
| `quiz.html` | "Did EPA say yes?", full screen, with our QR |
| `booth-sheet.pdf` | Setup, pitch, and answers to likely questions |
| `undersigned-qr.pdf` | QR to k8s.undersigned.me |

## 3D controls

| Key or action | What it does |
|---|---|
| Right arrow / left arrow | Next / back through the pitch |
| Drag, scroll | Spin, zoom |
| Click the ground | Lift the street off the pipes |
| Click a dot | See the request and EPA's decision |
| H | Home |
| F | Full screen |
| I | Stop it from resetting while you talk |

It starts over after 75 seconds of nobody touching it.

To rebuild it: in `src-3d`, run `npm ci`, then `node build.mjs ../sec-3d.html`.
