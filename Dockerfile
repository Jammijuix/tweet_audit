# One container: the website is built to plain files and served by the backend.
FROM node:22-slim AS site
WORKDIR /site
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY scr/ scr/
COPY --from=site /site/out frontend/out
RUN useradd --create-home app
USER app
ENV APP_ENV=production PYTHONUNBUFFERED=1
# One worker, because the AI speed limit is shared inside a single process.
# Hosts allow about 30 seconds to stop, so long scans are ended after 15 and their results saved.
CMD ["sh", "-c", "exec uvicorn scr.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --timeout-graceful-shutdown 15"]
