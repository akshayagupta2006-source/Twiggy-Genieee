# syntax=docker/dockerfile:1

FROM node:24-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS builder
COPY package.json package-lock.json tsconfig.base.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY mcp-server/package.json mcp-server/package.json
COPY worker/package.json worker/package.json
COPY evals/package.json evals/package.json

RUN npm ci --workspace=backend --workspace=worker --include-workspace-root

COPY backend ./backend
COPY worker ./worker
RUN npm --workspace=backend run prisma:generate && npm --workspace=backend run build && npm --workspace=worker run build

FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY mcp-server/package.json mcp-server/package.json
COPY worker/package.json worker/package.json
COPY evals/package.json evals/package.json

RUN npm ci --omit=dev --workspace=backend --workspace=worker --include-workspace-root && npm cache clean --force

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/backend/package.json ./backend/package.json
COPY --from=prod-deps /app/worker/package.json ./worker/package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/worker/dist ./worker/dist

RUN chown -R node:node /app
USER node

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "import('ioredis').then(({Redis})=>{const r=new Redis(process.env.REDIS_URL||'redis://redis:6379');return r.ping().then(()=>r.quit()).then(()=>process.exit(0));}).catch(()=>process.exit(1))"

CMD ["node", "worker/dist/index.js"]
