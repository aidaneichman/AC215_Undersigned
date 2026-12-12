#!/usr/bin/env bash
# The autoscaling demo: record replicas, put read-only load on the site, then let it go quiet so
# the HPA scales back down. Writes everything to infra/loadtest/results/<time>/.
# Usage: infra/loadtest/run.sh [HOST] [USERS] [LOAD_MINUTES] [QUIET_MINUTES]
set -euo pipefail
cd "$(dirname "$0")"
HOST=${1:-https://k8s.undersigned.me}
USERS=${2:-40}
LOAD=${3:-5}
QUIET=${4:-4}
OUT=results/$(date +%Y%m%d-%H%M)
mkdir -p "$OUT"

./record_replicas.sh "$OUT/replicas.csv" $(( (LOAD + QUIET) * 60 + 60 )) &
REC=$!
sleep 60  # a minute of the resting state first
uvx --from 'locust>=2.30' locust -f locustfile.py --headless --host "$HOST" \
  -u "$USERS" -r 4 -t "${LOAD}m" --csv "$OUT/locust" --csv-full-history --only-summary
wait $REC
uv run --project .. --with matplotlib python plot.py "$OUT"
echo "results in $OUT"
