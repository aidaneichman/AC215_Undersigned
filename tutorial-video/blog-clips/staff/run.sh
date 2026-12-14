#!/usr/bin/env bash
# Preview or render the tutorial from WSL.   ./run.sh studio   |   ./run.sh render
# Uses the Node in ~/.local/share/node-linux, plus the few Chrome libraries Ubuntu did not have.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/share/node-linux/bin:$PATH"
export LD_LIBRARY_PATH="$HOME/.local/share/chrome-libs/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"

FIRST="${FIRST:-0}"
LAST="${LAST:-5928}"          # last frame of the video
SECTION="${SECTION:-300}"     # frames per section (10 seconds)
OUT="${OUT:-out}"

# Renders in sections and keeps each finished one, so running it again after a crash carries on.
# One tab and a small video cache, because the defaults ran out of memory on a 7 GB WSL.
render() {
  mkdir -p "$OUT/sections"
  if [ ! -f "$OUT/bundle/index.html" ]; then
    npx remotion bundle --out-dir="$OUT/bundle"
  elif [ -n "$(find src public -newer "$OUT/bundle/index.html" -type f -print -quit)" ]; then
    echo "The video was edited since the last render. Delete $OUT/bundle and $OUT/sections, then run this again."
    exit 1
  fi
  : > "$OUT/list.txt"
  for start in $(seq "$FIRST" "$SECTION" "$LAST"); do
    end=$(( start + SECTION - 1 < LAST ? start + SECTION - 1 : LAST ))
    name="$OUT/sections/$(printf "%04d" "$start")"
    if [ ! -f "$name.mov" ]; then
      echo "== frames $start-$end of $LAST"
      npx remotion render "$OUT/bundle" Tutorial "$name.part.mov" --frames="$start-$end" --codec=h264 --crf=18 \
        --audio-codec=pcm-16 --enforce-audio-track --concurrency=1 \
        --media-cache-size-in-bytes=268435456 --disallow-parallel-encoding
      mv "$name.part.mov" "$name.mov"
    fi
    echo "file 'sections/$(basename "$name").mov'" >> "$OUT/list.txt"
  done
  npx remotion ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "$OUT/list.txt" \
    -c:v copy -c:a aac -b:a 192k -movflags +faststart "$OUT/oversight-tutorial.mp4"
  echo "Done: $OUT/oversight-tutorial.mp4"
}

case "${1:-studio}" in
  studio) npx remotion studio --no-open ;;
  render) render ;;
  *) echo "usage: ./run.sh studio|render" ;;
esac
