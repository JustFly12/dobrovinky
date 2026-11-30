FROM node:22-bookworm-slim
WORKDIR /opt/dobrovinky
COPY package.json package-lock.json ./
# tsx is pinned in devDependencies and loads the worker's TypeScript at runtime.
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY lib/db/ ./lib/db/
COPY lib/ingestion/ ./lib/ingestion/
COPY lib/jokes/ ./lib/jokes/
COPY lib/joke-fit.ts lib/joke-fit-rules.json ./lib/
COPY lib/feed/ ./lib/feed/
COPY lib/images/ ./lib/images/
COPY app/categories.ts ./app/
COPY worker/index.mjs ./worker/
COPY worker/ingestion/ ./worker/ingestion/
COPY worker/editorial/ ./worker/editorial/
COPY worker/images/ ./worker/images/
COPY worker/publication/ ./worker/publication/
USER node
CMD ["node", "--import", "tsx", "worker/index.mjs", "news-tick", "--hosted"]
