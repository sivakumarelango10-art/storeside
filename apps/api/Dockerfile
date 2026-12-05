# Multi-stage Dockerfile for building both StoreSide Cloud Run services (`api` and `worker`)
# Build context MUST be repository root:
#   docker build -f apps/api/Dockerfile -t storeside-api .
# Public API command:    node apps/api/dist/main.js
# Private Worker cmd:    node apps/api/dist/worker.main.js

FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update && \
    apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/* && \
    corepack enable && \
    corepack prepare pnpm@12.25.1 --activate
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile --filter @storeside/api...

COPY apps/api ./apps/api
RUN pnpm --filter @storeside/api run prisma:generate && \
    PRISMA_GEN_DIR="$(node -e "const p = require('path'); console.log(p.dirname(p.dirname(require.resolve('.prisma/client/package.json', { paths: [p.dirname(require.resolve('@prisma/client/package.json', { paths: ['/app/apps/api'] }))] }))))")" && \
    cp -RL "$PRISMA_GEN_DIR" /tmp/dot-prisma
RUN pnpm --filter @storeside/api run build && \
    find /app/apps/api/dist -type f -name '*.map' -delete

FROM base AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --prod --frozen-lockfile --filter @storeside/api && \
    rm -rf /pnpm/store /root/.local/share/pnpm/store /root/.cache

COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /tmp/dot-prisma /tmp/dot-prisma
RUN TARGET_BASE="$(node -e "const p = require('path'); console.log(p.dirname(p.dirname(p.dirname(require.resolve('@prisma/client/package.json', { paths: ['/app/apps/api'] })))))")" && \
    rm -rf "$TARGET_BASE/.prisma" && \
    mv /tmp/dot-prisma "$TARGET_BASE/.prisma"

USER node
EXPOSE 8080
CMD ["node", "apps/api/dist/main.js"]
