FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TZ=Asia/Shanghai

# pdftoppm (poppler-utils) renders source-span images; tzdata keeps timestamps
# stable on Render; ca-certificates is required for Supabase/S3 HTTPS.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        poppler-utils \
        ca-certificates \
        tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY services/backend /app/services/backend
COPY scripts /app/scripts
RUN pip install /app/services/backend

WORKDIR /app/services/backend
RUN mkdir -p /app/var/storage /app/var/logs /app/var/reports /app/var/uploads-tmp

EXPOSE 8010
# Render injects PORT; local Docker keeps 8010.
CMD ["sh", "-c", "python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8010}"]
