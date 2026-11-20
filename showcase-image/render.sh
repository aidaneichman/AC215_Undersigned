#!/usr/bin/env bash
# Render one design to Undersigned.png (1600x900).
# Usage: ./render.sh 02-magnifier
# Needs Google Chrome and python3 with Pillow (pip install pillow).
set -euo pipefail
dir="$(cd "$1" && pwd)"
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
tmp="$(mktemp -d)"
"$chrome" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$tmp" \
  --window-size=1600,1200 --virtual-time-budget=4000 \
  --screenshot="$dir/Undersigned.png" "file://$dir/index.html" 2>/dev/null
# headless Chrome screenshots the whole 1600x1200 window; keep the top 1600x900
python3 -c "from PIL import Image; p='$dir/Undersigned.png'; Image.open(p).convert('RGB').crop((0,0,1600,900)).save(p)"
rm -rf "$tmp"
echo "wrote $dir/Undersigned.png"
