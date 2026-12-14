#!/usr/bin/env bash
# Turn the captured frames into videos Remotion can seek quickly, and copy the cursor/marks data next to the code.
set -euo pipefail
cd "$(dirname "$0")/.."
for dir in capture/takes/*/; do
  name="$(basename "$dir")"
  [ -f "$dir/00000.jpg" ] || continue
  npx remotion ffmpeg -hide_banner -loglevel error -y -framerate 30 -i "$dir/%05d.jpg" \
    -c:v libx264 -preset medium -crf 15 -pix_fmt yuv420p -g 15 -movflags +faststart "public/takes/$name.mp4"
  cp "$dir/meta.json" "src/takes/$name.json"
  echo "$name $(du -h "public/takes/$name.mp4" | cut -f1)"
done
