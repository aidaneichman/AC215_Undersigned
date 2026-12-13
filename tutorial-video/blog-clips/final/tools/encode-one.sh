#!/usr/bin/env bash
# encode-one.sh NAME: capture/takes/NAME frames -> public/takes/NAME.mp4, meta -> src/takes/NAME.json (as capture/encode.sh, one take)
set -euo pipefail
cd /home/aadil/ac215/undersigned/blog-gifs/final
dir=capture/takes/$1
tools/ff -y -framerate 30 -i "$dir/%05d.jpg" -c:v libx264 -preset medium -crf 15 -pix_fmt yuv420p -g 15 -movflags +faststart "public/takes/$1.mp4"
cp "$dir/meta.json" "src/takes/$1.json"
echo "$1 $(du -h "public/takes/$1.mp4" | cut -f1)"
