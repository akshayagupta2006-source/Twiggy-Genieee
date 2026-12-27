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

RUN npm ci --workspace=backend --workspace=mcp-server --workspace=evals --include-workspace-root

COPY backend ./backend
COPY mcp-server ./mcp-server
COPY evals ./evals
RUN npm --workspace=backend run prisma:generate \
  && npm --workspace=backend run build \
  && npm --workspace=mcp-server run build \
  && npm --workspace=evals run build

FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY mcp-server/package.json mcp-server/package.json
COPY worker/package.json worker/package.json
COPY evals/package.json evals/package.json

RUN npm ci --omit=dev --workspace=backend --workspace=mcp-server --workspace=evals --include-workspace-root \
  && npm cache clean --force

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/backend/package.json ./backend/package.json
COPY --from=prod-deps /app/mcp-server/package.json ./mcp-server/package.json
COPY --from=prod-deps /app/evals/package.json ./evals/package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/mcp-server/dist ./mcp-server/dist
COPY --from=builder /app/evals/dist ./evals/dist
COPY dataset ./dataset

RUN chown -R node:node /app
USER node

CMD ["node", "evals/dist/index.js"]
