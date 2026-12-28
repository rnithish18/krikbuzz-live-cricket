# KRIKBUZZ LIVE — System Architecture

> **Tagline:** Every Ball. Every Moment. Every Fan.
> **Live URL:** https://krikbuzz-live-pgjv.onrender.com
> **Deployment:** Single Render web service serving `/api`, `/ws`, and built `client/dist`, backed by managed PostgreSQL and Redis.

---

## 1. High-Level Topology

```mermaid
flowchart LR
  subgraph Client["React + Vite PWA (client/dist)"]
    UI["Live Arena · PredictX · FanZone · CricketIQ · Full Scorecard"]
    SW["Service Worker (Offline Score Vault + Web Push)"]
    MOTION["Motion System (Framer Motion + GPU CSS)"]
  end

  subgraph Server["Node.js + Express + ws (server/dist)"]
    REST["REST API (/api/*)"]
    WS["Native WebSocket (/ws?matchId=...&since=...)"]
    SIM["Leader Simulator (PostgreSQL advisory lock)"]
    LLM["Unified llm() (Gemini -> Groq fallback)"]
    PUSH["PushService (VAPID / web-push)"]
    BUS["EventBus (Redis Pub/Sub | local fallback in dev)"]
  end

  PG[("PostgreSQL (Prisma ORM)")]
  RD[("Redis (Pub/Sub + Rate Limits)")]

  UI -->|HTTPS + Bearer JWT| REST
  UI <-->|JSON frames + seq replay| WS
  SIM -->|1. Persist ball first| PG
  SIM -->|2. Publish event| BUS
  SIM -.->|Async batched commentary & summaries| LLM
  SIM -.->|Wicket / innings / match hooks| PUSH
  REST --> PG
  REST --> RD
  REST -.->|Ask intent & chat moderation| LLM
  BUS <--> RD
  BUS --> WS
  PUSH -.-> SW
```

### Monorepo Layout
| Package | Path | Responsibility |
| --- | --- | --- |
| `@krikbuzz/shared` | `shared/` | Single source of truth: `OVER_START = 1`, `reduce(balls)`, Zod schemas, types, analytics helpers (`computeMomentum`, `computeWinProbability`, `computeMatchMoments`, `computePlayerFaceOff`). |
| `@krikbuzz/server` | `server/` | Express REST routes, pure `ws` hub, Redis/in-memory event bus, PostgreSQL advisory-locked simulator, prediction transactions, chat moderation, AI provider manager, Web Push service, Prisma schema/migrations. |
| `@krikbuzz/client` | `client/` | Mobile-first React + Vite + Tailwind + TanStack Query + Framer Motion broadcast UI, PWA offline score vault, lazy-loaded secondary views, centralized motion tokens (`client/src/motion/motionTokens.ts`). |

---

## 2. Authoritative Data Model (PostgreSQL / Prisma)

Defined in `server/prisma/schema.prisma`:

- **`users`** (`User`): `id`, `email` (unique), `passwordHash` (bcrypt), `name`, `role` (`FAN` | `ADMIN`), `favouriteTeam`, `avatarKey`, `xp`, `currentStreak`, `bestStreak`, `prefs`. Role is always verified from PostgreSQL on authenticated requests; public signup ignores any client-supplied `role`.
- **`matches`** (`Match`): Match metadata (`demo` fictional teams `Apex Strikers` / `Metro Titans`), `currentCycle`, `currentInnings`, `battingTeam`, `bowlingTeam`, `oversPerInnings`, `isSimulated`, `simulatorEnabled`.
- **`balls`** (`Ball`): Immutable delivery log with `@@unique([matchId, seq])` and `@@index([matchId, cycle, innings, over])`. Stores `seq`, `cycle`, `innings`, `over`, `ballNumber`, `batter`, `nonStriker`, `bowler`, `batterRuns`, `extraType` (`NONE` | `WIDE` | `NO_BALL` | `BYE` | `LEG_BYE`), `extraRuns`, `isLegal`, `isWicket`, `dismissalType` (`BOWLED` | `CAUGHT` | `LBW` | `STUMPED` | `HIT_WICKET` | `RUN_OUT`), `strikerOut`.
- **`predictions`** (`Prediction`): `@@unique([userId, matchId, cycle, innings, over])` enforcing one prediction per user per over at the database layer. Status transitions: `PENDING -> SCORED | VOID`.
- **`chat_messages`** (`ChatMessage`) & **`chat_reports`** (`ChatReport`): Moderated fan chat messages (with `replyToId`, `isPinned`) and moderation reports. Rejected messages (`422`) are never persisted or broadcast.
- **`commentaries`** (`Commentary`) & **`summaries`** (`Summary`): Template-first commentary (`@@unique([matchId, ballSeq])`) upgraded asynchronously by LLM without creating a new `seq`, plus innings wraps (`@@unique([matchId, cycle, innings])`).
- **`fan_reactions`**, **`fan_polls`**, **`fan_poll_votes`** (`@@unique([pollId, userId])`), **`prediction_groups`**, **`prediction_group_members`**, **`xp_ledger`** (`@@unique([userId, eventKey])` preventing duplicate XP awards), and **`push_subscriptions`** (additive migration `20261227120337_phase5_push_subscriptions`).

