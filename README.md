# KRIKBUZZ LIVE

**Every Ball. Every Moment. Every Fan.**

**Live Demo:** [https://krikbuzz-live-pgjv.onrender.com](https://krikbuzz-live-pgjv.onrender.com)

Real-time, mobile-first cricket match centre built as a TypeScript monorepo (`shared`, `server`, `client`). Uses PostgreSQL (Prisma), Redis Pub/Sub (with local in-memory fallback), pure `ws` WebSockets, React + Vite + Tailwind + Framer Motion + TanStack Query, and Gemini-primary / Groq-fallback AI behind a single grounded `llm()` manager.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite PWA (client/dist)"]
    UI["Live Arena / PredictX / FanZone / CricketIQ"]
    SW["Service Worker (Offline Score Vault + Push)"]
  end

  subgraph API["Node + Express + ws (single Render service)"]
    REST["REST /api/*"]
    WS["WebSocket /ws?matchId=...&since=..."]
    SIM["Leader Simulator (pg advisory lock)"]
    LLM["Unified llm() (Gemini -> Groq fallback)"]
    PUSH["PushService (VAPID / Web Push)"]
  end

  PG[(PostgreSQL / Prisma)]
  RD[(Redis Pub/Sub & Rate Limits)]

  UI -->|HTTPS / Bearer JWT| REST
  UI <-->|JSON frames| WS
  SIM -->|Save before publish| PG
  SIM --> RD
  SIM -.->|async commentary & summaries| LLM
  SIM -.->|wicket / innings / match| PUSH
  REST --> PG
  REST --> RD
  REST -.->|Ask intent & moderation| LLM
  RD <--> WS
  PUSH -.-> SW
```

- **Single source of truth for scoring**: `reduce(balls)` in `shared/src/scorecard.ts` is shared across server and client. `OVER_START = 1` lives in `shared/src/constants.ts`.
- **Single monotonic sequence**: `seq` never resets per match; `cycle` separates simulator loops. Every delivery is persisted to PostgreSQL before publishing to Redis / WebSocket.
- **Native WebSocket contract**: `/ws?matchId=<id>&since=<seq>` (no Socket.IO).

---

## Local Setup (Windows Command Prompt)

1. Start PostgreSQL and Redis (Docker maps Postgres to `5435` to avoid colliding with a local Postgres on `5432`):
   ```cmd
   docker compose up -d
   ```
2. Copy `.env.example` to `.env` (and optionally `server\.env`) and fill in placeholders. The server loads `server\.env` first, then falls back to root `.env` (`override: false`), so real process environment variables always win.
3. Install dependencies, migrate, seed, build, and run:
   ```cmd
   npm install
   npm run db:migrate:deploy
   npm run db:seed
   npm run build
   npm run start
   ```
4. Tests:
   ```cmd
   npm run typecheck
   npm test --workspace=server
   set RUN_INTEGRATION_TESTS=1 && npm test --workspace=server
   ```

---

## Replay & Reconnection Guarantees

1. On `/ws?matchId=<id>&since=<seq>`, the server registers the socket and waits for Redis `SUBSCRIBE` ACK before reading PostgreSQL.
2. Live events arriving during replay are buffered per socket.
3. All persisted balls with `seq > since` are streamed in paginated, drain-aware batches (`256 KB` high-water mark) without capping missed balls or triggering the `1 MB` live slow-consumer disconnect.
4. Buffered live events drain in order with strict `seq` deduplication before switching the client to live mode.
5. On Redis reconnect, live clients trigger `backfillAllMatches()` from PostgreSQL so zero deliveries are lost.
6. Clients deduplicate by `seq`, detect gaps, guard against stale sockets (`wsRef.current !== ws`), and expose Catch-up Replay (`You missed N balls`) when returning from an outage.

---

## AI Grounding & Provider Manager

- **Primary / fallback**: `AI_PRIMARY_PROVIDER=gemini` (`gemini-3.5-flash-lite`) -> `AI_FALLBACK_PROVIDER=groq` (`openai/gpt-oss-20b`), configurable via environment variables.
- **Timeout budget reservation**: When an eligible fallback follows, the primary attempt is capped at `60%` of the remaining deadline so a stalled primary cannot starve fallback execution.
- **Circuit breaker & 429 backoff**: 3 consecutive failures open a provider's circuit (30s–120s backoff); HTTP 429 uses exponential backoff honoring `Retry-After`. Errors are sanitized (`key=` / `Bearer ` redacted).
- **Grounded answers (`POST /api/matches/:id/ask`)**: LLM only classifies the question into one of 8 fixed intents (`top_scorer`, `best_bowler`, `score`, `run_rate`, `wickets`, `last_over`, `partnership`, `boundaries`). Server computes numbers from stored PostgreSQL rows with `#seq` receipts. Unverified questions return: `"I couldn't verify that from the available match data."`
- **Asynchronous commentary**: Template line ships with the ball immediately; leader batches 4 balls per LLM call only when fans are connected, validates names/numbers/spelled numbers (`allowWicketWord: ball.isWicket`), and broadcasts type `commentary` without allocating a new `seq`.

---

## Mandatory API & WebSocket Contract

- `GET /api/health` -> `{"status":"ok"}`
- `POST /api/auth/signup` `{email,password,name}` -> `{token,user}` (ignores any `role` field)
- `POST /api/auth/login` `{email,password}` -> `{token,user}`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` -> `{"balls":[...]}`
- `WS /ws?matchId=<id>&since=<seq>` (`type:"ball"`, increasing integer `seq`)
- `POST /api/matches/:id/predictions` `{innings,over,bucket}` (`0-5` | `6-10` | `11+`, auth)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{text}` (auth, 5/10s `429`, EN/TA/HI + LLM moderation `422`)
- `POST /api/matches/:id/ask` `{question}` -> `{"answer":"..."}` (public)
- `POST /api/matches/:id/simulate` (admin only, `403` for fans)

Additive endpoints include `/api/me/profile`, `/api/leaderboard/global`, `/api/matches/:id/{history,moments,analytics,reactions,polls,challenges,what-if,ask/strategy}`, `/api/groups`, `/api/push/{public-key,subscribe}`, and `/api/admin/*`.

---

## What Breaks at 100,000 Concurrent Fans

`100,000` concurrent fans is a **design target**, not a locally measured claim. On a single Node instance:
- **File descriptors / memory**: 100k open WS sockets (~5–15 KB/socket + TLS buffers) exceed a small Render instance's RAM and default `ulimit`.
- **Single-threaded broadcast loop**: `JSON.stringify` is done once per event, but calling `ws.send()` 100k times per ball still stalls the event loop past 1 s.
- **Cold-load replay**: 100k clients hitting `since=0` simultaneously saturates Postgres I/O and egress bandwidth.
- **Mitigation path**: Horizontal WS gateway pods behind a Layer-4/7 LB, Redis Cluster/Kafka fan-out sharded by `matchId`, CDN-cached immutable over snapshots/current-cycle REST responses, read replicas for replay queries, and tiered polling/SSE fallback for passive viewers.

---

## Known Limits & Deployment (Render)

- **Deploy**: One Render Web Service serving `/api`, `/ws`, and built `client/dist`. Run `npm run start:render` (executes `prisma migrate deploy`, `db:seed`, and `node dist/index.js`). Attach managed PostgreSQL and Redis (`REDIS_URL` is strictly required when `NODE_ENV=production`).
- **Required secrets (enter manually in Render, never commit)**: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET` (32+ chars), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `GEMINI_API_KEY`, `GROQ_API_KEY`, and optional `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` for background Web Push.
- **Simulated demo data**: Match `demo` features fictional teams (`Apex Strikers`, `Metro Titans`) with initials avatars and SVG marks — no real fixtures, photos, career averages, shot maps, or betting odds.
- **Web Push & Voice**: Background Web Push requires VAPID keys on the server and browser permission. Voice Ask uses Web Speech API where supported with a text fallback.

---

## Test Logins & Evaluator Access

- **No login required**: `GET /api/health`, `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>`, `WS /ws?matchId=<id>&since=<seq>`, `GET /api/matches/:id/leaderboard`, `POST /api/matches/:id/ask`, and the full Live Arena UI work immediately in an incognito window.
- **Fan account (predictions, chat, polls, groups, XP)**: Click **Sign In -> Sign Up** in the app (or call `POST /api/auth/signup` with `{ "email", "password", "name" }`) to create a fresh `fan` account in seconds. Public signup always forces role `fan` and ignores any client-supplied `role`.
- **Admin account (`POST /api/matches/:id/simulate`, Admin dashboard)**: Seeded exclusively from environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`) via `npm run db:seed`. Real admin credentials are intentionally **not** committed to this public repository.

