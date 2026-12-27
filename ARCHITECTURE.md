# Twiggy Genie — System Architecture

## 1. High-Level Architecture

```mermaid
flowchart LR
  User["Browser (React 19 + Motion)"] -->|"HTTP /api/* & SSE"| Nginx["Frontend Nginx (:80 / :5173)"]
  Nginx -->|"Proxy /api/* (proxy_buffering off)"| Backend["Backend Express API (:4000)"]
  Backend -->|"Prisma ORM"| PG[("PostgreSQL 17")]
  Backend -->|"BullMQ Enqueue"| Redis[("Redis 7 AOF")]
  Backend -->|"Streamable HTTP /mcp + Bearer JWT"| MCP["MCP Server (:4100)"]
  Backend -->|"@google/genai"| Gemini["Google Gemini API"]
  MCP -->|"Prisma ORM"| PG
  Worker["BullMQ Worker"] -->|"Dequeue Jobs"| Redis
  Worker -->|"Order Lifecycle & Sweeps"| PG
```

## 2. Multi-Turn AI Ordering & Confirmation Flow

```mermaid
sequenceDiagram
  actor U as User
  participant UI as React UI
  participant BE as Backend (/api/agent/chat)
  participant G as Gemini + Policy Guard
  participant MCP as MCP Server (/mcp)
  participant DB as PostgreSQL

  U->>UI: "Order spicy veg under ₹300, no peanuts"
  UI->>BE: POST /api/agent/chat (SSE)
  BE->>MCP: search_restaurants / get_menu (Bearer JWT)
  MCP->>DB: Query restaurants + dishes
  MCP-->>BE: Sanitized catalog + per-dish safety flags
  BE->>MCP: add_to_cart + preview_order
  MCP->>DB: Transactional cart & expiring OrderConfirmation
  BE-->>UI: SSE delta + tool_result + preview summary
  Note over BE,G: Policy Guard blocks place_order in same turn
  U->>UI: "Yes, confirm and place order"
  UI->>BE: POST /api/agent/chat (SSE)
  BE->>MCP: place_order (confirmed: true)
  MCP->>DB: Atomic Order creation + Cart conversion
  BE-->>UI: SSE done (Order PLACED + AgentTrace)
```

## 3. Core Technology & Security Decisions

| Area                         | Decision                                                                                                          | Rationale                                                                                                                                                                                                                                                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Database**                 | PostgreSQL 17 + Prisma 6                                                                                          | Transactional integrity for carts, expiring order confirmations, atomic order placement, and persisted `AgentTrace` / `Conversation` logs.                                                                                                                                |
| **MCP Boundary**             | Official `@modelcontextprotocol/sdk` Streamable HTTP (`/mcp`)                                                     | Clean separation between LLM orchestration and deterministic commerce tools, authenticated per user with Bearer JWTs.                                                                                                                                                     |
| **Safety Enforcement**       | Deterministic domain & service checks (`diet-safety.ts`, `eta-pricing.ts`, `cart-service.ts`, `order-service.ts`) | Diet (`veg`, `jain`, `eggetarian`, `nonveg`), 7 allergens, closed-kitchen checks, budget limits, and ₹2,000+ double-confirmation cannot be bypassed by Gemini or client payloads.                                                                                         |
| **Prompt-Injection Defense** | `catalog-sanitization.ts` + `policy-guard.ts`                                                                     | Strips known instruction-override patterns from restaurant descriptions, wraps catalog text in `[UNTRUSTED_RESTAURANT_DATA]` tags, blocks unrequested delivery addresses (`DENY_UNTRUSTED_ADDRESS`), and enforces multi-turn confirmation gates (`DENY_PREMATURE_ORDER`). |
| **Async Jobs**               | Redis 7 + BullMQ (`worker/`)                                                                                      | Progresses order lifecycle stages (`PLACED` → `CONFIRMED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) and sweeps expired confirmations / stale carts without blocking HTTP requests.                                                                                |
| **Frontend**                 | React 19, Tailwind CSS v4, Motion, custom SVG culinary art                                                        | Editorial cream/charcoal/saffron design with zero external image dependencies, real-time SSE token/tool streaming, and accessible `prefers-reduced-motion` support.                                                                                                       |
