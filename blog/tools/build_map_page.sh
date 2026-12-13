#!/usr/bin/env bash
# Build the blog's read-only copy of the Oversight map page (rule.html) with Vite.
#
# Takes the page's source from the showcase-calm branch, loads blog/widgets/map-shim.js before the
# page's own code, and writes the built page to blog/undersigned/map/ (index.html and assets/).
# The data comes separately from blog/tools/build_map.py, into blog/undersigned/map/data/.
#
# Usage:  blog/tools/build_map_page.sh /path/to/checkout
# The checkout must have origin/showcase-calm fetched and npm packages installed in
# outcome-graph/web/node_modules.

set -euo pipefail

CHECKOUT="$(cd "${1:?Usage: $0 /path/to/checkout}" && pwd)"
BLOG="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$BLOG/undersigned/map"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export PATH="$HOME/.local/share/node-linux/bin:$PATH"

git -C "$CHECKOUT" archive origin/showcase-calm outcome-graph/web | tar -x -C "$WORK"
WEB="$WORK/outcome-graph/web"
ln -s "$CHECKOUT/outcome-graph/web/node_modules" "$WEB/node_modules"
mkdir -p "$WEB/public"
cp "$BLOG/widgets/map-shim.js" "$WEB/public/embed-shim.js"
sed -i 's#<head>#<head>\n  <script src="./embed-shim.js"></script>#' "$WEB/rule.html"

cat > "$WEB/vite.embed.config.js" <<'EOF'
import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 2000, rollupOptions: { input: "rule.html" } },
});
EOF

(cd "$WEB" && node node_modules/vite/bin/vite.js build --config vite.embed.config.js)

rm -rf "$OUT/assets" "$OUT/index.html" "$OUT/embed-shim.js"
mkdir -p "$OUT"
cp -r "$WEB/dist/assets" "$OUT/"
cp "$WEB/dist/embed-shim.js" "$OUT/"
cp "$WEB/dist/rule.html" "$OUT/index.html"
echo "Built $OUT/index.html"
