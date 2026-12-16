# Build from the repo root: docker build -f packages/server/Dockerfile -t guide-shelf-hub .
FROM node:24-alpine AS build
WORKDIR /app
# The other workspaces' manifests keep the lockfile consistent; only the server's dependencies are installed.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/web/package.json packages/web/
COPY packages/server/package.json packages/server/
RUN npm ci -w @guide-shelf/server --ignore-scripts
COPY packages/server/tsconfig.json packages/server/tsconfig.build.json packages/server/
COPY packages/server/src packages/server/src
RUN npm run build -w @guide-shelf/server \
 && npm prune --omit=dev -w @guide-shelf/server

# Debian, not Alpine: Alpine's musl issues syscalls (pwritev2) that Chromium's own seccomp sandbox policy kills, so the renderer
# crashes with the sandbox on and Alpine would force --no-sandbox.
FROM node:24-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation \
 && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man
ENV NODE_ENV=production CHROMIUM_PATH=/usr/bin/chromium HOME=/tmp HOST=0.0.0.0 DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/server/dist dist
COPY packages/server/package.json package.json
RUN mkdir /data && chown node /data
VOLUME /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["node", "dist/index.js"]
