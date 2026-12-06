# The digest identifies the linux/amd64 image manifest, not a mutable tag.
FROM --platform=linux/amd64 node:22-bookworm-slim@sha256:d20a7b8b4184bf74fe77499b5460a3d69e582bc733d50287e40c3fe791764851 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
ARG DOBROVINKY_PREFIX_PREVIEW=1
RUN DOBROVINKY_STANDALONE=1 DOBROVINKY_PREFIX_PREVIEW=$DOBROVINKY_PREFIX_PREVIEW npm run build -- --webpack

FROM --platform=linux/amd64 node:22-bookworm-slim@sha256:d20a7b8b4184bf74fe77499b5460a3d69e582bc733d50287e40c3fe791764851 AS reader
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3218
WORKDIR /app
RUN groupadd --system --gid 10001 reader && useradd --system --uid 10001 --gid reader --no-create-home reader
COPY --from=build --chown=10001:10001 /app/.next/standalone ./
COPY --from=build --chown=10001:10001 /app/.next/static ./.next/static
COPY --from=build --chown=10001:10001 /app/public ./public
USER 10001:10001
EXPOSE 3218
CMD ["node", "server.js"]
