# Oversight tutorial video

A 1920x1080, 30 fps Remotion video that teaches someone how to use the Oversight app. The footage is the live site, captured frame by frame, so the app's own animations are smooth.

```bash
./run.sh studio    # preview, then open the address it prints
./run.sh render    # writes out/oversight-tutorial.mp4
```

| Where | What |
|---|---|
| `src/scenes/shots.ts` | Every piece of footage: which frames play, camera moves, highlights, instructions. Edit wording and timing here |
| `src/scenes/Cards.tsx` | Intro, chapter cards, "How to read a dot", outro |
| `src/components/Shot.tsx` | Browser window, camera, cursor, spotlights and labels |
| `src/Tutorial.tsx` | Order of scenes and transitions |
| `capture/` | Capture scripts. `lib.mjs` drives Chrome on a fake clock and saves each frame |
| `capture/recorded/` | One real Iris reply and one real Coach check, replayed so retakes do not use the daily limit. The video labels both as sped up |

Retake footage (needs Windows Chrome and Node; the site must be up):

```bash
cd capture && npm install
"/mnt/c/Program Files/nodejs/node.exe" "$(wslpath -w take-landing.mjs)"   # also map, filters, iris, coach, scores
"/mnt/c/Program Files/nodejs/node.exe" "$(wslpath -w take-more.mjs)" odds # palette org odds rematch rewrite alliances verdict heard methods connect
./encode.sh                                                               # frames to video
```

A retake can shift frame numbers, so check `shots.ts` against the marks in `src/takes/*.json` afterwards. `capture/takes` and `public/takes` are not in git.
