# The digest pins the linux/amd64 manifest used by the separate preview.
FROM --platform=linux/amd64 node:22-bookworm-slim@sha256:d20a7b8b4184bf74fe77499b5460a3d69e582bc733d50287e40c3fe791764851
WORKDIR /app
COPY package.json package-lock.json ./
# tsx is the pinned runtime loader; scripts are deliberately disabled.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY lib/db/ ./lib/db/
COPY lib/ingestion/ ./lib/ingestion/
COPY lib/jokes/ ./lib/jokes/
COPY lib/joke-fit.ts lib/joke-fit-rules.json ./lib/
COPY lib/feed/ ./lib/feed/
COPY lib/images/ ./lib/images/
COPY lib/web/ ./lib/web/
COPY app/categories.ts ./app/
COPY worker/index.mjs ./worker/
COPY worker/ingestion/ ./worker/ingestion/
COPY worker/editorial/ ./worker/editorial/
COPY worker/images/ ./worker/images/
COPY worker/publication/ ./worker/publication/
COPY worker/operations/ ./worker/operations/
COPY worker/jokes/ ./worker/jokes/
COPY scripts/db/migrate.ts ./scripts/db/migrate.ts
COPY db/migrations/ ./db/migrations/
COPY ops/hetzner/worker-entrypoint.sh /usr/local/bin/dobrovinky-worker
COPY ops/hetzner/maintenance-gate.sh /usr/local/bin/dobrovinky-maintenance
RUN command -v flock && chmod 0555 /usr/local/bin/dobrovinky-worker /usr/local/bin/dobrovinky-maintenance
USER node
ENTRYPOINT ["/usr/local/bin/dobrovinky-worker"]

CMD []
