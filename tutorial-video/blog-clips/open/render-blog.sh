#!/usr/bin/env bash
# Render the blog clips to MP4, then to looping GIFs.   ./render-blog.sh [tour mycomment everyask follow]
# Every render and encode holds a lock shared with the other blog-gif folders, so only one runs at a time on the 7 GB WSL.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/share/node-linux/bin:$PATH"
export LD_LIBRARY_PATH="$HOME/.local/share/chrome-libs/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
LOCK=/home/aadil/ac215/undersigned/blog-gifs/render.lock
FF=node_modules/@remotion/compositor-linux-x64-gnu/ffmpeg
mkdir -p out
rm -rf out/bundle
flock "$LOCK" npx remotion bundle --out-dir=out/bundle
for name in "${@:-tour mycomment everyask follow}"; do
  for n in $name; do
    flock "$LOCK" npx remotion render out/bundle "blog-$n" "out/blog-$n.mp4" --codec=h264 --crf=16 --muted \
      --concurrency=1 --media-cache-size-in-bytes=268435456 --disallow-parallel-encoding
  done
done
