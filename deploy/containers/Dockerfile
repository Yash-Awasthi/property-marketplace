# Two images from one file, built in the root of the repository:
#   docker build -f deploy/containers/Dockerfile --target server -t marketplace-server .
#   docker build -f deploy/containers/Dockerfile --target web -t marketplace-web .
FROM node:26-trixie-slim AS base
RUN npm install -g pnpm@12.30.1 && npm cache clean --force
WORKDIR /srv/marketplace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM base AS server-packages
RUN pnpm install --frozen-lockfile --prod --filter server

FROM base AS web-packages
RUN pnpm install --frozen-lockfile --prod --filter web

FROM base AS web-build
RUN pnpm install --frozen-lockfile --filter web
COPY apps/web apps/web
COPY docs/legal docs/legal
# These are fixed at build (apps/web/astro.config.mjs). The browser sees all of them, so none is a secret.
ARG SITE_URL SITE_NAME BUILD_ID MAP_SUPPLIER MAP_KEY STORE_PUBLIC_URL STORE_ENDPOINT
RUN pnpm --filter web build

FROM node:26-trixie-slim AS server
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg tini && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/marketplace
COPY --from=server-packages /srv/marketplace ./
COPY apps/server/src apps/server/src
COPY database database
RUN mkdir -p /var/lib/marketplace/files /var/log/marketplace /backup && chown -R node:node /var/lib/marketplace /var/log/marketplace /backup
ENV NODE_ENV=production VIDEO_CONVERTER=/usr/bin/ffmpeg FILES_DIR=/var/lib/marketplace/files LOG_DIR=/var/log/marketplace
USER node
WORKDIR /srv/marketplace/apps/server
# Helper programs of the media worker leave processes behind when they are stopped, and tini collects them.
ENTRYPOINT ["tini", "--"]
CMD ["node", "src/api.ts"]

FROM node:26-trixie-slim AS web
WORKDIR /srv/marketplace
COPY --from=web-packages /srv/marketplace ./
COPY --from=web-build /srv/marketplace/apps/web/dist apps/web/dist
COPY apps/web/start.mjs apps/web/
COPY docs/legal docs/legal
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4311
USER node
WORKDIR /srv/marketplace/apps/web
CMD ["node", "start.mjs"]
