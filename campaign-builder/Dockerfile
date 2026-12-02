FROM python:3.12-slim-bookworm

ENV UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    FASTEMBED_CACHE_PATH=/opt/models

RUN pip install --no-cache-dir uv
WORKDIR /app
# The versions in uv.lock, the ones the tests ran on. No pytest or ruff in the image.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
# The meaning pass's model is part of the image, so the container needs no download at run time.
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5')"
COPY src/ ./src/
CMD ["python", "src/main.py"]
