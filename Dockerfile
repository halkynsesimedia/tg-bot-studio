# syntax=docker/dockerfile:1

# ============================================================================
# Stage 1: Dependencies
# Installs the full dependency tree (production + development) with optimal
# layer caching based on the manifest and lockfile only.
# Bun is pinned to the same version CI tests with (floating tags make builds
# and test runs diverge silently).
# ============================================================================
# GramJS (telegram) pulls websocket -> bufferutil/utf-8-validate native
# modules. Bun 1.4 on musl skips those installs and the packages have no musl
# prebuilds, so the unguarded require crashes the server on Alpine. The
# Debian base installs and loads their glibc prebuilds cleanly.
FROM oven/bun:1.5.0 AS deps
WORKDIR /app
COPY package.json bun.lock ./
# Both install stages run the package's postinstall (`prisma generate`),
# so the schema must be present in each of them.
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN bun install --frozen-lockfile --network-concurrency 4 --concurrent-scripts 1

# ============================================================================
# Stage 2: Builder
# Compiles the three build targets:
#   - React 19 Studio Panel            -> dist/client
#   - Telegram Mini App shell          -> dist/client-tma
#   - NestJS TypeScript backend        -> dist/server
# ============================================================================
FROM deps AS builder
WORKDIR /app
COPY . .
ENV NODE_ENV=production
RUN GOMAXPROCS=1 RAYON_NUM_THREADS=1 bun run build && bun run check:bundles

# ============================================================================
# Stage 3: Runner (Production)
# Debian image containing only production dependencies and compiled
# artifacts. Runs as the non-root `bun` user with a persistent data directory
# and a native HEALTHCHECK against /api/health.
# ============================================================================
FROM oven/bun:1.5.0 AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data \
    DB_PATH=/app/data/studio.sqlite

COPY package.json bun.lock ./
# Schema must exist before install: the package's own postinstall runs
# `prisma generate`, which fails without it (CI's docker job caught this).
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN bun install --production --frozen-lockfile --network-concurrency 4 --concurrent-scripts 1

COPY --from=builder /app/dist ./dist

# Install ffmpeg + python3 + yt-dlp for reliable YouTube MP4 video publishing
# (used directly or as automatic fallback when Cobalt returns empty/blocked streams).
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 ca-certificates curl \
    && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp \
    && rm -rf /var/lib/apt/lists/*

# The production install includes the matching Prisma CLI and datasource config.
RUN mkdir -p /app/data /app/keys /app/backups \
    && chown bun:bun /app/data /app/keys /app/backups \
    && chmod 700 /app/data /app/keys /app/backups

USER bun

EXPOSE 3000

# Debian slim ships no wget; probe the health endpoint with Bun itself so
# the check works on any base image.
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=10s \
    CMD ["bun", "-e", "await fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# Bun forwards SIGTERM/SIGINT to the process so NestJS shutdown hooks run and
# every active grammY bot in the pool is stopped cleanly. Pending versioned
# migrations are applied before boot (safe to re-run: deploy is idempotent).
CMD ["sh", "-c", "bun dist/server/database/startup-migrations.js && exec bun dist/server/main.js"]
