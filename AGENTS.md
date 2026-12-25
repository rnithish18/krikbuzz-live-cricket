# AGENTS.md — KRIKBUZZ LIVE Working Rules

## Project & Workflow
- **Product**: KRIKBUZZ LIVE ("Every Ball. Every Moment. Every Fan.") — mobile-first, real-time cricket match centre. No mockups, no frontend-only data.
- **Phase workflow**: Build one phase at a time. After each phase: run tests, fix failures, commit, report briefly with measured results, and wait for user approval before starting the next phase.
- **Environment**: User runs Windows Command Prompt (`cmd.exe`), tests locally, pushes to GitHub, and deploys as a single Render web service serving both API (`/api`, `/ws`) and built client (`client/dist`). Always quote paths because the project folder contains spaces and parentheses.
- **Priority**: Mandatory features come before extras.
- **Honesty**: Never claim a result, latency, or pass count that you have not actually measured.

## Security & Database Hygiene
- Never commit secrets or `.env` files. Keep `.env.example` up to date with placeholder values only.
- Ask the user before running any destructive database command (drops, resets, truncates, `prisma migrate reset`, force pushes).
- Admin credentials come exclusively from environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`) during seeding.
- Always check user roles (`fan` / `admin`) on the server from the database. Public signup must ignore any `role` field.

## Architectural Rules
- Refer to `docs/contract.md` for exact REST API and `/ws` routes — do not rename them.
- Pure `ws` for WebSockets (no Socket.IO).
- Single shared `reduce(balls)` function in `shared/` is the sole scorecard calculation used by server and client.
- `OVER_START = 1` lives in one shared constant (`shared/src/constants.ts`).
- `seq` never resets; `cycle` separates simulator loops. Save every ball to PostgreSQL before publishing.
- LLM calls (Groq primary, Gemini fallback) go behind one `llm()` wrapper with timeout. Never allow the LLM to invent scores, SQL, or statistics.
- Design palette: `#090B0E`, `#11151A`, `#171C22`, `#C5F45B`, `#FF7438`, `#F5F7FA`, `#929BA7`, `#272E37`. Condensed display font with tabular numbers. No emojis, glassmorphism, or heavy gradients.
