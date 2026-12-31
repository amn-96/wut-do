# docker build -t wutdo-hub .   (or docker compose build; see compose.yaml)
# The Pokédex fetches a sprite per Pokémon, so it has a stage of its own that only reruns when its builder changes.
FROM node:24-alpine AS pokedex
WORKDIR /app
COPY packages/core/src/pokedex/build.ts packages/core/src/pokedex/
COPY scripts/build-pokedex.ts scripts/
RUN DEX_CACHE_DIR=/pokedex node scripts/build-pokedex.ts

FROM node:24-alpine AS build
WORKDIR /app
# The other workspaces' manifests keep the lockfile consistent. The admin page (web) is built here; the hub runs its TypeScript
# source (and core's) through tsx, so only production dependencies are installed for the final image.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json packages/core/
COPY packages/web/package.json packages/web/tsconfig.json packages/web/vite.hub.config.ts packages/web/hub.html packages/web/app.html packages/web/
COPY packages/server/package.json packages/server/
RUN npm ci -w @wutdo/web --ignore-scripts
COPY packages/core/src packages/core/src
COPY scripts/subset-icons.mjs scripts/build-pokedex.ts scripts/
COPY packages/web/public-hub packages/web/public-hub
COPY packages/web/src packages/web/src
# Shown on the app's About page.
COPY VERSION ./
COPY --from=pokedex /pokedex /pokedex
RUN DEX_CACHE_DIR=/pokedex npm run build:hub -w @wutdo/web
RUN rm -rf node_modules && npm ci --omit=dev -w @wutdo/server --ignore-scripts

# Debian, not Alpine: Alpine's musl issues syscalls (pwritev2) that Chromium's own seccomp sandbox policy kills, so the renderer
# crashes with the sandbox on and Alpine would force --no-sandbox.
FROM node:24-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation \
 && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man
ENV NODE_ENV=production CHROMIUM_PATH=/usr/bin/chromium HOME=/tmp HOST=0.0.0.0 DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY packages/core/package.json packages/core/
COPY packages/core/src packages/core/src
COPY packages/server/package.json packages/server/
COPY packages/server/src packages/server/src
COPY --from=build /app/packages/web/dist-hub packages/web/dist-hub
RUN mkdir /data && chown node /data
VOLUME /data
RUN printf '#!/bin/sh\ncd /app && exec node --import tsx packages/server/src/wh.ts "$@"\n' > /usr/local/bin/wh && chmod +x /usr/local/bin/wh
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["node", "--import", "tsx", "packages/server/src/index.ts"]
