#!/bin/sh
# Run the whole app on your own machine, from the sample data in this folder. Needs uv and Node 22.12+.
#   outcome-graph/demo/run.sh
# Sign-in is pretend and nothing is shared. Iris and the Copilot use your own Claude Code login if you
# have one; without it every page still works, they just can't write.
set -e
cd "$(dirname "$0")/.."
PORT=${PORT:-8090}
ROOT=demo/.run
rm -rf "$ROOT"
mkdir -p "$ROOT/data/outcomes" "$ROOT/data/model_links" "$ROOT/data/analysis"
tar xzf demo/extras.tgz -C "$ROOT"
tar xzf demo/outcomes.tgz -C "$ROOT/data/outcomes"
tar xzf demo/model_links.tgz -C "$ROOT/data/model_links"
tar xzf demo/analysis.tgz -C "$ROOT/data/analysis"
uv sync --quiet
(cd web && npm ci --no-audit --no-fund --silent && npx vite build --logLevel warn)
command -v claude >/dev/null 2>&1 && AGENT=1 || AGENT=0
unset ANTHROPIC_API_KEY
echo "Open http://127.0.0.1:$PORT (staff side: http://127.0.0.1:$PORT/rule/LCRI/workspace?as=Aadil)"
OUTCOME_DATA_ROOT="$PWD/$ROOT/data" DEV_TEAMS=1 AGENT=$AGENT LLM_BACKEND=cli CLI_MODEL=claude-sonnet-5-5 \
  exec uv run uvicorn server:app --app-dir src --port "$PORT"
