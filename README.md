# KRIKBUZZ LIVE

**Every Ball. Every Moment. Every Fan.**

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
