#!/usr/bin/env bash
# gif.sh IN.mp4 OUT.gif WIDTH FPS COLORS DITHER [STATS]   (DITHER: bayer3 | bayer4 | sierra2_4a | none; STATS: diff | full)
set -euo pipefail
in=$1; out=$2; w=$3; fps=$4; colors=$5; d=${6:-bayer3}; stats=${7:-diff}
case "$d" in bayer*) dither="dither=bayer:bayer_scale=${d#bayer}" ;; *) dither="dither=$d" ;; esac
"$(dirname "$0")/ff" -y -i "$in" -r "$fps" \
  -vf "scale=$w:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=$colors:stats_mode=$stats[p];[b][p]paletteuse=$dither:diff_mode=rectangle" \
  -loop 0 "$out"
stat -c "%s $out" "$out"
