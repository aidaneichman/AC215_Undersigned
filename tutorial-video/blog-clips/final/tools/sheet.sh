#!/usr/bin/env bash
# Contact sheet with capture/sheet.mjs (Windows Chrome): sheet.sh OUT.jpg COLS img1 img2 ...
set -euo pipefail
out=$1; cols=$2; shift 2
args=(); for f in "$@"; do args+=("$(wslpath -w "$(realpath "$f")")"); done
touch "$out"; o=$(wslpath -w "$(realpath "$out")")
cd /home/aadil/ac215/undersigned/blog-gifs/final/capture
"/mnt/c/Program Files/nodejs/node.exe" "$(wslpath -w sheet.mjs)" "$o" "$cols" "${args[@]}" 2>&1 | grep -v "UNC\|CMD.EXE\|Defaulting" || true
