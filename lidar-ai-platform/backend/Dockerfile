FROM python:3.11-slim

WORKDIR /app

# System libraries required by Open3D headless rendering / geometry
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend /app/backend
COPY models /app/models
RUN mkdir -p /app/data/uploads /app/data/exports /app/data/meshes

WORKDIR /app/backend
ENV DATA_DIR=/app/data
ENV MODELS_DIR=/app/models
ENV PORT=8000

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