---

## 3. Core Engineering Guarantees

### Single Shared Scorecard (`shared/src/scorecard.ts`)
- Both server and client compute scores, batter tables, bowler tables, maidens, extras, fall of wickets, partnerships, and run rates strictly through `reduce(balls)`.
- Wides and no-balls are illegal deliveries (do not increment legal ball count).
- Byes and leg byes are legal deliveries and do not count as batter runs.
- Run outs do not credit bowler wickets.
- `runRate = legalBalls === 0 ? 0 : (runs * 6) / legalBalls`.
- `OVER_START = 1` lives in one shared constant (`shared/src/constants.ts`).

### Simulator Leadership & Persistence Order
- Match `demo` emits one simulated T20 delivery every `2s` (`SIMULATOR_INTERVAL_MS=2000`) and loops continuously across cycles (`cycle` increments; `seq` never resets).
- Only one server instance runs the simulator at a time using a **PostgreSQL advisory lock**.
- Every delivery is **persisted to PostgreSQL before publishing** to Redis / WebSockets.

### Zero-Gap WebSocket Replay (`server/src/realtime/ws-hub.ts`)
- Pure `ws` endpoint: `GET /ws?matchId=<id>&since=<seq>` (no Socket.IO).
- Connect sequence:
  1. Register socket and wait for Redis `SUBSCRIBE` ACK before querying the DB.
  2. Buffer any live events arriving during replay.
  3. Stream all stored balls with `seq > since` ascending in paginated, drain-aware batches (`256 KB` high-water mark) so large replays never trigger the `1 MB` live slow-consumer disconnect or cap missed balls.
  4. Flush buffered live events in order, deduplicating by `seq`, then switch to live mode.
- Heartbeats detect stale connections; Redis reconnect triggers `backfillAllMatches()` from PostgreSQL.
- In `NODE_ENV=production`, `REDIS_URL` is strictly required (no silent in-memory fallback).
- Client hook (`client/src/hooks/useLiveMatch.ts`) deduplicates by `seq`, detects sequence gaps, guards against stale sockets (`wsRef.current !== ws`), deduplicates celebration bursts (`celebratedSeqsRef`), and surfaces **Catch-up Replay** (`You missed N balls`).
- Ephemeral `typing` frames are match-scoped, size-bounded (`1 KB`), rate-limited, never persisted, and auto-expire.

### Predictions, Rate Limits & Moderation
- **Locking & Scoring**: Enforced inside database transactions. An over locks on its first persisted delivery (duplicate or late -> `409`). During innings 2, `{ innings: 1, over: 1 }` targets `cycle + 1`. Completed overs (`legalBalls >= 6`) score `10` exact, `3` adjacent bucket, `0` otherwise (extras count). Never-bowled and partly-bowled overs cut short by innings end are marked `VOID`.
- **Chat Rate Limit**: `5 messages / 10 s` per user (`429`), shared via Redis (with local fallback only in development).
- **Moderation**: Local English, Tamil, and Hindi blocklist runs first, followed by LLM moderation with a `1.5s` timeout (`MODERATION_TIMEOUT_MS=1500`). Abuse returns `422` and is never saved or broadcast. Chat text is treated strictly as data.

---

