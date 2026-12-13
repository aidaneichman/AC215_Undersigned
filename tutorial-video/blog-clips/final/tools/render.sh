#!/usr/bin/env bash
# render.sh video COMP          -> out/COMP.mp4
# render.sh still COMP FRAME    -> out/stills/COMP-FRAME.jpg
# Bundles again whenever src/ or public/ changed. Every render holds the shared lock, one tab.
set -euo pipefail
cd /home/aadil/ac215/undersigned/blog-gifs/final
export PATH="$HOME/.local/share/node-linux/bin:$PATH"
export LD_LIBRARY_PATH="$HOME/.local/share/chrome-libs/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
LOCK=/home/aadil/ac215/undersigned/blog-gifs/render.lock
if [ ! -f out/bundle/index.html ] || [ -n "$(find src public -newer out/bundle/index.html -type f -print -quit)" ]; then
  rm -rf out/bundle; flock "$LOCK" npx remotion bundle --out-dir=out/bundle >/dev/null
fi
case "$1" in
  video) flock "$LOCK" npx remotion render out/bundle "$2" "out/$2.mp4" --codec=h264 --crf=${CRF:-16} --muted --concurrency=1 \
           --media-cache-size-in-bytes=268435456 --disallow-parallel-encoding --log=error ;;
  still) mkdir -p out/stills; flock "$LOCK" npx remotion still out/bundle "$2" "out/stills/$2-$3.jpg" --frame="$3" --image-format=jpeg --log=error ;;
esac
