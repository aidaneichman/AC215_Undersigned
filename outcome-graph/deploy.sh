#!/usr/bin/env bash
# Deploy Oversight to Cloud Run as a public link. Iris and the coach run on Claude via Vertex AI
# with the service account. Accounts: Google sign-in through Identity Platform, state in Cloud SQL
# (instance oversight-db). The database URL is read from .cloudsql-url (gitignored) and passed as an
# env var: the service account can't read Secret Manager until an Owner grants it
# roles/secretmanager.secretAccessor on oversight-database-url (kept in sync); then swap the env var
# for: --set-secrets "DATABASE_URL=oversight-database-url:latest"
# .firebase-web-key holds the browser sign-in key: public by design, restricted to our domains.
#   ./deploy.sh            (uses the gcloud project already configured)
set -euo pipefail
cd "$(dirname "$0")"
REGION=${REGION:-us-central1}
PROJECT=ac215-undersigned
WEB_KEY=$(cat .firebase-web-key)
# DB_SECRET=1 (default): the service reads the URL from Secret Manager. Needs the one-time grant
# of roles/secretmanager.secretAccessor on oversight-database-url to the service account.
# DB_SECRET=0: pass it as a plain env var from .cloudsql-url instead (visible in the console).
if [ "${DB_SECRET:-1}" = 1 ]; then DB_FLAG=(--set-secrets "DATABASE_URL=oversight-database-url:latest"); DB_ENV=""
else DB_FLAG=(); DB_ENV=",DATABASE_URL=$(cat .cloudsql-url)"; fi
# LLM_BACKEND=anthropic: Iris uses the Anthropic API key in Secret Manager (anthropic-api-key),
# a demo fallback while the project's Vertex Claude quota is 0.
# KEY_SECRET=0: pass the key as a plain env var from $ANTHROPIC_API_KEY instead (visible in the console),
# for when the service account has no access grant on anthropic-api-key yet.
if [ "${LLM_BACKEND:-vertex}" = anthropic ] && [ "${KEY_SECRET:-1}" = 0 ]; then
  [ -n "${ANTHROPIC_API_KEY:-}" ] || { echo "ANTHROPIC_API_KEY is empty" >&2; exit 1; }
  DB_ENV="$DB_ENV,ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY"
elif [ "${LLM_BACKEND:-vertex}" = anthropic ]; then
  if [ ${#DB_FLAG[@]} -gt 0 ]; then DB_FLAG=(--set-secrets "DATABASE_URL=oversight-database-url:latest,ANTHROPIC_API_KEY=anthropic-api-key:latest")
  else DB_FLAG=(--set-secrets "ANTHROPIC_API_KEY=anthropic-api-key:latest"); fi
fi

(cd web && npm ci --silent && npx vite build)

CTX=$(mktemp -d)
trap 'rm -rf "$CTX"' EXIT
cp -R Dockerfile pyproject.toml uv.lock src "$CTX"/
mkdir -p "$CTX/web"
cp -R web/dist "$CTX/web/"
# every built rule: its graph, details, excerpt vectors, and the excerpts table the store reads
# DATA: the DVC data folder (default ../data). From a worktree without data, point it at a checkout
# that has it, e.g. DATA=~/Downloads/ac215_Undersigned/data ./deploy.sh
DATA=${DATA:-../data}
[ -d "$DATA/derived/outcomes" ] || { echo "no rule data in $DATA/derived/outcomes (set DATA=...)" >&2; exit 1; }
mkdir -p "$CTX/raw/federal_register"
for G in $DATA/derived/outcomes/*/graph.json; do
  D=$(basename "$(dirname "$G")")
  mkdir -p "$CTX/data/outcomes/$D" "$CTX/data/responses/$D"
  cp $DATA/derived/outcomes/$D/{graph.json,details.json} "$CTX/data/outcomes/$D/"
  cp $DATA/derived/outcomes/$D/cites.json "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp $DATA/raw/$D/rtc/rtc.pdf "$CTX/data/outcomes/$D/" 2>/dev/null || true  # EPA's document, for citations
  cp $DATA/derived/outcomes/$D/excerpt_vec*.{npy,parquet} "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp $DATA/derived/outcomes/$D/{ask,rule}_vec_*.npy "$CTX/data/outcomes/$D/" 2>/dev/null || true
  cp $DATA/derived/responses/$D/entries.parquet "$CTX/data/responses/$D/"
  # no diff when the Federal Register did not print both the proposed and the final rule text
  cp $DATA/derived/responses/$D/rule_diff.parquet "$CTX/data/responses/$D/" 2>/dev/null || true
  # Platform pages: linker output, campaigns, letters, passages, and the rule text (section headings).
  cp $DATA/derived/outcomes/$D/linker.json "$CTX/data/outcomes/$D/" 2>/dev/null || true
  for SUB in campaigns letters passages analysis; do
    [ -d "$DATA/derived/$SUB/$D" ] && mkdir -p "$CTX/data/$SUB" && cp -R "$DATA/derived/$SUB/$D" "$CTX/data/$SUB/"
  done
  [ -d "$DATA/derived/model_links/$D" ] && mkdir -p "$CTX/data/model_links" && cp -R "$DATA/derived/model_links/$D" "$CTX/data/model_links/"
  [ -d "$DATA/raw/federal_register/$D" ] && cp -R "$DATA/raw/federal_register/$D" "$CTX/raw/federal_register/"
  echo "packed $D"
done

gcloud run deploy outcome-graph --source "$CTX" --region "$REGION" \
  --allow-unauthenticated --memory 2Gi --cpu 1 --min-instances 0 --max-instances 2 --timeout 300 \
  --add-cloudsql-instances "$PROJECT:$REGION:oversight-db" \
  --set-env-vars "AGENT=${AGENT:-1},LLM_BACKEND=${LLM_BACKEND:-vertex},GOOGLE_CLOUD_PROJECT=$PROJECT,VERTEX_REGION=global,CLAUDE_MODEL=claude-sonnet-5-5,TTS_VOICE=en-US-Chirp3-HD-Aoede,FIREBASE_PROJECT=$PROJECT,FIREBASE_AUTH_DOMAIN=$PROJECT.firebaseapp.com,FIREBASE_API_KEY=$WEB_KEY,ADMIN_EMAILS=${ADMIN_EMAILS:-},PUBLIC_URL=https://outcome-graph-658318685216.us-central1.run.app$DB_ENV" ${DB_FLAG[@]+"${DB_FLAG[@]}"}
