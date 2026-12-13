#!/usr/bin/env bash
# Build Oversight's image for the cluster and push it to Artifact Registry with Cloud Build.
# The rule data comes from gs://ac215-undersigned-data/oversight/data/, which has the layout of a
# local data/ folder. The packing below is the same as in outcome-graph/deploy.sh.
# Prints the image by digest at the end; put that in the stack with
#   pulumi config set oversightImage <image@sha256:...>
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PROJECT=${PROJECT:-ac215-undersigned}
IMAGE=${IMAGE:-us-central1-docker.pkg.dev/$PROJECT/undersigned/outcome-graph}
TAG=${TAG:-$(git -C "$ROOT" rev-parse --short HEAD)}
BUCKET_DATA=${BUCKET_DATA:-gs://ac215-undersigned-data/oversight/data}

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
DATA=$WORK/data
CTX=$WORK/ctx
mkdir -p "$DATA" "$CTX"

gcloud storage rsync -r "$BUCKET_DATA" "$DATA" --quiet

cd "$ROOT/outcome-graph"
(cd web && npm ci --silent && npx vite build)

cp -R Dockerfile pyproject.toml uv.lock src "$CTX"/
mkdir -p "$CTX/web"
cp -R web/dist "$CTX/web/"
mkdir -p "$CTX/raw/federal_register"
for G in "$DATA"/derived/outcomes/*/graph.json; do
  D=$(basename "$(dirname "$G")")
  mkdir -p "$CTX/data/outcomes/$D" "$CTX/data/responses/$D"
  cp "$DATA"/derived/outcomes/$D/{graph.json,details.json} "$CTX/data/outcomes/$D/"
  cp "$DATA"/derived/outcomes/$D/cites.json "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp "$DATA"/raw/$D/rtc/rtc.pdf "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp "$DATA"/derived/outcomes/$D/excerpt_vec*.{npy,parquet} "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp "$DATA"/derived/outcomes/$D/{ask,rule}_vec_*.npy "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp "$DATA"/derived/responses/$D/entries.parquet "$CTX/data/responses/$D/"
  cp "$DATA"/derived/responses/$D/rule_diff.parquet "$CTX/data/responses/$D/" 2>/dev/null || true
  cp "$DATA"/derived/outcomes/$D/linker.json "$CTX/data/outcomes/$D/" 2>/dev/null || true
  for SUB in campaigns letters passages analysis model_links; do
    [ -d "$DATA/derived/$SUB/$D" ] && mkdir -p "$CTX/data/$SUB" && cp -R "$DATA/derived/$SUB/$D" "$CTX/data/$SUB/"
  done
  [ -d "$DATA/raw/federal_register/$D" ] && cp -R "$DATA/raw/federal_register/$D" "$CTX/raw/federal_register/"
  echo "packed $D"
done

gcloud builds submit "$CTX" --project "$PROJECT" --region us-central1 --tag "$IMAGE:$TAG"
DIGEST=$(gcloud artifacts docker images describe "$IMAGE:$TAG" --format='value(image_summary.digest)')
echo "$IMAGE@$DIGEST"
