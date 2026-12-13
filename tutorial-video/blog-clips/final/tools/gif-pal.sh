#!/usr/bin/env bash
# gif-pal.sh IN.mp4 OUT.gif WIDTH FPS COLORS : like gif.sh (no dither), but the palette also carries fixed accent colours
# (light-theme verdict colours, the tutorial's caption and tag colours), so they survive a small palette.
set -euo pipefail
in=$1; out=$2; w=$3; fps=$4; colors=$5
T=$(dirname "$0"); tmp=$(mktemp -d)
"$T/ff" -y -i "$in" -vf "scale=$w:-2:flags=lanczos,palettegen=max_colors=$colors:stats_mode=diff" -frames:v 1 "$tmp/p.png"
python3 "$T/pal.py" "$tmp/p.png" "$tmp/q.png" 12a06a 21b56b c48a0c 7c5ce6 64748b dc4646 2f6fdb 0e8fa8 2fd4e6 3ddc97 8fb6ff e0f2ea fbe3e3 e6eefc >/dev/null
"$T/ff" -y -i "$in" -i "$tmp/q.png" -r "$fps" -lavfi "[0:v]scale=$w:-2:flags=lanczos[x];[x][1:v]paletteuse=dither=none:diff_mode=rectangle" -loop 0 "$out"
rm -rf "$tmp"
stat -c "%s $out" "$out"
