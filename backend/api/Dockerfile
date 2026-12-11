FROM python:3.11-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install backend Python dependencies
COPY backend/api/requirements.txt ./backend/api/requirements.txt
RUN pip install --no-cache-dir -r ./backend/api/requirements.txt

# Copy backend API and sibling agent/provider modules imported via repo root
COPY agents ./agents
COPY backend/ai-service ./backend/ai-service
COPY backend/api ./backend/api

WORKDIR /app/backend/api

# Expose backend port
EXPOSE 8000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:8000/v1/health || exit 1

# Launch FastAPI server
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