## 4. Grounded AI Architecture (`server/src/services/ai/`)

- **Provider Manager (`llm.ts`)**: Single wrapper supporting `AI_PRIMARY_PROVIDER=gemini` (`gemini-3.5-flash-lite`) with `AI_FALLBACK_PROVIDER=groq` (`openai/gpt-oss-20b`), configurable via environment variables.
  - **Env loading (`server/src/config/env.ts`)**: Loads `server/.env` first, then falls back to root `.env` (`override: false`), so runtime environment variables always win.
  - **Timeout budget reservation**: When a fallback provider is eligible, the primary call is capped at `60%` of the remaining deadline so a hanging primary cannot starve the fallback.
  - **Resilience**: 3 consecutive failures open a provider's circuit breaker (`30s–120s`); HTTP `429` triggers exponential backoff honoring `Retry-After`. Errors are sanitized (`key=` and `Bearer ` redacted).
- **Ask the Match (`POST /api/matches/:id/ask`)**: LLM only maps the question into 8 fixed intents (`top_scorer`, `best_bowler`, `score`, `run_rate`, `wickets`, `last_over`, `partnership`, `boundaries`). Server queries PostgreSQL for the current cycle and renders deterministic templates with `#seq` receipts. Out-of-scope questions return: `"I couldn't verify that from the available match data."` Per-IP rate limiting falls back to keyword matching when throttled.
- **Asynchronous Commentary**: Template commentary ships immediately with the ball. The simulator leader batches `4` balls per LLM call only when fans are connected, verifies numbers/names/spelled numbers (`allowWicketWord: ball.isWicket`), and broadcasts type `commentary` without allocating a new `seq`.
- **Innings Summaries**: Code selects 3 factual highlights; LLM words them under the same number/name grounding validator, with template fallback.

---

## 5. Frontend Broadcast UI & Motion Architecture

- **Design System**: Charcoal `#080A0D`, surface `#10141A`, card `#151B22`, elevated `#1D252E`, border `#29333E`, electric lime `#C5F45B`, stadium orange `#FF7438`, `Space Grotesk` / `Inter` / `Barlow Condensed` tabular numerals.
- **Layouts**:
  - Desktop (`>= 1024px`): Collapsible left sidebar, top `Ctrl+K` command search bar, Hero Scoreboard (flanking SVG team crests, italic condensed score, `CRR | RR | Need`, integrated crease/target ribbon), dual circular `Over X.Y` strip + `Pulse Line` (with `EST.` win-probability strip), orange-pill sub-tab deck defaulting to split Batting | Bowling `Full Scorecard`, right rail (`Squad` / `Chat` / `Ranks` / `Ask`, measured radial `Fan Pulse` ring, `PredictX Challenge`), and fixed bottom live broadcast ticker.
  - Mobile (`< 1024px`): Dedicated single-line header, stacked Hero Scoreboard, `Live | Scorecard | Commentary | Stats` tabs, and 5-item bottom navigation (`Home`, `Live`, `PredictX`, `FanZone`, `CricketIQ`).
- **Performance & Motion**:
  - Secondary views and heavy modals are lazy-loaded (`React.lazy` + `Suspense`), keeping the main JS chunk at `~426 kB` (`~118 kB` gzip) vs `663.68 kB` pre-redesign.
  - Reusable motion tokens (`client/src/motion/motionTokens.ts`) drive GPU-composited `transform`/`opacity` effects for `FOUR`, `SIX`, `WICKET`, `OVER_END`, `INNINGS_CHANGE`, rolling score counters, `layoutId` tab indicators, and modal transitions.
  - Honors `prefers-reduced-motion` and pauses ambient CSS animations whenever `document.visibilityState !== "visible"`.
- **Offline & Push**: PWA service worker caches the last scorecard in `localStorage` (`Offline Score Vault`, never caching auth responses). Background Web Push (`PushService` + `/api/push/{public-key,subscribe}`) supports opt-in wicket/innings/match alerts when VAPID keys are configured.

---

## 6. Engineering Trade-offs

