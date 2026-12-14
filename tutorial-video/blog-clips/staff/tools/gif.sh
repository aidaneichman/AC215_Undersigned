#!/usr/bin/env bash
# gif.sh IN.mp4 OUT.gif FPS WIDTH COLORS DITHER  -> a looping GIF (run under the render lock)
set -euo pipefail
D=/home/aadil/ac215/undersigned/ac215_Undersigned/tutorial-video/node_modules/@remotion/compositor-linux-x64-gnu
export LD_LIBRARY_PATH=$D
"$D/ffmpeg" -hide_banner -loglevel error -y -i "$1" -r "$3" \
  -vf "scale=$4:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=$5:stats_mode=diff[p];[b][p]paletteuse=dither=$6:diff_mode=rectangle" \
  -loop 0 "$2"
