#!/bin/sh
# Pack a rule's analysis bundle for the local stack and its browser tests (Dockerfile.local).
# Run it after analysis_build.py, from outcome-graph/:
#   demo/pack_analysis.sh ~/Downloads/ac215_Undersigned/data/derived/analysis EPA-HQ-OW-2022-0801
# The issue vectors stay out: nothing in the app reads them, and they are most of the size.
set -e
COPYFILE_DISABLE=1 tar --no-xattrs --exclude issue_vecs.npy -czf "$(dirname "$0")/analysis.tgz" -C "$1" "$2"
