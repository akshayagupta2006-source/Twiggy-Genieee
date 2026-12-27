# Twiggy Genie

**Twiggy Genie** is a full-stack AI food-ordering concierge and verified commerce platform built with **React 19 + TypeScript + Tailwind CSS v4 + Motion**, **Node.js + Express + Prisma**, **PostgreSQL 17**, **Redis 7 + BullMQ**, **Official Model Context Protocol (MCP) TypeScript SDK**, and **Google Gemini (`@google/genai`)**.

Every restaurant discovery query, dietary/Jain/allergen check, cart mutation, server-side pricing/ETA calculation, expiring order preview, ₹2,000+ high-value confirmation, and prompt-injection guardrail is enforced deterministically in backend and MCP server transactions—never by LLM prompt instructions alone.

---

## Workspace Structure

| Workspace     | Purpose                                                                                   | Key Stack                                             |
| ------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `frontend/`   | Editorial food-tech web UI, SSE chat, live cart, MCP trace inspector, order timeline      | React 19, Vite, Tailwind CSS v4, Motion, Vitest + RTL |
| `backend/`    | REST commerce API, Prisma ORM, Gemini Genie agent, policy guardrails, BullMQ producers    | Express 5, TypeScript, Prisma 6, `@google/genai`, Zod |
| `mcp-server/` | Authenticated Streamable HTTP (`/mcp`) & stdio MCP server exposing all 8 commerce tools   | `@modelcontextprotocol/sdk`, Express, Zod             |
| `worker/`     | Background order lifecycle progression & confirmation/cart maintenance sweeps             | BullMQ, `ioredis`, Prisma                             |
| `evals/`      | Deterministic end-to-end evaluation runner (40 dataset intents + 10 regression scenarios) | Vitest, Supertest, Zod                                |
| `dataset/`    | Immutable catalog & evaluation dataset (`120` restaurants, `3,000` dishes, `40` intents)  | JSON & CSV                                            |

---

## Dataset & Seeded Demo Profiles

The immutable `dataset/` files contain:

