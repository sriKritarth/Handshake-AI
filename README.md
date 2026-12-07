# Handshake AI

A B2B wholesale marketplace and price negotiation platform built with **Next.js 15**, **Express 5**, **LangGraph**, **Groq**, **Supabase**, and **Razorpay**. Buyers can browse curated wholesale SKUs, place direct cart orders, or negotiate bulk pricing through an AI-assisted multi-round bargaining workflow with real-time updates and integrated payment settlement.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Core Features](#core-features)
- [Agentic Negotiation Workflow](#agentic-negotiation-workflow)
- [Security & Middleware](#security--middleware)
- [Frontend Architecture](#frontend-architecture)
- [API Endpoints](#api-endpoints)
- [Third-Party Integrations](#third-party-integrations)
- [Project Structure](#project-structure)
- [Local Setup](#local-setup)
- [Testing](#testing)

---

## Architecture Overview

```text
+-------------------------------------------------------------------+
|                     Frontend (Next.js 15 / React 19)              |
|  App Router Pages: / | /offers | /session/[id] | /reset-password  |
|  State: AuthContext | CartContext (user-scoped) | React Query     |
|  Transport: apiClient (failover + /api/v1 proxy) + SSE Stream     |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST + SSE
                                  v
+-------------------------------------------------------------------+
|                   Backend API Gateway (Express 5)                 |
|  Middleware: CORS | trust proxy | Rate Limiter | JWT | RBAC | IDOR|
|                                                                   |
|  +---------------------------+   +-----------------------------+  |
|  |   Negotiation Service     |   |      Payment Service        |  |
|  | - Pre/Post Guardrails     |   | - Razorpay Orders           |  |
|  | - LangGraph StateGraph    |   | - Server-rendered Checkout  |  |
|  | - Hybrid Evaluator        |   | - Signature & Webhook Verify|  |
|  | - Session Expiry (24h)    |   | - Cart Checkout             |  |
|  +-------------+-------------+   +--------------+--------------+  |
|                |                                |                 |
|                v                                v                 |
|   Groq LLMs (@langchain/groq)         Razorpay / Supabase /       |
|   + LangSmith Observability           Cloudinary / Nodemailer     |
+-------------------------------------------------------------------+
```

---

## Core Features

- **Wholesale Catalog & Direct Cart**: Browse, search, filter, and sort SKUs cached via TanStack React Query. Buyers can add items to a user-scoped cart and check out directly via `POST /api/v1/checkout/cart`.
- **AI-Assisted Price Negotiation**: Multi-round negotiation sessions (up to 5 rounds) with a bottom-right expandable chat widget, live SSE status updates, and accept/decline controls.
- **Merchant Escalation Desk**: Out-of-policy or escalated offers route to `PENDING_APPROVAL` for merchant review (`approve`, `reject`, or `counter`).
- **Offers Management (`/offers`)**: Paginated offer history (`Recent Offers`, `Active`, `Agreed`, `Paid`) with direct **Pay Now** settlement for unpaid `AGREED` deals.
- **Razorpay Settlement & Webhooks**: Server-rendered checkout page (`templates/checkout.html`), client-side verification, and HMAC-SHA256 webhook settlement with idempotency protection.
- **Account & Security Flows**: JWT-based authentication (`buyer` and `merchant` roles), welcome and password-reset emails via Nodemailer, and password visibility toggles across auth forms.

---

## Agentic Negotiation Workflow

The seller negotiation pipeline is orchestrated in `backend/features/negotiation/sellerAgentGraph.js` using `@langchain/langgraph` (`StateGraph` + `MemorySaver`) and `@langchain/groq` (`ChatGroq` with `.withFallbacks()`):

```text
START
  │
  ▼
toolbox_waterfall ──(auto-accept / stock check / max rounds)──► post_guardrail ──► END
  │
  │ (active negotiation)
  ▼
seller_agent (ChatGroq + fallback model)
  │
  ▼
evaluator_agent (Hybrid Evaluator)
  ├── PASS (deterministic JS rules) ──────────────────────────► post_guardrail ──► END
  └── FAIL / BORDERLINE (loop cap: 2 iterations) ──► seller_agent
```

### Key Design Choices

- **Hybrid Evaluator (`backend/features/negotiation/sellerAgent.js`)**: Runs fast deterministic JavaScript checks first (response validity, length bounds, confidentiality keyword filtering, buyer reneging guard, and text-to-JSON price/quantity consistency). Clean `PASS` and `FAIL` cases skip the secondary Evaluator LLM call to reduce latency and token usage, falling back to the LLM evaluator only on `BORDERLINE` cases.
- **LangGraph Memory Eviction**: `MemorySaver` stores active thread checkpoints keyed by `sessionId`. When a session reaches `AGREED`, `EXPIRED`, or `REJECTED`, `evictThreadMemory(sessionId)` calls `memory.deleteThread(sessionId)` to keep server RAM bounded.
- **24-Hour Inactivity Expiry (`sessionExpiryService.js`)**: Automatically marks stale `IN_PROGRESS` sessions as `EXPIRED`, records a `SYSTEM` event, emits an SSE `session:expired` event, and evicts thread memory.
- **LangSmith Tracing**: Graph invocations attach `runName: "negotiation-turn"` and metadata (`session_id`, `round`, `sku_code`) for latency and token monitoring.

---

## Security & Middleware

- **Authentication (`backend/middleware/auth.js`)**: `authenticateToken` validates `Authorization: Bearer <token>` JWTs; `requireRole(...roles)` enforces RBAC (`buyer`, `merchant`, `admin`).
- **IDOR Protection (`backend/middleware/b2b_middleware.js`)**: `verifySessionAccess` validates UUID format and verifies that buyers only access their own sessions and merchants only access sessions tied to their SKUs.
- **Input & Commercial Guardrails (`backend/features/guardrails/preGuardrail.js`, `backend/features/negotiation/guardrails.js`)**: Sanitizes incoming buyer messages and enforces commercial boundaries before finalizing offers.
- **Rate Limiting (`backend/utils/rate-limiter.js`)**: Configures `auth_limiter`, `api_limiter`, and `auto_negotiate` using `express-rate-limit` alongside `app.set("trust proxy", 1)` for reverse-proxy deployments.
- **Webhook Verification (`backend/features/payments/paymentService.js`)**: Captures `req.rawBody` prior to JSON parsing in `backend/server.js` and verifies `x-razorpay-signature` using HMAC-SHA256 and `crypto.timingSafeEqual`, paired with order-level idempotency checks.

---

## Frontend Architecture

- **Framework**: Next.js 15 App Router, React 19, TypeScript, CSS Modules.
- **Pages**:
  - `/` (`frontend/src/app/page.tsx`): Catalog, product detail modal, cart drawer, and floating expandable negotiation chat.
  - `/offers` (`frontend/src/app/offers/page.tsx`): Dedicated paginated offers dashboard synced with URL query parameters (`?status=ALL|IN_PROGRESS|AGREED|PAID`).
  - `/session/[session_id]` (`frontend/src/app/session/[session_id]/page.tsx`): Order summary and payment confirmation landing page.
  - `/reset-password` (`frontend/src/app/reset-password/page.tsx`): Password reset flow with live requirement validation.
- **State & Transport**:
  - `AuthContext`: Restores session on mount, handles `401` auto-logout events, and manages login/signup/reset flows.
  - `CartContext`: Persists cart items in `localStorage` scoped by user ID (`handshake-cart-v1:<userId>`), merges guest items on login, clears visible state on logout, and renders unified top-center toast notifications.
  - `apiClient`: Supports multi-candidate base resolution (`NEXT_PUBLIC_BACKEND_URL`, `BACKEND_URL`, and `/api/v1` reverse proxy), `get` / `getRaw` (for paginated responses), and idempotent GET retries.
  - **v2 Feature Gate**: Autonomous A2A controls (`Suggest Best Price`, `Auto-Negotiate`) in `NegotiationDialog` are gated behind `NEXT_PUBLIC_ENABLE_A2A=true`.

---

## API Endpoints

All routes are mounted under `/api/v1` in `backend/routes/router.js`:

| Domain | Method & Path | Access | Description |
|---|---|---|---|
| **Auth** | `POST /auth/sign_up`, `POST /auth/login` | Public (rate-limited) | Register or authenticate user and issue JWT |
| **Auth** | `GET /auth/me`, `POST /auth/logout` | Authenticated | Fetch current user profile or sign out |
| **Auth** | `POST /auth/forgot-password`, `POST /auth/reset-password` | Public (rate-limited) | Email reset token and update password |
| **Catalog** | `GET /catalog`, `GET /catalog/:sku_code` | Public | List active wholesale SKUs or fetch single SKU |
| **Sessions** | `POST /sessions`, `GET /sessions` | Buyer / Merchant / Admin | Create session or list paginated sessions (`page`, `limit`, `status`) |
| **Sessions** | `GET /sessions/:session_id`, `GET /sessions/:session_id/stream` | Session Owner | Hydrate session history or subscribe to SSE updates |
| **Sessions** | `POST /sessions/:session_id/moves`, `/accept`, `/decline` | Buyer (owner) | Submit counter-offer, accept deal, or walk away |
| **A2A (v2)** | `POST /sessions/:session_id/a2a/step`, `/a2a/auto-run` | Buyer (owner) | Stepwise or multi-round autonomous negotiation |
| **Merchant** | `GET /merchant/session/get`, `POST /sessions/:session_id/merchant_decision` | Merchant | Fetch pending escalations and approve/reject/counter |
| **Payments** | `GET /checkout/:session_id`, `GET /checkout/:session_id/page` | Buyer / Rate-limited | Retrieve checkout details or render Razorpay checkout page |
| **Payments** | `POST /checkout/:session_id/verify`, `POST /checkout/cart` | Rate-limited / Buyer | Verify Razorpay payment or initiate direct cart checkout |
| **Payments** | `POST /checkout/webhook` | Razorpay Webhook | Server-to-server payment capture & stock deduction |

---

## Third-Party Integrations

| Service | Purpose |
|---|---|
| **Supabase (PostgreSQL)** | Persistence for users, catalog SKUs, pricing policies, negotiation sessions, offer events, merchant approvals, and Razorpay orders |
| **Groq (`@langchain/groq`)** | LLM inference for seller counter-offer generation, fallback routing, and borderline draft auditing |
| **LangSmith** | Tracing, latency breakdown, and token cost observability for LangGraph and ChatGroq runs |
| **Razorpay** | Order creation, Standard Checkout UI, payment signature verification, and webhook settlement |
| **Cloudinary** | Product media storage and optimized image delivery |
| **Nodemailer (Gmail SMTP)** | Transactional welcome and password-reset emails |

---

## Project Structure

```text
Handshake-AI/
├── backend/
│   ├── config/              # DB (Supabase), Cloudinary, Nodemailer, validation helpers
│   ├── controllers/         # Auth, Catalog, Events (SSE), Negotiation, Merchant, Payments
│   ├── features/
│   │   ├── guardrails/      # Pre-guardrail input checks
│   │   ├── negotiation/     # LangGraph workflow, sellerAgent, buyerAgent, sessionExpiryService
│   │   └── payments/        # Razorpay order creation, verification, webhook settlement
│   ├── middleware/          # JWT auth, RBAC, IDOR session verification
│   ├── routes/              # Express router (/api/v1)
│   ├── utils/               # Error response formatter, rate limiters, sanitizer, SSE helpers
│   └── server.js            # Express app entry point
├── frontend/
│   ├── src/
│   │   ├── api/             # apiClient, negotiation/cart clients, Zod schemas
│   │   ├── app/             # Next.js App Router pages (/, /offers, /session/[id], /reset-password)
│   │   ├── components/      # UI dialogs, drawers, header, catalog, reusable Spinner & PasswordInput
│   │   ├── context/         # AuthContext and user-scoped CartContext
│   │   ├── hooks/           # useCatalog, useNegotiationSession
│   │   ├── styles/          # Global design tokens and toast styles
│   │   ├── tests/           # Vitest unit and adversarial auth/negotiation tests
│   │   └── utils/           # Image optimization and fallback helpers
│   └── next.config.mjs      # Next.js config and /api/:path* rewrite rules
└── templates/
    └── checkout.html        # Server-rendered Razorpay Standard Checkout page
```

---

## Local Setup

### Prerequisites

- Node.js `>= 18` and npm
- Accounts/keys for Supabase, Groq, Razorpay (Test Mode), Cloudinary, and Gmail SMTP (optional: LangSmith)

### 1. Backend Setup

```bash
cd backend
npm install
```

Create `backend/.env` with the required environment variables (never commit `.env` files):

```env
PORT=8000
NODE_ENV=development
BACKEND_URL=http://localhost:8000
FRONTEND_URL=http://localhost:3000

SUPABASE_URL=<your-supabase-url>
SUPABASE_PUBLISHABLE_KEY=<your-supabase-anon-key>
SUPABASE_SECRET_KEY=<your-supabase-service-role-key>

JWT_SIGN=<your-jwt-secret>
RESET_TOKEN=<your-reset-token-secret>
SESSION_EXPIRY_TIMEOUT_MS=86400000

GROQ_API_KEY=<your-groq-api-key>
GROQ_MODEL=<primary-groq-model>
GROQ_FALLBACK_MODEL=<fallback-groq-model>
GROQ_EVALUATOR_MODEL=<evaluator-groq-model>

TEST_API_KEY=<your-razorpay-key-id>
TEST_KEY_SECRET=<your-razorpay-key-secret>
RAZORPAY_WEBHOOK_SECRET=<your-razorpay-webhook-secret>

CLOUD_NAME=<your-cloudinary-cloud-name>
API_KEY=<your-cloudinary-api-key>
API_SECRET=<your-cloudinary-api-secret>

USER_EMAIL=<your-smtp-email>
USER_PASSWORD=<your-smtp-app-password>

# Optional: LangSmith Observability
LANGCHAIN_TRACING_V2=true
LANGCHAIN_API_KEY=<your-langsmith-api-key>
LANGCHAIN_PROJECT=handshake-ai-negotiation
```

Start the backend server:

```bash
npm run dev
```

### 2. Frontend Setup

```bash
cd frontend
npm install
```

Create `frontend/.env`:

```env
BACKEND_URL=http://localhost:8000
NEXT_PUBLIC_BACKEND_URL=http://localhost:8000
NEXT_PUBLIC_ENABLE_A2A=false
```

Start the frontend development server:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Testing

Run the frontend unit tests and TypeScript check:

```bash
cd frontend
npm test
npx tsc --noEmit
```

Run backend syntax checks:

```bash
cd backend
npm test
```
