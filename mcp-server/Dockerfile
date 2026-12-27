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

RUN npm ci --workspace=backend --workspace=mcp-server --include-workspace-root

COPY backend ./backend
COPY mcp-server ./mcp-server
RUN npm --workspace=backend run prisma:generate && npm --workspace=backend run build && npm --workspace=mcp-server run build

FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY mcp-server/package.json mcp-server/package.json
COPY worker/package.json worker/package.json
COPY evals/package.json evals/package.json

RUN npm ci --omit=dev --workspace=backend --workspace=mcp-server --include-workspace-root && npm cache clean --force

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/backend/package.json ./backend/package.json
COPY --from=prod-deps /app/mcp-server/package.json ./mcp-server/package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/mcp-server/dist ./mcp-server/dist

RUN chown -R node:node /app
USER node

EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "if ((process.env.MCP_TRANSPORT || 'stdio') !== 'http') process.exit(0); fetch('http://127.0.0.1:' + (process.env.MCP_PORT || 4100) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "mcp-server/dist/index.js"]
