# syntax=docker/dockerfile:1
# Tally web app: one Node process with SQLite on a persistent volume at /data.
# Build from the repo root:  docker build -t tally .

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

# ── Build ────────────────────────────────────────────────────────────────────
FROM base AS build
WORKDIR /repo
# Manifests first, so dependency installs are cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/core/package.json packages/core/
COPY packages/telegram/package.json packages/telegram/
# Only the web app and the packages it uses (not the Expo app).
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "web..."
COPY packages packages
COPY apps/web apps/web
# The public address, for the absolute links (canonical, og:url, og:image) in
# pages built ahead of time, like the home page. Pages built per request read
# APP_URL at run time instead. Without it, those links say localhost.
ARG APP_URL
RUN pnpm --filter web build

# ── Run ──────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
# The standalone server (with traced node_modules), plus static files and the admin scripts.
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
COPY --from=build --chown=node:node /repo/apps/web/scripts ./apps/web/scripts
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/sign-in').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
