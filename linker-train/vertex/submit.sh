#!/usr/bin/env bash
# Build the training image in Cloud Build, push it to Artifact Registry and start one Vertex AI
# custom job on a T4. Nothing is built on the laptop.
#
#   vertex/submit.sh in                 # train on every docket's training comments
#   vertex/submit.sh lodo               # one model per held-out docket
#   GPU=none vertex/submit.sh in        # CPU machine, for a project with no GPU quota yet
#
# Needs: gcloud logged in (gcloud auth login) on the ac215-undersigned project, and the frozen set in the bucket
# (dvc push, or gsutil -m cp -r data/linking gs://ac215-undersigned-data/linking).
# The W&B key is read from your environment or ../.env and passed to the job as an env var.
set -euo pipefail
cd "$(dirname "$0")/.."

MODE="${1:-in}"
PROJECT="${GCP_PROJECT:-ac215-undersigned}"
REGION="${REGION:-us-central1}"
BUCKET="${BUCKET:-ac215-undersigned-data}"
GPU="${GPU:-NVIDIA_TESLA_T4}"
REPO="${REGION}-docker.pkg.dev/${PROJECT}/undersigned"
COMMIT="$(git rev-parse --short HEAD)"
IMAGE="${REPO}/linker-train:${COMMIT}"
RUN="${MODE}-$(date +%m%d-%H%M)"

if [ -z "${WANDB_API_KEY:-}" ] && [ -f ../.env ]; then
  WANDB_API_KEY="$(grep -E '^WANDB_API_KEY=' ../.env | cut -d= -f2- | tr -d '"')"
fi

gcloud artifacts repositories describe undersigned --location "$REGION" --project "$PROJECT" >/dev/null 2>&1 \
  || gcloud artifacts repositories create undersigned --repository-format docker --location "$REGION" --project "$PROJECT"
if ! gcloud artifacts docker images describe "$IMAGE" >/dev/null 2>&1; then
  gcloud builds submit --project "$PROJECT" --region "$REGION" --tag "$IMAGE" --timeout 40m --machine-type e2-highcpu-8 .
fi

JOB="$(mktemp)"
sed -e "s|IMAGE|${IMAGE}|" -e "s|MODE|${MODE}|" -e "s|RUN|${RUN}|g" -e "s|BUCKET|${BUCKET}|g" \
    -e "s|COMMIT|${COMMIT}|" -e "s|WANDB_KEY|${WANDB_API_KEY:-}|" vertex/job.yaml > "$JOB"
if [ "$GPU" = none ]; then
  sed -i.bak -e '/accelerator/d' -e 's|machineType: .*|machineType: n1-highcpu-16|' "$JOB" && rm -f "$JOB.bak"
else
  sed -i.bak "s|acceleratorType: .*|acceleratorType: ${GPU}|" "$JOB" && rm -f "$JOB.bak"
fi
gcloud ai custom-jobs create --project "$PROJECT" --region "$REGION" \
  --display-name "linker-${RUN}" --config "$JOB"
rm -f "$JOB"
echo "Output: gs://${BUCKET}/linker-runs/${RUN}/"
