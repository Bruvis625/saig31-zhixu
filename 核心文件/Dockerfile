FROM node:24-bookworm-slim
ENV PYTHONUNBUFFERED=1 PYTHONUTF8=1 PLAYWRIGHT_BROWSERS_PATH=/opt/chromium PATH="/opt/venv/bin:${PATH}"
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv fonts-noto-cjk ca-certificates \
 && python3 -m venv /opt/venv && pip install --no-cache-dir playwright==1.62.0 jsonschema \
 && playwright install --with-deps chromium && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server server
COPY web web
COPY contracts contracts
COPY cases cases
COPY package*.json ./
COPY database/schema.sql database/schema.sql
RUN mkdir -p database/runtime logs && chown -R node:node database/runtime logs
USER node
ENV SAIG_PORT=3131 SAIG_PUBLIC_DEMO=1 SAIG_NO_WARM=1 SAIG_VOICE=off
CMD ["node","--disable-warning=ExperimentalWarning","--import","./server/log.js","server/main.js"]
