# KRIKBUZZ LIVE — API & Realtime Contract

> Automated tests rely on these exact route paths, query parameters, request fields, and response shapes. Do not rename them.

## Authentication
- Scheme: HTTP `Authorization: Bearer <token>` JWT.
- Roles: `"fan"` and `"admin"`. Verified on the server from the PostgreSQL `User` table on every authenticated request.
- Public signup always assigns role `"fan"` and ignores any `role` field supplied by the client.
- Admin user is seeded from environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`).

| Endpoint | Auth Required |
| --- | --- |
| `GET /api/health` | No |
| `POST /api/auth/signup` | No |
| `POST /api/auth/login` | No |
| `GET /api/matches` | No |
| `GET /api/matches/:id/balls?since=<seq>` | No |
| `WebSocket /ws?matchId=<id>&since=<seq>` | No |
| `GET /api/matches/:id/leaderboard` | No |
| `POST /api/matches/:id/ask` | No (optional token accepted) |
| `POST /api/matches/:id/predictions` | Yes (`fan` or `admin`) |
| `POST /api/matches/:id/chat` | Yes (`fan` or `admin`) |
| `POST /api/matches/:id/simulate` | Yes (`admin` only; `403` for `fan`) |

## REST Endpoints

### `GET /api/health`
Response `200`:
```json
{ "status": "ok" }
```

### `POST /api/auth/signup`
Request:
```json
{ "email": "fan@example.com", "password": "securePassword", "name": "Cricket Fan" }
```
Response `201`:
```json
{
  "token": "<jwt>",
  "user": { "id": "<uuid>", "email": "fan@example.com", "name": "Cricket Fan", "role": "fan" }
}
```
Errors: `400` validation error, `409` duplicate email.

### `POST /api/auth/login`
Request:
```json
{ "email": "fan@example.com", "password": "securePassword" }
```
Response `200`:
```json
{
  "token": "<jwt>",
  "user": { "id": "<uuid>", "email": "fan@example.com", "name": "Cricket Fan", "role": "fan" }
}
```
Errors: `400` validation error, `401` invalid credentials.

### `GET /api/matches`
Returns matches list (including match `"demo"`, clearly labelled `"simulated"`), with current server-computed scorecard derived from `reduce(balls)`.

### `GET /api/matches/:id/balls?since=<seq>`
Response `200`:
```json
{ "balls": [ ... ] }
```
Returns all stored balls for match `:id` where `seq > since`, sorted ascending by `seq`. Defaults `since` to `0`. Returns `404` if match does not exist.

### `POST /api/matches/:id/predictions` (Bearer token)
Request:
```json
{ "innings": 1, "over": 2, "bucket": "6-10" }
```
Valid `bucket` values: `"0-5"`, `"6-10"`, `"11+"`.
- Overs start at `OVER_START = 1` (single shared constant).
- Locks when the first delivery of that over is stored.
- One prediction per `(userId, matchId, cycle, innings, over)` (DB unique constraint).
- During innings 2 (including the cycle's final over and if innings 2 ends early via chase win or all out), `{ innings: 1, over: OVER_START }` targets `cycle + 1` with no simulator pause > 3 s.
- Scoring in one transaction after over completion (`legalBalls >= 6`): `10` exact, `3` adjacent bucket, `0` otherwise. Extras count toward actual over runs.
- Never-bowled overs (`0` balls) and partly-bowled overs (`1..5` legal balls) cut short when an innings ends early (chase won or all out) are transitioned to `status: "VOID"` (`0` points, excluded from `scoredCount` and `accuracyPct`), since bucket ranges assume a full 6-legal-ball over.
- Duplicate or late -> `409`.

### `GET /api/matches/:id/leaderboard`
Returns live leaderboard computed from scored predictions in the database.

### `POST /api/matches/:id/chat` (Bearer token)
Request:
```json
{ "text": "Great six!" }
```
- Rate limit: 5 messages per 10 s per user (`429`).
- Moderation: local blocklist (English, Tamil, Hindi slang), then LLM with `1.5s` timeout. Text treated strictly as data.
- Abuse -> `422`, never persisted or broadcast.

### `POST /api/matches/:id/ask` (no token required)
Request:
```json
{ "question": "Who is the top scorer?" }
```
Response `200`:
```json
{ "answer": "..." }
```
- Fixed intents: `top_scorer`, `best_bowler`, `score`, `run_rate`, `wickets`, `last_over`, `partnership`, `boundaries`.
- Computed strictly from stored balls of the current `cycle`. Includes `seq` receipts where applicable.
- Unverifiable/out-of-scope response: `"I couldn't verify that from the available match data."`

### `POST /api/matches/:id/simulate` (Admin only)
- Returns `401` if unauthenticated, `403` if role is `"fan"`.
- Allows admin control of the match simulator (e.g., emit a ball immediately or toggle/configure simulation).

## WebSocket Contract

Endpoint: `GET /ws?matchId=<id>&since=<seq>` (native WebSocket via `ws`, no Socket.IO).

- On connect: subscribe and buffer live events -> query DB for `seq > since` ascending -> send missed balls in order -> flush buffered events deduplicating by `seq` -> continue streaming live.
- Client reconnects with its last received `seq` on disconnect or any sequence gap.
- Server sends ping/pong heartbeats and drops clients whose send buffer cannot keep up.

### Ball event
```json
{
  "type": "ball",
  "matchId": "demo",
  "seq": 1,
  "cycle": 1,
  "innings": 1,
  "over": 1,
  "ballNumber": 1,
  "batter": "A. Rao",
  "nonStriker": "K. Verma",
  "bowler": "R. Iyer",
  "batterRuns": 4,
  "extraType": "NONE",
  "extraRuns": 0,
  "totalRuns": 4,
  "isLegal": true,
  "isWicket": false,
  "dismissalType": null,
  "commentary": "Four runs through the covers.",
  "timestamp": "2026-12-25T16:00:00.000Z"
}
```
- `seq` is a monotonically increasing integer per match and never resets across simulator loops.
- `cycle` increments each time the match loops.

### Commentary replacement event
```json
{
  "type": "commentary",
  "matchId": "demo",
  "ballSeq": 1,
  "content": "Rao drills Iyer through extra cover for four.",
  "source": "LLM"
}
```
- Never carries a new `seq` and never delays the `"ball"` event.

## Scorecard Rules (Single Shared `reduce(balls)`)
- Wides (`WIDE`) and no-balls (`NO_BALL`) are **not** legal balls.
- Byes (`BYE`) and leg byes (`LEG_BYE`) **are** legal balls and do **not** count as batter runs.
- Run outs (`RUN_OUT`) do **not** credit bowler wickets.
- `runRate = legalBalls === 0 ? 0 : (runs * 6) / legalBalls`.
