import "dotenv/config";
import { spawn, exec as execCb, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import type { BallWsEvent, WsEvent } from "@krikbuzz/shared";
import { getPrisma, disconnectPrisma } from "../src/db/prisma.js";
import { RedisEventBus } from "../src/realtime/event-bus.js";
import { WsHub } from "../src/realtime/ws-hub.js";
import { PrismaMatchRepository } from "../src/services/match/match.repository.js";
import { MatchSimulator } from "../src/services/simulator/simulator.service.js";

const execAsync = promisify(execCb);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(serverRoot, "..");

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)]! * 100) / 100;
}

function analyzeSeqs(seqs: number[]): { gaps: number; duplicates: number; outOfOrder: number } {
  const seen = new Set<number>();
  let duplicates = 0;
  let outOfOrder = 0;
  let gaps = 0;

  for (let i = 0; i < seqs.length; i++) {
    const s = seqs[i]!;
    if (seen.has(s)) duplicates += 1;
    seen.add(s);
    if (i > 0) {
      const prev = seqs[i - 1]!;
      if (s < prev) outOfOrder += 1;
      else if (s > prev + 1) gaps += s - prev - 1;
    }
  }
  return { gaps, duplicates, outOfOrder };
}

async function waitForHealth(port: number, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server on port ${port} did not become healthy in ${timeoutMs}ms`);
}

function spawnServer(port: number): {
  proc: ChildProcess;
  lastEmitted: () => { seq: number; at: number } | null;
} {
  let latest: { seq: number; at: number } | null = null;
  const proc = spawn(process.execPath, [path.join(serverRoot, "dist", "index.js")], {
    cwd: serverRoot,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "development",
      SIMULATOR_ENABLED: "true",
      SIMULATOR_INTERVAL_MS: "2000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (buf) => {
    const text = buf.toString();
    for (const line of text.split(/\r?\n/)) {
      if (!line) continue;
      const m = line.match(/\[sim:\d+\] emitted match=\S+ seq=(\d+)/);
      if (m) {
        latest = { seq: Number(m[1]), at: Date.now() };
      }
      if (line.includes("[redis") || line.includes("[ws]") || line.includes("listening") || line.includes("[simulator] publish failed")) {
        console.log(`[inst:${port}] ${line}`);
      }
    }
  });
  proc.stderr.on("data", (buf) => {
    const text = buf.toString().trim();
    if (text) console.error(`[inst:${port}:err] ${text}`);
  });

  return { proc, lastEmitted: () => latest };
}

interface TrackedClient {
  label: string;
  ws: WebSocket;
  seqs: number[];
  latencies: number[];
  steadyLatencies: number[];
  fanCounts: number[];
  lastSeq: number;
  receivedSince: number[];
  closedCode: number | null;
}

function connectClient(
  port: number,
  matchId: string,
  since: number,
  label: string,
  recordLatencyFromMs?: () => number,
  isInOutageWindow?: () => boolean
): Promise<TrackedClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${matchId}&since=${since}`);
    const tc: TrackedClient = {
      label,
      ws,
      seqs: [],
      latencies: [],
      steadyLatencies: [],
      fanCounts: [],
      lastSeq: since,
      receivedSince: [],
      closedCode: null,
    };
    const timer = setTimeout(() => reject(new Error(`WS connect timeout for ${label}`)), 10_000);
    ws.once("open", () => {
      clearTimeout(timer);
      resolve(tc);
    });
    ws.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    ws.on("close", (code) => {
      tc.closedCode = code;
    });
    ws.on("message", (raw) => {
      const now = Date.now();
      const ev = JSON.parse(raw.toString()) as WsEvent;
      if (ev.type === "ball") {
        tc.seqs.push(ev.seq);
        tc.lastSeq = Math.max(tc.lastSeq, ev.seq);
        tc.receivedSince.push(now);
        const minTs = recordLatencyFromMs ? recordLatencyFromMs() : 0;
        if (now >= minTs) {
          const lat = now - Date.parse(ev.timestamp);
          tc.latencies.push(lat);
          if (!isInOutageWindow || !isInOutageWindow()) {
            tc.steadyLatencies.push(lat);
          }
        }
      } else if (ev.type === "fans") {
        tc.fanCounts.push(ev.count);
      }
    });
  });
}

