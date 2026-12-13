#!/usr/bin/env bash
# Render the blog post the way the course site will show it.
#
# Copies blog/undersigned/ into a local clone of Harvard-IACS/AC215-Projects, runs the
# course's own check on it, counts the words, and renders the whole site with Quarto.
#
# Needs: a clone of https://github.com/Harvard-IACS/AC215-Projects, Quarto 1.11.9
# (the version the course check uses) and Python 3 with PyYAML.
#
# Usage:  blog/preview.sh /path/to/AC215-Projects
# Result: /path/to/AC215-Projects/_site/projects/ac215-fall-2026/undersigned/index.html

set -euo pipefail

if [ $# -ne 1 ]; then
    echo "Usage: $0 /path/to/AC215-Projects" >&2
    exit 1
fi

site="$(cd "$1" && pwd)"
post="$(cd "$(dirname "$0")" && pwd)/undersigned"
target="$site/projects/ac215-fall-2026/undersigned"

if [ ! -f "$site/_quarto.yml" ]; then
    echo "$site does not look like a clone of AC215-Projects (no _quarto.yml)." >&2
    exit 1
fi

echo "Copying $post to $target"
rm -rf "$target"
cp -r "$post" "$target"

echo
echo "Running the course check"
(cd "$site" && python3 scripts/check_projects.py)

echo
echo "Words of text, without front matter, comments, figures or widgets (aim for 600 to 800):"
python3 - "$target/index.qmd" <<'EOF'
import re
import sys

text = open(sys.argv[1], encoding="utf-8").read()
body = text.split("\n---\n", 1)[1]
body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
body = re.sub(r"```\{=html\}.*?```", "", body, flags=re.S)  # embedded widgets
body = re.sub(r"!\[.*?\]\([^)]*\)(\{[^}]*\})?", "", body, flags=re.S)  # figures: caption and alt text
body = re.sub(r"\]\([^)]*\)", "]", body)  # link addresses
body = re.sub(r"^:::.*$", "", body, flags=re.M)  # tabset and callout fences
print(len(body.split()))
EOF

echo
echo "Rendering the site"
(cd "$site" && quarto render)

echo
echo "Open: $site/_site/projects/ac215-fall-2026/undersigned/index.html"
