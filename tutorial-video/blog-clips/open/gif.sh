#!/usr/bin/env bash
# MP4 -> looping GIF.   ./gif.sh NAME WIDTH FPS COLORS DITHER   e.g. ./gif.sh follow 800 12 128 bayer:bayer_scale=4
# Writes out/blog-NAME.gif and frames at 2 fps in out/check-NAME/ for checking by eye.
set -euo pipefail
cd "$(dirname "$0")"
LOCK=/home/aadil/ac215/undersigned/blog-gifs/render.lock
FF=node_modules/@remotion/compositor-linux-x64-gnu/ffmpeg
n=$1; w=${2:-800}; fps=${3:-12}; colors=${4:-128}; dither=${5:-bayer:bayer_scale=4}
in="out/blog-$n.mp4"
flock "$LOCK" $FF -loglevel error -y -i "$in" -r "$fps" -vf "scale=$w:-2:flags=lanczos,palettegen=max_colors=$colors:stats_mode=diff" "out/pal-$n.png"
flock "$LOCK" $FF -loglevel error -y -i "$in" -i "out/pal-$n.png" -r "$fps" \
  -lavfi "[0:v]scale=$w:-2:flags=lanczos[x];[x][1:v]paletteuse=dither=$dither:diff_mode=rectangle" -loop 0 "out/blog-$n.gif"
rm -rf "out/check-$n"; mkdir -p "out/check-$n"
flock "$LOCK" $FF -loglevel error -y -i "out/blog-$n.gif" -r 2 "out/check-$n/%03d.png"
echo "$n: $(stat -c %s "out/blog-$n.gif") bytes, ${w}px, ${fps} fps, $colors colors, $dither"
