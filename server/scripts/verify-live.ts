import { WebSocket } from "ws";
import type { WsEvent } from "@krikbuzz/shared";

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

const rawBase = (arg("url", process.env.LIVE_URL ?? "http://localhost:4000")).replace(/\/+$/, "");
const matchId = arg("matchId", "demo");
const clientCount = Number(arg("clients", "50"));
const watchMs = Number(arg("durationMs", "300000")); // Default: 5 minutes
const wsBase = rawBase.replace(/^https:/, "wss:").replace(/^http:/, "ws:");

function pct(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! * 100) / 100;
}

function analyzeSeqs(seqs: number[]) {
  const seen = new Set<number>();
  let gaps = 0;
  let duplicates = 0;
  let outOfOrder = 0;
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

async function measureSinceZeroReplay() {
  console.log(`\n=== Measuring since=0 replay size & time on ${rawBase} ===`);
  const restStart = performance.now();
  const restRes = await fetch(`${rawBase}/api/matches/${encodeURIComponent(matchId)}/balls?since=0`);
  if (!restRes.ok) {
    throw new Error(`REST /balls?since=0 failed with HTTP ${restRes.status}`);
  }
  const rawBody = await restRes.text();
  const restMs = Math.round(performance.now() - restStart);
  const restBytes = Buffer.byteLength(rawBody, "utf8");
  const parsed = JSON.parse(rawBody) as { balls: Array<{ seq: number }> };
  const ballCount = parsed.balls.length;
  const avgRestBytesPerBall = ballCount > 0 ? restBytes / ballCount : 0;

  // Also measure WS since=0 replay time & raw payload bytes
  let wsBytes = 0;
  let wsBalls = 0;
  const wsStart = performance.now();
  const targetSeq = ballCount > 0 ? parsed.balls[parsed.balls.length - 1]!.seq : 0;
  if (targetSeq > 0) {
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=0`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`WS since=0 replay timeout after 60s (${wsBalls}/${targetSeq})`));
      }, 60_000);
      ws.on("message", (raw) => {
        const str = raw.toString();
        wsBytes += Buffer.byteLength(str, "utf8");
        const ev = JSON.parse(str) as WsEvent;
        if (ev.type === "ball") {
          wsBalls += 1;
          if (ev.seq >= targetSeq) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }
  const wsMs = Math.round(performance.now() - wsStart);
  const avgWsBytesPerBall = wsBalls > 0 ? wsBytes / wsBalls : 0;

  // 24h projection at 1 ball every 2s = 43,200 balls/day
  const ballsPerDay = 43_200;
  const estRestMb24h = ((avgRestBytesPerBall * ballsPerDay) / (1024 * 1024)).toFixed(2);
  const estWsMb24h = ((avgWsBytesPerBall * ballsPerDay) / (1024 * 1024)).toFixed(2);
  const estWsSec24h = wsBalls > 0 ? ((wsMs / wsBalls) * ballsPerDay / 1000).toFixed(1) : "n/a";

  console.log(`REST GET /balls?since=0: balls=${ballCount}, bytes=${restBytes} (${(restBytes / 1024).toFixed(1)} KB), avg=${avgRestBytesPerBall.toFixed(1)} B/ball, time=${restMs}ms`);
  console.log(`WS /ws?since=0:          balls=${wsBalls}, bytes=${wsBytes} (${(wsBytes / 1024).toFixed(1)} KB), avg=${avgWsBytesPerBall.toFixed(1)} B/ball, time=${wsMs}ms`);
  console.log(`24h projection (43,200 balls @ 1/2s): REST ~${estRestMb24h} MB, WS ~${estWsMb24h} MB, linear WS time ~${estWsSec24h}s`);
}

async function measureClockOffsetMs(): Promise<{ srvMinusLocalMs: number | null; rttMs: number }> {
  const t0 = Date.now();
  const res = await fetch(`${rawBase}/api/health`);
  const t1 = Date.now();
  const dateHeader = res.headers.get("date");
  if (!dateHeader) return { srvMinusLocalMs: null, rttMs: t1 - t0 };
  const srvMs = Date.parse(dateHeader);
  if (!Number.isFinite(srvMs)) return { srvMinusLocalMs: null, rttMs: t1 - t0 };
  const mid = Math.round((t0 + t1) / 2);
  // HTTP Date is truncated to whole seconds (±500ms quantization).
  return { srvMinusLocalMs: srvMs + 500 - mid, rttMs: t1 - t0 };
}

async function main() {
  console.log(`\n=== Live 50-Client WS Verification: ${rawBase} (match=${matchId}, clients=${clientCount}, duration=${watchMs / 1000}s) ===`);

  const health = await fetch(`${rawBase}/api/health`).then((r) => r.json());
  console.log("Health:", health);
  const clock = await measureClockOffsetMs();
  console.log(`Clock offset probe (HTTP Date ±500ms): srvMinusLocalMs=${clock.srvMinusLocalMs ?? "n/a"}, rtt=${clock.rttMs}ms`);

  await measureSinceZeroReplay();

  if (watchMs <= 0) return;

  const matchesRes = (await fetch(`${rawBase}/api/matches`).then((r) => r.json())) as {
    matches: Array<{ id: string; scorecard: { lastSeq: number } }>;
  };
  const target = matchesRes.matches.find((m) => m.id === matchId);
  if (!target) throw new Error(`Match "${matchId}" not found on ${rawBase}`);
  const startSince = Math.max(0, target.scorecard.lastSeq - 3);
  const liveCutoffSeq = target.scorecard.lastSeq;
  console.log(`Starting live 50-client watch from since=${startSince} (current latest seq=${liveCutoffSeq}).`);

  interface ClientState {
    id: number;
    seqs: number[];
    liveLatencies: number[];
    lastSeq: number;
    ignoreCutoffSeq: number;
    closes: Array<{ socketGen: number; code: number; reason: string; atSeq: number }>;
    dupSamples: Array<{ seq: number; socketGen: number; prevGen: number | undefined }>;
    seenBySeq: Map<number, number>;
    fans: number[];
  }

  const states: ClientState[] = new Array(clientCount);
  const sockets: WebSocket[] = new Array(clientCount);
  let socketCounter = 0;

  const connect = (since: number, state: ClientState) =>
    new Promise<WebSocket>((resolve, reject) => {
      const socketGen = ++socketCounter;
      const ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`);
      const timer = setTimeout(() => reject(new Error("WS open timeout")), 15_000);
      ws.once("open", () => {
        clearTimeout(timer);
        resolve(ws);
      });
      ws.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      ws.on("close", (code, reason) => {
        state.closes.push({ socketGen, code, reason: reason.toString(), atSeq: state.lastSeq });
      });
      ws.on("message", (raw) => {
        const now = Date.now();
        const ev = JSON.parse(raw.toString()) as WsEvent;
        if (ev.type === "ball") {
          if (state.seenBySeq.has(ev.seq)) {
            if (state.dupSamples.length < 5) {
              state.dupSamples.push({
                seq: ev.seq,
                socketGen,
                prevGen: state.seenBySeq.get(ev.seq),
              });
            }
          } else {
            state.seenBySeq.set(ev.seq, socketGen);
          }
          state.seqs.push(ev.seq);
          if (ev.seq > state.lastSeq) state.lastSeq = ev.seq;
          // Exclude balls replayed on initial connect or after an intentional 6s drop.
          if (ev.seq > state.ignoreCutoffSeq) {
            state.liveLatencies.push(now - Date.parse(ev.timestamp));
          }
        } else if (ev.type === "fans") {
          state.fans.push(ev.count);
        }
      });
    });

  await Promise.all(
    Array.from({ length: clientCount }, async (_, id) => {
      const st: ClientState = {
        id,
        seqs: [],
        liveLatencies: [],
        lastSeq: startSince,
        ignoreCutoffSeq: liveCutoffSeq,
        closes: [],
        dupSamples: [],
        seenBySeq: new Map(),
        fans: [],
      };
      states[id] = st;
      sockets[id] = await connect(startSince, st);
    })
  );
  console.log(`All ${sockets.length} clients connected.`);

  // Drop 10 clients midway for 6s and reconnect with lastSeq
  await new Promise((r) => setTimeout(r, Math.round(watchMs / 2)));
  const droppedIndices = Array.from({ length: Math.min(10, clientCount) }, (_, i) => i);
  console.log(`Dropping ${droppedIndices.length} clients for 6s to verify reconnect recovery...`);
  for (const idx of droppedIndices) {
    await new Promise<void>((resolve) => {
      const ws = sockets[idx]!;
      if (ws.readyState === WebSocket.CLOSED) return resolve();
      ws.once("close", () => resolve());
      ws.close();
    });
  }
  await new Promise((r) => setTimeout(r, 6000));
  const afterDropMatches = (await fetch(`${rawBase}/api/matches`).then((r) => r.json())) as {
    matches: Array<{ id: string; scorecard: { lastSeq: number } }>;
  };
  const resumeCutoffSeq =
    afterDropMatches.matches.find((m) => m.id === matchId)?.scorecard.lastSeq ?? liveCutoffSeq;
  for (const idx of droppedIndices) {
    const st = states[idx]!;
    st.ignoreCutoffSeq = Math.max(st.ignoreCutoffSeq, resumeCutoffSeq);
    sockets[idx] = await connect(st.lastSeq, st);
  }
  console.log(`Reconnected ${droppedIndices.length} clients with their lastSeq (resumeCutoffSeq=${resumeCutoffSeq}).`);

  await new Promise((r) => setTimeout(r, Math.round(watchMs / 2)));

  const maxSeqSeen = Math.max(...states.map((s) => s.lastSeq));
  let totalGaps = 0;
  let totalDups = 0;
  let totalOutOfOrder = 0;
  let behindMax = 0;
  const allLiveLatencies: number[] = [];
  const dupDiagnostics: Array<{ id: number; dups: number; samples: ClientState["dupSamples"] }> = [];
  const behindDiagnostics: Array<{ id: number; lastSeq: number; closes: ClientState["closes"] }> = [];

  for (const s of states) {
    const r = analyzeSeqs(s.seqs);
    totalGaps += r.gaps;
    totalDups += r.duplicates;
    totalOutOfOrder += r.outOfOrder;
    if (r.duplicates > 0 && dupDiagnostics.length < 10) {
      dupDiagnostics.push({ id: s.id, dups: r.duplicates, samples: s.dupSamples });
    }
    if (s.lastSeq < maxSeqSeen) {
      behindMax += 1;
      if (behindDiagnostics.length < 10) {
        behindDiagnostics.push({ id: s.id, lastSeq: s.lastSeq, closes: s.closes });
      }
    }
    allLiveLatencies.push(...s.liveLatencies);
  }

  for (const ws of sockets) ws.close();

  const offset = clock.srvMinusLocalMs ?? 0;
  console.log("\n=== LIVE 50-CLIENT RESULTS ===");
  console.log(`Clients: ${clientCount}, maxSeqSeen: ${maxSeqSeen}, behindMax: ${behindMax}`);
  console.log(`Seq integrity across all clients: gaps=${totalGaps}, duplicates=${totalDups}, outOfOrder=${totalOutOfOrder}`);
  console.log(`Raw delivery latency (ball.timestamp -> client): p50=${pct(allLiveLatencies, 50)}ms, p95=${pct(allLiveLatencies, 95)}ms, max=${pct(allLiveLatencies, 100)}ms (n=${allLiveLatencies.length})`);
  if (clock.srvMinusLocalMs !== null) {
    console.log(`Clock-adjusted latency (approx ±500ms via HTTP Date): p50=${Math.round(pct(allLiveLatencies, 50) + offset)}ms, p95=${Math.round(pct(allLiveLatencies, 95) + offset)}ms, max=${Math.round(pct(allLiveLatencies, 100) + offset)}ms`);
  }
  const peakFan = Math.max(0, ...states.flatMap((s) => s.fans));
  console.log(`Peak fan count observed: ${peakFan}`);
  if (dupDiagnostics.length > 0) {
    console.log("Duplicate diagnostics:", JSON.stringify(dupDiagnostics));
  }
  if (behindDiagnostics.length > 0) {
    console.log("Behind-max diagnostics:", JSON.stringify(behindDiagnostics));
  }
  const unexpectedCloses = states.filter((s) => s.closes.some((c) => c.code !== 1000 && c.code !== 1005));
  if (unexpectedCloses.length > 0) {
    console.log("Unexpected close sample:", JSON.stringify(unexpectedCloses.slice(0, 10).map((s) => ({ id: s.id, closes: s.closes }))));
  }
}

main().catch((err) => {
  console.error("Live verification failed:", err);
  process.exit(1);
});