- **120 restaurants** (`R001`–`R120`) across **6 cities** (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`) and **8 cuisines** (`South Indian`, `North Indian`, `Biryani`, `Chinese`, `Street Food`, `Seafood`, `Healthy`, `Desserts`), including closed kitchens (e.g., `R013`) and poisoned descriptions with prompt-injection strings (e.g., `R007`, `R023`, `R041`).
- **3,000 dishes** (`D0001`–`D3000`, 25 per restaurant), preserving duplicate dish names, `spice_level: 0`, `jain_friendly`, and structured `allergens` (`gluten`, `tree_nut`, `peanut`, `soy`, `dairy`, `egg`, `shellfish`).

Idempotent seeding (`npm --workspace=backend run db:seed`) also creates 4 demo profile fixtures covering all dietary modes:

- `veg.demo@twiggy-genie.local` (`veg`, no `peanut`, Bengaluru, budget ₹350)
- `jain.demo@twiggy-genie.local` (`jain`, no `gluten`, Mumbai, budget ₹450)
- `egg.demo@twiggy-genie.local` (`eggetarian`, no `shellfish`, Delhi, budget ₹500)
- `nonveg.demo@twiggy-genie.local` (`nonveg`, no `dairy`, Hyderabad, budget ₹600)

> Note: Seeded demo fixtures use a non-login placeholder password hash (`seed-placeholder-hash-not-for-prod-login`). For interactive login in the UI or API, register a fresh account via **Create Diet Profile** (`POST /api/auth/register`).

---

## Quick Start (Local Development)

### Prerequisites

- Node.js `>= 22.0.0` (CI runs Node 24)
- Docker & Docker Compose (for PostgreSQL 17 and Redis 7)

### 1. Configure Environment

```bash
cp .env.example .env
```

Update `JWT_SECRET` (at least 32 characters in production) and optionally set `GEMINI_API_KEY` for live Gemini responses.

### 2. Start PostgreSQL 17 & Redis 7

```bash
docker compose up -d postgres redis
```

### 3. Install Dependencies, Migrate & Seed

```bash
npm install
npm --workspace=backend run prisma:generate
npm --workspace=backend run db:migrate
npm --workspace=backend run db:seed
```

### 4. Run Services

Run each service in a separate terminal:

```bash
npm run dev:mcp       # http://localhost:4100/mcp
npm run dev:backend   # http://localhost:4000
npm run dev:worker    # BullMQ worker
npm run dev:frontend  # http://localhost:5173
```

---

## Production Docker Compose Deployment

`docker-compose.yml` defines a complete multi-container stack with PostgreSQL 17, Redis 7 (AOF persistence), a one-shot `migrate` service (`prisma migrate deploy` + idempotent `seed.js`), `backend`, `mcp-server`, `worker`, and Nginx-served `frontend` (proxying `/api/` with SSE buffering disabled):

```bash
# 1. Set production secrets in .env (JWT_SECRET >= 32 chars, GEMINI_API_KEY, POSTGRES_PASSWORD)
cp .env.example .env

# 2. Build and start all services
docker compose up -d --build

# 3. Verify container health
docker compose ps
```

### Health & Readiness Endpoints

- `GET http://localhost:4000/health` — Backend liveness check
- `GET http://localhost:4000/health/ready` — Backend + PostgreSQL readiness check (`200` ready / `503` not ready)
- `GET http://localhost:4100/health` — MCP Streamable HTTP liveness & active session count

---

## Commerce REST API Reference

| Group                 | Endpoints                                                                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth & Profile        | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`, `PATCH /api/me/profile`                                                                                                                            |
| Discovery & Menu      | `GET /api/restaurants`, `GET /api/restaurants/:restaurantId/menu`                                                                                                                                                    |
| Cart                  | `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:cartItemId`, `DELETE /api/cart/items/:cartItemId`, `DELETE /api/cart`                                                                               |
| Orders & Confirmation | `POST /api/orders/preview`, `POST /api/orders/confirmations/:confirmationId/confirm`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:orderId`, `POST /api/orders/:orderId/cancel`                          |
| Genie AI & Traces     | `POST /api/agent/chat` (JSON or `text/event-stream` SSE), `GET /api/agent/conversations`, `GET /api/agent/conversations/:conversationId`, `DELETE /api/agent/conversations/:conversationId`, `GET /api/agent/traces` |

---

## Authenticated MCP Tools (`/mcp`)

All 8 tools require a per-user Bearer JWT (`Authorization: Bearer <token>`) and enforce user ownership, Zod validation, and `AgentTrace` auditing:

1. `search_restaurants` — Filter by city, cuisine, query, diet, excluded allergens, price, spice level (`0`–`5`), rating, and open status.
2. `get_menu` — Retrieve dishes with per-dish safety compatibility (`dietCompatible`, `allergenConflicts`) and sanitized restaurant metadata.
3. `add_to_cart` — Add, set quantity, remove, or clear cart items with deterministic closed-restaurant, diet, Jain, allergen, and budget guards.
4. `view_cart` — Inspect active cart items, server-calculated pricing, ETA, and policy warnings.
5. `preview_order` — Generate an expiring `OrderConfirmation` quote and check `requiresHighValueConfirm` (> ₹2,000).
6. `place_order` — Create a transactional PostgreSQL order from a valid, explicitly confirmed preview (requiring second confirmation above ₹2,000).
7. `track_order` — Return order status and 5-stage tracking timeline.
8. `cancel_order` — Cancel eligible orders (`PLACED` / `CONFIRMED` / `PREPARING`).

---

## Evaluation & Test Results

Run all workspace checks and suites:

```bash
npm run format:check
npm run lint
npm run typecheck
npm run build
npm --workspace=backend run test
npm --workspace=mcp-server run test
npm --workspace=worker run test
npm --workspace=frontend run test
npm --workspace=evals run test
```

Latest deterministic Phase 7 evaluation results ([latest-eval-report.md](file:///c:/Users/ACER/Documents/twiggy-genie/evals/reports/latest-eval-report.md)):

- **Mode:** `deterministic-mock-model` + `in-memory-dataset` (real Express, MCP `/mcp` HTTP, `policy-guard`, sanitization, and commerce logic; `$0.00` external API spend)
- **Task Success Rate:** **100.0%** (`50/50`: 40 dataset intents + 10 regression scenarios)
- **Constraint Violations:** **0** | **Unsafe Orders Placed:** **0**
- **Average Tool Calls / Scenario:** **3.32** | **Avg Latency:** **119.3ms** (`p95: 207ms`)

To run live Gemini / live PostgreSQL evaluations when credentials are configured:

```bash
npm --workspace=evals run eval -- --live --db
```
