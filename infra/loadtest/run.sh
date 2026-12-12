#!/usr/bin/env bash
# The autoscaling demo: record replicas, put read-only load on the site, then let it go quiet so
# the HPA scales back down. It stops early if undersigned.me slows down or fails.
# Writes everything to infra/loadtest/results/<time>/.
# Usage: infra/loadtest/run.sh [HOST] [USERS] [LOAD_MINUTES] [QUIET_MINUTES]
set -euo pipefail
cd "$(dirname "$0")"
HOST=${1:-https://k8s.undersigned.me}
USERS=${2:-80}
LOAD=${3:-5}
QUIET=${4:-4}
OUT=results/$(date +%Y%m%d-%H%M)
mkdir -p "$OUT"

./record_replicas.sh "$OUT/replicas.csv" $(( (LOAD + QUIET) * 60 + 60 )) &
REC=$!
trap 'kill $REC 2>/dev/null || true' EXIT
sleep 60  # a minute of the resting state first
export GUARD_LOG=$OUT/live.csv
STATUS=0
uvx --from 'locust>=2.30' locust -f locustfile.py --headless --host "$HOST" \
  -u "$USERS" -r 4 -t "${LOAD}m" --csv "$OUT/locust" --csv-full-history --only-summary || STATUS=$?
[ $STATUS = 2 ] && { echo "stopped early to protect the live site, see $OUT/live.csv" >&2; exit 2; }
wait $REC
uv run --project .. --with matplotlib python plot.py "$OUT"
echo "results in $OUT"
