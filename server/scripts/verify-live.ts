import { WebSocket } from "ws";
import type { WsEvent } from "@krikbuzz/shared";

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

const rawBase = (arg("url", process.env.LIVE_URL ?? "http://localhost:4000")).replace(/\/+$/, "");
const matchId = arg("matchId", "demo");
const clientCount = Number(arg("clients", "50"));
const watchMs = Number(arg("durationMs", "25000"));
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

async function main() {
  console.log(`\n=== Live 50-Client WS Verification: ${rawBase} (match=${matchId}, clients=${clientCount}, duration=${watchMs / 1000}s) ===`);

  const health = await fetch(`${rawBase}/api/health`).then((r) => r.json());
  console.log("Health:", health);

  const matchesRes = (await fetch(`${rawBase}/api/matches`).then((r) => r.json())) as {
    matches: Array<{ id: string; scorecard: { lastSeq: number } }>;
  };
  const target = matchesRes.matches.find((m) => m.id === matchId);
  if (!target) throw new Error(`Match "${matchId}" not found on ${rawBase}`);
  const startSince = Math.max(0, target.scorecard.lastSeq - 3);
  const liveCutoffSeq = target.scorecard.lastSeq;
  console.log(`Starting from since=${startSince} (current latest seq=${liveCutoffSeq}).`);

  interface ClientState {
    seqs: number[];
    liveLatencies: number[];
    lastSeq: number;
    closed: number | null;
    fans: number[];
  }

  const states: ClientState[] = [];
  const sockets: WebSocket[] = [];

  const connect = (since: number, state: ClientState) =>
    new Promise<WebSocket>((resolve, reject) => {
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
      ws.on("close", (code) => {
        state.closed = code;
      });
      ws.on("message", (raw) => {
        const now = Date.now();
        const ev = JSON.parse(raw.toString()) as WsEvent;
        if (ev.type === "ball") {
          state.seqs.push(ev.seq);
          if (ev.seq > state.lastSeq) state.lastSeq = ev.seq;
          if (ev.seq > liveCutoffSeq) {
            state.liveLatencies.push(now - Date.parse(ev.timestamp));
          }
        } else if (ev.type === "fans") {
          state.fans.push(ev.count);
        }
      });
    });

  await Promise.all(
    Array.from({ length: clientCount }, async () => {
      const st: ClientState = { seqs: [], liveLatencies: [], lastSeq: startSince, closed: null, fans: [] };
      states.push(st);
      const ws = await connect(startSince, st);
      sockets.push(ws);
    })
  );
  console.log(`All ${sockets.length} clients connected.`);

  // Run first half of watch duration, then drop 10 clients for 5s and reconnect with lastSeq!
  await new Promise((r) => setTimeout(r, Math.round(watchMs / 2)));
  const droppedIndices = Array.from({ length: Math.min(10, clientCount) }, (_, i) => i);
  console.log(`Dropping ${droppedIndices.length} clients for 5s to verify reconnect recovery...`);
  for (const idx of droppedIndices) {
    sockets[idx]!.close();
  }
  await new Promise((r) => setTimeout(r, 5000));
  for (const idx of droppedIndices) {
    const st = states[idx]!;
    sockets[idx] = await connect(st.lastSeq, st);
  }
  console.log(`Reconnected ${droppedIndices.length} clients with their lastSeq.`);

  await new Promise((r) => setTimeout(r, Math.round(watchMs / 2)));

  const maxSeqSeen = Math.max(...states.map((s) => s.lastSeq));
  let totalGaps = 0;
  let totalDups = 0;
  let totalOutOfOrder = 0;
  let behindMax = 0;
  const allLiveLatencies: number[] = [];

  for (const s of states) {
    const r = analyzeSeqs(s.seqs);
    totalGaps += r.gaps;
    totalDups += r.duplicates;
    totalOutOfOrder += r.outOfOrder;
    if (s.lastSeq < maxSeqSeen) behindMax += 1;
    allLiveLatencies.push(...s.liveLatencies);
  }

  for (const ws of sockets) ws.close();

  console.log("\n=== LIVE 50-CLIENT RESULTS ===");
  console.log(`Clients: ${clientCount}, maxSeqSeen: ${maxSeqSeen}, behindMax: ${behindMax}`);
  console.log(`Seq integrity across all clients: gaps=${totalGaps}, duplicates=${totalDups}, outOfOrder=${totalOutOfOrder}`);
  console.log(`Delivery latency (ball.timestamp -> client): p50=${pct(allLiveLatencies, 50)}ms, p95=${pct(allLiveLatencies, 95)}ms, max=${pct(allLiveLatencies, 100)}ms (n=${allLiveLatencies.length})`);
  const peakFan = Math.max(0, ...states.flatMap((s) => s.fans));
  console.log(`Peak fan count observed: ${peakFan}`);
}

main().catch((err) => {
  console.error("Live verification failed:", err);
  process.exit(1);
});
