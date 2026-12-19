FROM python:3.13-slim AS runtime
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HF_HOME=/app/cache/huggingface TIKTOKEN_CACHE_DIR=/app/cache/tiktoken
RUN useradd --create-home slaw && mkdir -p /app/cache /app/data && chown slaw:slaw /app/cache /app/data
COPY requirements.txt .
# Use CPU wheels so the reranker does not pull the CUDA runtime.
RUN --mount=type=cache,target=/root/.cache/pip pip install --index-url https://download.pytorch.org/whl/cpu torch
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt
COPY app app
USER slaw
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM runtime AS test
USER root
COPY requirements-dev.txt pytest.ini ./
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements-dev.txt
COPY tests tests
USER slaw
CMD ["python", "-m", "pytest", "-p", "no:cacheprovider"]
