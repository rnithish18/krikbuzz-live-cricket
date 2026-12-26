import "dotenv/config";
import http from "node:http";
import { WebSocket } from "ws";
import { DEMO_MATCH_ID, reduce, type WsEvent } from "@krikbuzz/shared";
import { getPrisma, disconnectPrisma } from "../src/db/prisma.js";
import { RedisEventBus } from "../src/realtime/event-bus.js";
import { WsHub } from "../src/realtime/ws-hub.js";
import { PrismaMatchRepository } from "../src/services/match/match.repository.js";
import { MatchSimulator } from "../src/services/simulator/simulator.service.js";

function p(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((pct / 100) * s.length) - 1)]! * 100) / 100;
}

async function main() {
  const prisma = getPrisma();
  const matchRepo = new PrismaMatchRepository(prisma);
  const bus = await RedisEventBus.create(process.env.REDIS_URL!);
  const label = process.argv[2] ?? "run";
  const TICKS = 20;
  const CLIENTS = 50;

  const demoCount = await prisma.ball.count({ where: { matchId: DEMO_MATCH_ID } });
  const latestBefore = await prisma.ball.findFirst({
    where: { matchId: DEMO_MATCH_ID },
    orderBy: { seq: "desc" },
  });
  const startSeq = latestBefore?.seq ?? 0;
  const cycle = latestBefore?.cycle ?? 1;
  const cycleCount = await prisma.ball.count({ where: { matchId: DEMO_MATCH_ID, cycle } });
  console.log(`\n=== PROFILE [${label}] demo total=${demoCount}, currentCycle=${cycle} (${cycleCount} balls), clients=${CLIENTS}, ticks=${TICKS} ===`);

  const server = http.createServer();
  const hub = new WsHub(matchRepo, bus, { heartbeatIntervalMs: 60_000, fanRefreshIntervalMs: 60_000 });
  hub.attach(server);
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;

  // Connect 50 clients starting from startSeq (live steady-state).
  const latenciesBySeq = new Map<number, number[]>();
  const sockets: WebSocket[] = [];
  await Promise.all(
    Array.from({ length: CLIENTS }, () =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${DEMO_MATCH_ID}&since=${startSeq}`);
        sockets.push(ws);
        ws.once("open", () => resolve());
        ws.once("error", reject);
        ws.on("message", (raw) => {
          const now = performance.now();
          const ev = JSON.parse(raw.toString()) as WsEvent;
          if (ev.type === "ball" && ev.seq > startSeq) {
            const arr = latenciesBySeq.get(ev.seq) ?? [];
            arr.push(now);
            latenciesBySeq.set(ev.seq, arr);
          }
        });
      })
    )
  );
  await new Promise((r) => setTimeout(r, 300));

  // Instrument direct step breakdown on the REAL repository methods.
  const lockMs: number[] = [];
  const cycleReadMs: number[] = [];
  const reduceMs: number[] = [];
  const saveMs: number[] = [];
  const publishMs: number[] = [];
  const totalTickMs: number[] = [];
  const wsFromTickStartMs: number[] = [];
  const wsFromCreatedAtMs: number[] = [];

  const sim = new MatchSimulator(matchRepo, bus, {
    matchId: DEMO_MATCH_ID,
    intervalMs: 2000,
    random: () => 0.35,
  });

  // Also measure raw breakdown for each stage using real Prisma calls for transparent attribution.
  const origWithLock = matchRepo.withMatchLock.bind(matchRepo);
  const origPublish = bus.publish.bind(bus);
  let lastCreatedAtMs = 0;

  (matchRepo as unknown as { withMatchLock: typeof matchRepo.withMatchLock }).withMatchLock = async (matchId, fn) => {
    const t0 = performance.now();
    return origWithLock(matchId, async (ctx) => {
      const tLockAcquired = performance.now();
      lockMs.push(tLockAcquired - t0);

      const wrappedCtx = {
        ...ctx,
        getSnapshot: async () => {
          const sn0 = performance.now();
          const snap = await ctx.getSnapshot();
          lockMs[lockMs.length - 1] = lockMs[lockMs.length - 1]! + (performance.now() - sn0);
          return snap;
        },
        getBallsForCycle: async (c: number) => {
          const rc0 = performance.now();
          const balls = await ctx.getBallsForCycle(c);
          cycleReadMs.push(performance.now() - rc0);
          const rd0 = performance.now();
          reduce(balls, c);
          reduceMs.push(performance.now() - rd0);
          return balls;
        },
        saveBallAndUpdateMatch: async (ball: Parameters<typeof ctx.saveBallAndUpdateMatch>[0], next: Parameters<typeof ctx.saveBallAndUpdateMatch>[1]) => {
          const sv0 = performance.now();
          const saved = await ctx.saveBallAndUpdateMatch(ball, next);
          saveMs.push(performance.now() - sv0);
          lastCreatedAtMs = Date.parse(saved.timestamp);
          return saved;
        },
      };
      return fn(wrappedCtx);
    });
  };

  (bus as unknown as { publish: typeof bus.publish }).publish = async (matchId, event) => {
    const pb0 = performance.now();
    await origPublish(matchId, event);
    publishMs.push(performance.now() - pb0);
  };

  for (let i = 0; i < TICKS; i++) {
    const wallBefore = Date.now();
    const tickStart = performance.now();
    const ev = await sim.tick({ force: true });
    const tickEnd = performance.now();
    if (!ev) continue;
    totalTickMs.push(tickEnd - tickStart);

    // Wait until all 50 clients receive ev.seq
    const waitStart = Date.now();
    while (Date.now() - waitStart < 5000) {
      if ((latenciesBySeq.get(ev.seq)?.length ?? 0) >= CLIENTS) break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const arrivals = latenciesBySeq.get(ev.seq) ?? [];
    for (const arrPerf of arrivals) {
      wsFromTickStartMs.push(arrPerf - tickStart);
    }
    if (lastCreatedAtMs > 0) {
      const approxNowFromCreated = (Date.now() - wallBefore);
      // Compare using perf delta relative to tickStart aligned with wallBefore
      for (const arrPerf of arrivals) {
        const wallArrival = wallBefore + (arrPerf - tickStart);
        wsFromCreatedAtMs.push(Math.max(0, wallArrival - lastCreatedAtMs));
      }
      void approxNowFromCreated;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  for (const ws of sockets) ws.close();
  await hub.close(server);
  await new Promise<void>((r) => server.close(() => r()));
  await bus.close();
  await disconnectPrisma();

  console.log(`tick->50th client (full end-to-end): p50=${p(wsFromTickStartMs, 50)}ms, p95=${p(wsFromTickStartMs, 95)}ms, max=${p(wsFromTickStartMs, 100)}ms (n=${wsFromTickStartMs.length})`);
  console.log(`ball.timestamp->50 clients:          p50=${p(wsFromCreatedAtMs, 50)}ms, p95=${p(wsFromCreatedAtMs, 95)}ms, max=${p(wsFromCreatedAtMs, 100)}ms`);
  console.log(`totalTick (lock+read+save+pub):      p50=${p(totalTickMs, 50)}ms, p95=${p(totalTickMs, 95)}ms, max=${p(totalTickMs, 100)}ms`);
  console.log(`  lock acquire:                      p50=${p(lockMs, 50)}ms, p95=${p(lockMs, 95)}ms, max=${p(lockMs, 100)}ms`);
  console.log(`  cycleRead (getBallsForCycle):      p50=${p(cycleReadMs, 50)}ms, p95=${p(cycleReadMs, 95)}ms, max=${p(cycleReadMs, 100)}ms (calls=${cycleReadMs.length})`);
  console.log(`  reduce(cycleBalls):                p50=${p(reduceMs, 50)}ms, p95=${p(reduceMs, 95)}ms, max=${p(reduceMs, 100)}ms`);
  console.log(`  save (insert+update):              p50=${p(saveMs, 50)}ms, p95=${p(saveMs, 95)}ms, max=${p(saveMs, 100)}ms`);
  console.log(`  redis publish:                     p50=${p(publishMs, 50)}ms, p95=${p(publishMs, 95)}ms, max=${p(publishMs, 100)}ms`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