---

## Feature Status

| Area | Status | Notes |
| --- | --- | --- |
| Auth (`signup`, `login`, server DB roles, admin env seed) | Done | `fan` gets `403` on `/simulate`; signup ignores `role` |
| Health & exact REST / WS contract (`docs/contract.md`) | Done | Pure `ws` (no Socket.IO); automated tests verify exact paths |
| Simulator (`demo`, 2s tick, endless cycles, advisory lock) | Done | `seq` never resets; `cycle` separates loops; save before publish |
| Shared `reduce(balls)` scorecard & `OVER_START = 1` | Done | Wides/NB illegal, B/LB not batter runs, run-outs not bowler wkts |
| Realtime `/ws` + drain-aware replay + Catch-up Replay | Done | Verified 0 gaps/dups across 50 WS clients locally & 2 instances |
| Redis Pub/Sub + prod enforcement + outage backfill | Done | Required in `NODE_ENV=production`; in-memory fallback local dev only |
| Predictions (lock, 10/3/0, DB constraint, next-cycle Ov 1, void) | Done | Atomic tx lock/submit; `409` duplicate/late; Crowd Meter post-lock |
| Live Leaderboard + PredictX XP/streaks/achievements/challenges | Done | Server-verified `xp_ledger` prevents duplicate awards |
| FanZone chat (`5/10s` `429`, EN/TA/HI + LLM moderation `422`) | Done | Ephemeral WS typing indicators, replies, pins, reports, reactions, polls, groups |
| CommentaryAI (template-first, 4-ball batch, grounding guard) | Done | Leader-only when fans connected; HTTP `429` backoff; no new `seq` |
| CricketIQ Ask (8 intents, `#seq` receipts, refusal guard) | Done | Gemini primary -> Groq fallback; deterministic keyword fallback |
| Innings summary (3 code-picked highlights, LLM wording) | Done | Same grounding validator + template fallback |
| Broadcast UI, Full Scorecard, Squad Explorer, Cinematic Motion | Done | Deployed on `main` (`d1b6b6a`); zero overflow across `360–1440px` |
| Offline Score Vault (PWA) | Done | Caches scorecard only; never caches auth responses |
| Voice Ask (Web Speech API + text fallback) | Done | Falls back cleanly when unsupported |
| Background Web Push (VAPID, `push_subscriptions` table) | Partial | Routes, schema, service, and tests done; live OS push awaits VAPID keys in Render |
| Horizontal 100k-fan gateway | Design only | Documented architecture path; not load-tested at 100k |

