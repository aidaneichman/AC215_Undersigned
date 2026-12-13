#!/usr/bin/env bash
# Every 10 seconds, write the HPA's CPU reading and the Deployment's replica counts to a CSV.
# Usage: record_replicas.sh OUT.csv SECONDS
set -euo pipefail
OUT=$1
END=$(( $(date +%s) + $2 ))
echo "time,cpu_percent,desired,ready" > "$OUT"
while [ "$(date +%s)" -lt "$END" ]; do
  CPU=$(kubectl -n oversight get hpa oversight \
    -o jsonpath='{.status.currentMetrics[0].containerResource.current.averageUtilization}')
  DESIRED=$(kubectl -n oversight get deploy oversight -o jsonpath='{.spec.replicas}')
  READY=$(kubectl -n oversight get deploy oversight -o jsonpath='{.status.readyReplicas}')
  echo "$(date +%s),${CPU:-},${DESIRED:-0},${READY:-0}" >> "$OUT"
  sleep 10
done