async function runSoak() {
  const DURATION_MS = Number(process.env.SOAK_DURATION_MS ?? 300_000); // 5 minutes
  console.log(`\n=== Phase 2.5 Two-Instance Soak Test (${DURATION_MS / 1000}s) ===`);

  const prisma = getPrisma();
  const initialLatest = await prisma.ball.findFirst({
    where: { matchId: "demo" },
    orderBy: { seq: "desc" },
  });
  const baseSeq = initialLatest?.seq ?? 0;

  let inst1 = spawnServer(4101);
  let inst2 = spawnServer(4102);

  try {
    await Promise.all([waitForHealth(4101), waitForHealth(4102)]);
    console.log("Both server instances healthy on ports 4101 and 4102.");

    const startTime = Date.now();
    const latencyAfter = () => startTime + 1000;
    let inOutageWindow = false;
    const isOutage = () => inOutageWindow;

    const c1 = await connectClient(4101, "demo", baseSeq, "c1-4101", latencyAfter, isOutage);
    const c2 = await connectClient(4102, "demo", baseSeq, "c2-4102", latencyAfter, isOutage);

    // Phase A: check cluster-wide fan count (2 clients initially)
    await new Promise((r) => setTimeout(r, 1500));
    const cExtra1 = await connectClient(4101, "demo", baseSeq, "cExtra1-4101", latencyAfter, isOutage);
    const cExtra2 = await connectClient(4102, "demo", baseSeq, "cExtra2-4102", latencyAfter, isOutage);
    await new Promise((r) => setTimeout(r, 1500));

    const fanCountSeenOnC1When4 = c1.fanCounts.includes(4);
    const fanCountSeenOnC2When4 = c2.fanCounts.includes(4);
    console.log(
      `Fan count check (4 expected across 2 instances): c1=${JSON.stringify(c1.fanCounts)} c2=${JSON.stringify(c2.fanCounts)}`
    );

    cExtra1.ws.close();
    cExtra2.ws.close();
    await new Promise((r) => setTimeout(r, 1500));
    console.log(
      `After closing 2 extra clients (2 expected): c1_last=${c1.fanCounts[c1.fanCounts.length - 1]} c2_last=${c2.fanCounts[c2.fanCounts.length - 1]}`
    );

    // Phase B: Redis outage test mid-soak (async exec so WS client event loop keeps answering pings!)
    await new Promise((r) => setTimeout(r, 10_000));
    console.log("\n--- Triggering Redis outage (docker compose stop redis) ---");
    inOutageWindow = true;
    const preOutageLatest = await prisma.ball.findFirst({ where: { matchId: "demo" }, orderBy: { seq: "desc" } });
    const preOutageSeq = preOutageLatest?.seq ?? baseSeq;
    await execAsync("docker compose stop redis", { cwd: repoRoot });
    await new Promise((r) => setTimeout(r, 10_000));
    const midOutageLatest = await prisma.ball.findFirst({ where: { matchId: "demo" }, orderBy: { seq: "desc" } });
    const midOutageSeq = midOutageLatest?.seq ?? preOutageSeq;
    console.log(`Balls persisted during Redis outage: ${midOutageSeq - preOutageSeq} (seq ${preOutageSeq} -> ${midOutageSeq})`);

    await execAsync("docker compose start redis", { cwd: repoRoot });
    // Wait up to 20s for both clients to catch up to DB latest via reconnect backfill.
    const recStart = Date.now();
    let postSeq = midOutageSeq;
    while (Date.now() - recStart < 20_000) {
      const latestNow = await prisma.ball.findFirst({ where: { matchId: "demo" }, orderBy: { seq: "desc" } });
      postSeq = latestNow?.seq ?? midOutageSeq;
      if (c1.lastSeq >= postSeq - 1 && c2.lastSeq >= postSeq - 1 && c1.lastSeq >= midOutageSeq && c2.lastSeq >= midOutageSeq) {
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    inOutageWindow = false;
    console.log(
      `Post-Redis-recovery check (target seq >= ${midOutageSeq}): c1_last=${c1.lastSeq} (closed=${c1.closedCode}), c2_last=${c2.lastSeq} (closed=${c2.closedCode}), db_latest=${postSeq}`
    );

    // Phase C: Failover test (at ~120s or midway) - kill whichever instance emitted the latest ball!
    const waitBeforeFailover = Math.max(5_000, Math.min(90_000, DURATION_MS / 3));
    await new Promise((r) => setTimeout(r, waitBeforeFailover));

    const e1 = inst1.lastEmitted();
    const e2 = inst2.lastEmitted();
    const activePort = (e1?.at ?? 0) >= (e2?.at ?? 0) ? 4101 : 4102;
    const survivorPort = activePort === 4101 ? 4102 : 4101;
    const active = activePort === 4101 ? inst1 : inst2;
    const survivor = activePort === 4101 ? inst2 : inst1;
    const survivorClient = survivorPort === 4101 ? c1 : c2;
    const droppedClient = activePort === 4101 ? c1 : c2;

    const killTime = Date.now();
    const seqBeforeKill = Math.max(e1?.seq ?? 0, e2?.seq ?? 0);
    console.log(`\n--- Failover test: killing active instance ${activePort} (last seq=${seqBeforeKill}) ---`);
    active.proc.kill("SIGKILL");

    let failoverTimeMs = -1;
    let firstSurvivorSeq = -1;
    const pollStart = Date.now();
    while (Date.now() - pollStart < 15_000) {
      const se = survivor.lastEmitted();
      if (se && se.seq > seqBeforeKill) {
        failoverTimeMs = se.at - killTime;
        firstSurvivorSeq = se.seq;
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    console.log(
      `Failover result: survivor=${survivorPort} emitted seq=${firstSurvivorSeq} in ${failoverTimeMs}ms after kill`
    );

    // Reconnect dropped client to surviving instance with its lastSeq to confirm recovery.
    const c1Recovered = await connectClient(
      survivorPort,
      "demo",
      droppedClient.lastSeq,
      `${droppedClient.label}-reconnected`,
      latencyAfter
    );

    // Run remaining soak duration with surviving instance (and restart killed instance to verify smooth rejoin)
    await new Promise((r) => setTimeout(r, 6000));
    console.log(`Restarting instance on port ${activePort} to rejoin cluster...`);
    if (activePort === 4101) inst1 = spawnServer(4101);
    else inst2 = spawnServer(4102);
    await waitForHealth(activePort);

    const remaining = Math.max(5_000, DURATION_MS - (Date.now() - startTime));
    console.log(`Continuing soak for ${Math.round(remaining / 1000)}s...`);
    await new Promise((r) => setTimeout(r, remaining));

    // Record close code BEFORE tearing down test sockets.
    const survivorClosedBeforeTeardown = survivorClient.closedCode;
    const droppedClosedBeforeTeardown = droppedClient.closedCode;

    // Close clients & report
    c1.ws.close();
    c2.ws.close();
    c1Recovered.ws.close();
    await new Promise((r) => setTimeout(r, 300));

    const combinedDropped = [
      ...droppedClient.seqs,
      ...c1Recovered.seqs.filter((s) => s > droppedClient.lastSeq),
    ];
    const statsSurvivor = analyzeSeqs(survivorClient.seqs);
    const statsCombined = analyzeSeqs(combinedDropped);
    const dbBalls = await prisma.ball.findMany({
      where: { matchId: "demo", seq: { gt: baseSeq } },
      orderBy: { seq: "asc" },
      select: { seq: true, createdAt: true },
    });
    const dbStats = analyzeSeqs(dbBalls.map((b) => b.seq));
    const intervals: number[] = [];
    for (let i = 1; i < dbBalls.length; i++) {
      intervals.push(dbBalls[i]!.createdAt.getTime() - dbBalls[i - 1]!.createdAt.getTime());
    }

    // Also measure live-only steady-state latencies separately from Redis outage backfill spikes.
    const allLatencies = survivorClient.latencies.filter((x) => x >= 0);
    const steadyLatencies = survivorClient.steadyLatencies.filter((x) => x >= 0);

    console.log("\n=== SOAK RESULTS ===");
    console.log(`Duration: ${Math.round((Date.now() - startTime) / 1000)}s`);
    console.log(`DB balls written: ${dbBalls.length} (seq ${baseSeq + 1}..${dbBalls[dbBalls.length - 1]?.seq ?? baseSeq})`);
    console.log(`DB seq check: gaps=${dbStats.gaps}, duplicates=${dbStats.duplicates}, outOfOrder=${dbStats.outOfOrder}`);
    console.log(`DB ball interval (ms): avg=${intervals.length ? Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length) : 0}, p95=${percentile(intervals, 95)}, max=${Math.max(0, ...intervals)}`);
    console.log(`Survivor client (${survivorClient.label}): received=${survivorClient.seqs.length}, gaps=${statsSurvivor.gaps}, duplicates=${statsSurvivor.duplicates}, outOfOrder=${statsSurvivor.outOfOrder}, closedBeforeTeardown=${survivorClosedBeforeTeardown}`);
    console.log(`Failed-over client (${droppedClient.label} -> reconnected): received=${combinedDropped.length}, gaps=${statsCombined.gaps}, duplicates=${statsCombined.duplicates}, outOfOrder=${statsCombined.outOfOrder}, origClosedCode=${droppedClosedBeforeTeardown}`);
    console.log(`Survivor steady-state latency (outside Redis outage): p95=${percentile(steadyLatencies, 95)}ms, max=${Math.max(0, ...steadyLatencies)}ms (n=${steadyLatencies.length})`);
    console.log(`Survivor delivery latency (includes Redis outage backfill): p95=${percentile(allLatencies, 95)}ms, max=${Math.max(0, ...allLatencies)}ms`);
    console.log(`Cluster fan count saw 4 across both instances: c1=${fanCountSeenOnC1When4}, c2=${fanCountSeenOnC2When4}`);
    console.log(`Failover time: ${failoverTimeMs}ms`);
    console.log(`Balls saved during Redis outage: ${midOutageSeq - preOutageSeq}`);
  } finally {
    inst1.proc.kill("SIGKILL");
    inst2.proc.kill("SIGKILL");
    await disconnectPrisma();
  }
}

async function runReplay5k() {
  console.log("\n=== Phase 2.5 5,000+ Balls x 50 Clients Replay Test ===");
  const prisma = getPrisma();
  const matchId = "verify-5k";
  const INITIAL_BALLS = 5000;
  const CLIENT_COUNT = 50;

  // Ensure test match exists
  await prisma.match.upsert({
    where: { id: matchId },
    update: { simulatorEnabled: true },
    create: {
      id: matchId,
      name: "Load Test 5K (Simulated)",
      tournament: "Verification Series",
      teamA: "Alpha XI",
      teamB: "Beta XI",
      teamAShort: "ALP",
      teamBShort: "BET",
      oversPerInnings: 1000, // keep inside cycle 1 easily
      isSimulated: true,
      battingTeam: "Alpha XI",
      bowlingTeam: "Beta XI",
      simulatorEnabled: true,
    },
  });

  const existingCount = await prisma.ball.count({ where: { matchId } });
  if (existingCount < INITIAL_BALLS) {
    const missing = INITIAL_BALLS - existingCount;
    const rows = Array.from({ length: missing }, (_, i) => {
      const seq = existingCount + i + 1;
      return {
        matchId,
        seq,
        cycle: 1,
        innings: 1,
        over: Math.floor((seq - 1) / 6) + 1,
        ballNumber: ((seq - 1) % 6) + 1,
        batter: "A. Rao",
        nonStriker: "K. Verma",
        bowler: "R. Iyer",
        batterRuns: seq % 4 === 0 ? 4 : seq % 6 === 0 ? 6 : 1,
        extraType: "NONE" as const,
        extraRuns: 0,
        isLegal: true,
        isWicket: false,
        dismissalType: null,
        strikerOut: true,
      };
    });
    for (let i = 0; i < rows.length; i += 1000) {
      await prisma.ball.createMany({ data: rows.slice(i, i + 1000) });
    }
  }
  const totalSeeded = await prisma.ball.count({ where: { matchId } });
  console.log(`Test match "${matchId}" has ${totalSeeded} balls in PostgreSQL.`);

  const matchRepo = new PrismaMatchRepository(prisma);
  const bus = await RedisEventBus.create(process.env.REDIS_URL!);
  const sim = new MatchSimulator(matchRepo, bus, {
    matchId,
    intervalMs: 2000,
    random: () => 0.35,
  });

  const server = http.createServer();
  const hub = new WsHub(matchRepo, bus);
  hub.attach(server);
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;

  // Start simulator while 50 clients replay from since=0!
  sim.start();
  const replayStart = Date.now();

  const clients: Array<{
    seqs: number[];
    replayBufferedLatencies: number[];
    steadyLiveLatencies: number[];
    closedEarly: number | null;
    doneReplayAt: number | null;
  }> = [];
  let replayDoneSeq = Infinity;

  const sockets: WebSocket[] = [];
  const connectPromises = Array.from({ length: CLIENT_COUNT }, () => {
    const state = {
      seqs: [] as number[],
      replayBufferedLatencies: [] as number[],
      steadyLiveLatencies: [] as number[],
      closedEarly: null as number | null,
      doneReplayAt: null as number | null,
    };
    clients.push(state);
    return new Promise<void>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${matchId}&since=0`);
      sockets.push(ws);
      ws.once("open", () => resolve());
      ws.once("error", () => resolve());
      ws.on("close", (code) => {
        if (state.seqs.length < totalSeeded) state.closedEarly = code;
      });
      ws.on("message", (raw) => {
        const now = Date.now();
        const ev = JSON.parse(raw.toString()) as WsEvent;
        if (ev.type === "ball") {
          state.seqs.push(ev.seq);
          if (ev.seq === totalSeeded && state.doneReplayAt === null) {
            state.doneReplayAt = now - replayStart;
          }
          if (ev.seq > totalSeeded) {
            const lat = now - Date.parse(ev.timestamp);
            if (ev.seq > replayDoneSeq) state.steadyLiveLatencies.push(lat);
            else state.replayBufferedLatencies.push(lat);
          }
        }
      });
    });
  });

  await Promise.all(connectPromises);
  console.log(`All ${CLIENT_COUNT} WebSocket clients connected.`);

  // First wait until all 50 clients finish replaying totalSeeded.
  const replayWaitStart = Date.now();
  while (Date.now() - replayWaitStart < 120_000) {
    if (clients.every((c) => c.doneReplayAt !== null)) {
      const latestNow = await prisma.ball.findFirst({ where: { matchId }, orderBy: { seq: "desc" } });
      replayDoneSeq = latestNow?.seq ?? totalSeeded;
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  // Then capture at least 3 post-replay steady-state live balls across all 50 clients.
  const targetSeq = replayDoneSeq + 3;
  const steadyWaitStart = Date.now();
  while (Date.now() - steadyWaitStart < 30_000) {
    if (clients.every((c) => (c.seqs[c.seqs.length - 1] ?? 0) >= targetSeq)) {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  sim.stop();
  await new Promise((r) => setTimeout(r, 500));
  const finalLatest = await prisma.ball.findFirst({ where: { matchId }, orderBy: { seq: "desc" } });
  const finalSeq = finalLatest?.seq ?? totalSeeded;

  for (const ws of sockets) ws.close();
  await hub.close(server);
  await new Promise<void>((r) => server.close(() => r()));
  await bus.close();
  await disconnectPrisma();

  let disconnected = 0;
  let totalGaps = 0;
  let totalDups = 0;
  let totalOutOfOrder = 0;
  let missingFinal = 0;
  const replayTimes: number[] = [];
  const bufferedLatencies: number[] = [];
  const steadyLatencies: number[] = [];

  for (const c of clients) {
    if (c.closedEarly !== null) disconnected += 1;
    const s = analyzeSeqs(c.seqs);
    totalGaps += s.gaps;
    totalDups += s.duplicates;
    totalOutOfOrder += s.outOfOrder;
    if (c.seqs[c.seqs.length - 1] !== finalSeq) missingFinal += 1;
    if (c.doneReplayAt !== null) replayTimes.push(c.doneReplayAt);
    bufferedLatencies.push(...c.replayBufferedLatencies);
    steadyLatencies.push(...c.steadyLiveLatencies);
  }

  console.log("\n=== 5K REPLAY x 50 CLIENTS RESULTS ===");
  console.log(`Final expected seq: ${finalSeq} (${totalSeeded} seeded + ${finalSeq - totalSeeded} live; replayDoneSeq=${replayDoneSeq})`);
  console.log(`Clients connected: ${CLIENT_COUNT}, disconnected early: ${disconnected}, missing final seq: ${missingFinal}`);
  console.log(`Total across all 50 clients: gaps=${totalGaps}, duplicates=${totalDups}, outOfOrder=${totalOutOfOrder}`);
  console.log(`Replay completion time (ms): p95=${percentile(replayTimes, 95)}, max=${Math.max(0, ...replayTimes)}`);
  console.log(`Buffered live balls during replay (ms): p95=${percentile(bufferedLatencies, 95)}, max=${Math.max(0, ...bufferedLatencies)}`);
  console.log(`Post-replay steady-state live latency (ms): p95=${percentile(steadyLatencies, 95)}, max=${Math.max(0, ...steadyLatencies)}`);
}

const mode = process.argv[2] ?? "soak";
if (mode === "soak") {
  runSoak().catch((err) => {
    console.error("Soak failed:", err);
    process.exit(1);
  });
} else if (mode === "replay5k") {
  runReplay5k().catch((err) => {
    console.error("Replay5k failed:", err);
    process.exit(1);
  });
} else {
  console.error(`Unknown mode: ${mode}. Use "soak" or "replay5k".`);
  process.exit(1);
}