| Decision | Chosen Option | Alternative Rejected | Why / Cost |
| --- | --- | --- | --- |
| WebSocket transport | Pure `ws` (`/ws?matchId=...&since=...`) | Socket.IO | Exact evaluator contract, lower framing overhead, direct `bufferedAmount`/drain backpressure control. Cost: manual heartbeat, reconnect backoff, and `seq` replay framing. |
| Score computation | Single shared `reduce(balls)` in `shared/` | Separate frontend/backend counters or mutable score columns | Zero drift between server, client, replay, and history. Cost: linear over current cycle (`<= ~130` balls in T20), trivial for T20; large multi-day archives would snapshot per innings. |
| Simulator coordination | PostgreSQL advisory lock | Redis lock / Redlock | Reuses the authoritative DB where balls live; survives Redis blips without split-brain duplicate `seq` inserts. Cost: single leader pod emits ticks. |
| Replay vs slow-client cap | Paginated drain-aware replay (`256 KB` HWM) + `1 MB` live cap | Dropping or capping `since=0` replay | Guarantees zero missed balls even across 5,000+ stored rows. Cost: slower cold loads for huge histories (mitigated on browser first load by starting from current cycle's first `seq`). |
| AI grounding | Intent-classification-only Ask + deterministic templates + validator | Direct RAG / LLM-authored numbers or SQL | Eliminates hallucinated stats and prompt-injection SQL/data leaks. Cost: out-of-scope questions return a strict refusal string instead of free-form prose. |
| Commentary latency | Template line emitted with ball; batched async LLM upgrade (4 balls) | Synchronous LLM call before publishing | AI outages or `429`s never stall the `2s` ball broadcast. Cost: occasional brief swap from template to LLM line on the same `ballSeq`. |
| Partly-bowled overs | Transition to `VOID` (`0` pts, excluded from accuracy) | Pro-rating bucket thresholds | `0-5` / `6-10` / `11+` assumes a full 6-legal-ball over; voiding avoids unfair penalties when an innings ends early (chase win / all out). |
| Deployment footprint | Single Render web service + managed Postgres + Redis | Separate Vercel + microservices + Kafka | Simple, reproducible deploy serving `/api`, `/ws`, and `client/dist` under one origin (no CORS complexity on WS). Cost: single-node ceiling and free-tier sleep / 30-day DB expiry. |
| Free-tier provider fallback | Gemini primary (`60%` budget) -> Groq fallback + circuit breaker | Single provider | Survives single-provider timeouts and `429` quotas cleanly. Cost: extra config and small per-call latency if primary stalls before fallback fires. |

---

## 7. Scaling Beyond a Single Node (100,000 Fans Design Path)

`100,000` concurrent fans is an architectural design target, not a locally measured claim. Single-node bottlenecks and mitigations:

1. **WebSocket RAM / FDs**: 100k open TLS WebSockets exceed a single free-tier container -> horizontal WS gateway pods behind a L4/L7 load balancer.
2. **Per-ball fan-out loop**: 100k `ws.send()` calls on one event loop risk stalling > 1s -> shard gateways via Redis Cluster / Kafka keyed by `matchId`.
3. **Cold-load replay storm**: Simultaneous `since=0` requests saturate Postgres -> read replicas + CDN-cached immutable over snapshots and current-cycle REST payloads.
4. **Moderation / LLM quota**: Rate-limited per user/IP with local blocklist fast-path, circuit breakers, deterministic fallbacks, and zero blocking on ball publication.

---

## 8. Security & Testing

- **Security**: Helmet headers, strict CORS origin, bcrypt password hashing, server-side JWT + DB role verification, Zod input validation, parameterized Prisma queries, chat moderation & rate limiting, `trust proxy` configuration for Render, sanitized error logs, and zero secrets in client bundles or Git history.
- **Verification**:
  - `npm run typecheck` & `npm run build` across `shared`, `server`, `client`.
  - Vitest + Supertest suite (`14` test files, `64` tests covering unit logic, two-instance real PostgreSQL + Redis replay/failover, predictions locking/voiding, chat `429`/`422`, AI fallback/grounding, Web Push routes, and scorecard calculation).
  - Headless Chrome E2E (`scripts/qa-browser.mjs`) covering signup, login, prediction submit/lock/scoring/leaderboard, Crowd Meter, chat `422`/`429`, Over Replay + `Esc`, keyboard Ask receipts, offline catch-up replay, live event bursts, and `360px`–`1440px` overflow checks.