---

## AI Usage Log

### Development Tooling
- Used **Google Antigravity** (AI coding assistant) for scaffolding, iterative implementation, debugging, refactoring, test authoring, browser verification, and documentation across phased commits (starting at `6c03def`).
- All architecture choices, security checks (no committed secrets, server-side role verification, DB constraints), API contract compliance, and final manual review/deployment approvals were verified step-by-step against real PostgreSQL, Redis, live Render logs, and headless Chrome E2E runs (`typecheck`, `build`, `64/64` Vitest tests, `qa-browser.mjs`).

### Runtime AI Providers
- **Providers**: `AI_PRIMARY_PROVIDER=gemini` (`gemini-3.5-flash-lite`) with `AI_FALLBACK_PROVIDER=groq` (`openai/gpt-oss-20b`), wrapped behind one timeout-budgeted `llm()` manager (`server/src/services/ai/llm.ts`).
- **Strict guardrails**: Runtime LLMs are used only for (1) async ball commentary wording (validated against ball names/numbers), (2) innings highlight wording (same validator), (3) mapping Ask questions to 8 fixed intents (never generating SQL or numbers), and (4) chat moderation classification (`1.5s` timeout, local EN/TA/HI blocklist runs first).
- **Observed free-tier note**: Under live testing, Gemini occasionally timed out and fell back to Groq, which hit daily free-tier RPD limits (`HTTP 429`); the circuit breaker and deterministic fallbacks kept scoring, Ask, commentary, and moderation running without delaying deliveries.
