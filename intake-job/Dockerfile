# The rule intake job: finds an approved rule's response document and, when the build is approved too,
# builds its map. One image with every step (jobs/pipeline.py runs each in its own environment).
# Build from the repository root with intake-job/cloudbuild.yaml. How to run it: docs/intake-setup.md.
FROM python:3.12-slim-bookworm

# pdftotext reads the response document; tesseract reads scanned comment attachments.
RUN apt-get update && apt-get install -y --no-install-recommends \
        poppler-utils tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv
WORKDIR /app

# One environment per project, from its lock file, before the code so that a code change is quick.
COPY response-index/pyproject.toml response-index/uv.lock response-index/
COPY data-collector/pyproject.toml data-collector/uv.lock data-collector/
COPY data-processor/pyproject.toml data-processor/uv.lock data-processor/
COPY outcome-graph/pyproject.toml outcome-graph/uv.lock outcome-graph/
RUN for p in response-index data-collector data-processor outcome-graph; do \
        uv sync --project "$p" --frozen --no-dev --no-install-project --no-cache || exit 1; done

# The embedding model and its tokenizer, so a run downloads neither.
ENV FASTEMBED_CACHE_PATH=/app/models BGE_TOKENIZER_PATH=/app/models/bge/tokenizer.json
RUN outcome-graph/.venv/bin/python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5')"

COPY response-index/src response-index/src
COPY data-collector/src data-collector/src
COPY data-processor/src data-processor/src
COPY data-processor/fetch_tokenizer.py data-processor/
RUN data-processor/.venv/bin/python data-processor/fetch_tokenizer.py --out "$BGE_TOKENIZER_PATH"
COPY outcome-graph/src outcome-graph/src
# Read only when DOCKET_DIR is set (docs/intake-setup.md, step 10). It uses outcome-graph's environment.
COPY docket-adapter/src docket-adapter/src

# UV_NO_SYNC: "uv run" uses the environments above as they are.
ENV UV_NO_SYNC=1 PYTHONUNBUFFERED=1 BATCH_BACKEND=vertex DATA_DIR=/app/data
ENTRYPOINT ["uv", "run", "--project", "outcome-graph", "python", "outcome-graph/src/jobs/process_request.py"]
CMD ["--approved"]
