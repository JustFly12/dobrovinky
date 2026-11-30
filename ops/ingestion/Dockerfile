FROM node:22-bookworm-slim
WORKDIR /opt/dobrovinky
COPY package.json package-lock.json ./
# tsx is pinned in devDependencies and loads the worker's TypeScript at runtime.
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY lib/db/ ./lib/db/
COPY lib/ingestion/ ./lib/ingestion/
COPY lib/jokes/ ./lib/jokes/
COPY lib/joke-fit.ts lib/joke-fit-rules.json ./lib/
COPY lib/feed/release-clock.ts ./lib/feed/
COPY lib/images/reuse.ts ./lib/images/
COPY worker/index.mjs ./worker/
COPY worker/ingestion/ ./worker/ingestion/
USER node
CMD ["node", "--import", "tsx", "worker/index.mjs", "ingestion-tick", "--hosted"]
