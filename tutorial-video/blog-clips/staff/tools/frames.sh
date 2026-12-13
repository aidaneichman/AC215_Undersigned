#!/usr/bin/env bash
# frames.sh IN.mp4 DIR FPS WIDTH -> DIR/0001.png ... (run under the render lock)
set -euo pipefail
D=/home/aadil/ac215/undersigned/ac215_Undersigned/tutorial-video/node_modules/@remotion/compositor-linux-x64-gnu
export LD_LIBRARY_PATH=$D
mkdir -p "$2"   # frames are overwritten in place
"$D/ffmpeg" -hide_banner -loglevel error -y -i "$1" -r "$3" -vf "scale=$4:-2:flags=lanczos" "$2/%04d.png"
