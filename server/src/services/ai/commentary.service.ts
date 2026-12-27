import type { PrismaClient } from "@prisma/client";
import { ballTotalRuns, type BallRecord } from "@krikbuzz/shared";
import type { EventBus } from "../../realtime/event-bus.js";
import { ALL_SIM_PLAYERS } from "../simulator/simulator.service.js";
import { buildBallFacts, validateGroundedLine } from "./grounding.js";
import type { LlmClient } from "./llm.js";

export interface CommentaryStats {
  templatesSaved: number;
  skippedNoFans: number;
  batchesSent: number;
  llmLinesChecked: number;
  llmLinesAccepted: number;
  llmLinesRejected: number;
  rejectionRate: number;
  recentRejections: string[];
}

export function buildTemplateCommentary(ball: BallRecord): string {
  const ov = `${ball.over}.${ball.ballNumber}`;
  const total = ballTotalRuns(ball);
  if (ball.isWicket) {
    const how = (ball.dismissalType ?? "BOWLED").toLowerCase().replace("_", " ");
    return `${ov} WICKET! ${ball.batter} is ${how}, bowled by ${ball.bowler}.`;
  }
  if (ball.extraType === "WIDE") {
    return `${ov} Wide ball from ${ball.bowler} to ${ball.batter}, ${ball.extraRuns} extra.`;
  }
  if (ball.extraType === "NO_BALL") {
    return `${ov} No ball from ${ball.bowler}, ${total} total runs added.`;
  }
  if (ball.extraType === "BYE") {
    return `${ov} ${ball.extraRuns} bye taken off ${ball.bowler}.`;
  }
  if (ball.extraType === "LEG_BYE") {
    return `${ov} ${ball.extraRuns} leg bye off ${ball.batter} against ${ball.bowler}.`;
  }
  if (ball.batterRuns === 6) {
    return `${ov} SIX! ${ball.batter} launches ${ball.bowler} over the rope.`;
  }
  if (ball.batterRuns === 4) {
    return `${ov} FOUR! ${ball.batter} sends ${ball.bowler} to the fence.`;
  }
  if (ball.batterRuns === 0) {
    return `${ov} Dot ball from ${ball.bowler} to ${ball.batter}.`;
  }
  return `${ov} ${ball.batter} takes ${ball.batterRuns} off ${ball.bowler}.`;
}

const COMMENTARY_SYSTEM_PROMPT = [
  "You write crisp live T20 cricket commentary.",
  "Input is a JSON array of 4 deliveries. For EACH delivery return exactly one short broadcast line (max 16 words).",
  "CRITICAL GROUNDING RULE: use ONLY the batter, bowler, nonStriker, extraType, wicket, and exact run numbers in that single delivery.",
  "Never mention any other player name, match total, strike rate, previous ball, or number not in that delivery (including spelled-out numbers like 'four', 'six', 'fifty', 'hundred').",
  "Never say 'out' or 'wicket' on a non-wicket ball, and avoid 'again' or 'another' referencing previous balls.",
  "No emojis. Reply strictly with a JSON array: [{\"seq\":<number>,\"line\":\"<string>\"}].",
].join(" ");

function parseBatchResponse(
  raw: string
): Array<{ seq: number; line: string }> {
  const cleaned = raw.replace(/```json|```/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end <= start) return [];
  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (!Array.isArray(arr)) return [];
    const out: Array<{ seq: number; line: string }> = [];
    for (const item of arr) {
      if (
        typeof item === "object" &&
        item !== null &&
        typeof (item as { seq?: unknown }).seq === "number" &&
        typeof (item as { line?: unknown }).line === "string"
      ) {
        out.push({
          seq: (item as { seq: number }).seq,
          line: (item as { line: string }).line.trim(),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export class CommentaryService {
  private readonly queue: BallRecord[] = [];
  private flushing = false;
  private readonly batchSize = 4;
  private readonly maxQueueSize = 40;
  private stats = {
    templatesSaved: 0,
    skippedNoFans: 0,
    batchesSent: 0,
    llmLinesChecked: 0,
    llmLinesAccepted: 0,
    llmLinesRejected: 0,
    recentRejections: [] as string[],
  };

  constructor(
    private readonly prisma: PrismaClient,
    private readonly eventBus: EventBus,
    private readonly llm: LlmClient,
    private readonly timeoutMs = 4000,
    private readonly hasConnectedFans: (matchId: string) => Promise<boolean> | boolean = () => true
  ) {}

  getStats(): CommentaryStats {
    return {
      ...this.stats,
      rejectionRate:
        this.stats.llmLinesChecked === 0
          ? 0
          : Math.round(
              (this.stats.llmLinesRejected / this.stats.llmLinesChecked) * 1000
            ) / 10,
      recentRejections: [...this.stats.recentRejections],
    };
  }

  /**
   * Leader-only async hook called after a ball is already persisted and broadcast.
   * Never delays the live ball event.
   */
  async onLeaderBall(ball: BallRecord): Promise<void> {
    const template = buildTemplateCommentary(ball);

    // Save template immediately without overwriting an existing LLM line.
    try {
      await this.prisma.commentary.createMany({
        data: [
          {
            matchId: ball.matchId,
            ballSeq: ball.seq,
            content: template,
            source: "TEMPLATE",
            provider: "template",
          },
        ],
        skipDuplicates: true,
      });
      this.stats.templatesSaved += 1;
    } catch (err) {
      console.error(
        `[commentary] template save failed for seq=${ball.seq}:`,
        err instanceof Error ? err.message : err
      );
    }

    // Protect free-tier quota: call LLM ONLY while fans are connected.
    const fansOnline = await this.hasConnectedFans(ball.matchId);
    if (!fansOnline) {
      this.stats.skippedNoFans += 1;
      return;
    }

    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
    }
    this.queue.push(ball);

    if (this.queue.length >= this.batchSize && !this.flushing) {
      await this.flushBatch();
    }
  }

  async flushBatch(): Promise<void> {
    if (this.flushing || this.queue.length < this.batchSize) return;
    this.flushing = true;
    try {
      const batch = this.queue.splice(0, this.batchSize);
      const matchId = batch[0]!.matchId;

      if (!(await this.hasConnectedFans(matchId))) {
        this.stats.skippedNoFans += batch.length;
        return;
      }

      this.stats.batchesSent += 1;
      const payload = batch.map((b) => ({
        seq: b.seq,
        over: b.over,
        ballNumber: b.ballNumber,
        batter: b.batter,
        nonStriker: b.nonStriker,
        bowler: b.bowler,
        batterRuns: b.batterRuns,
        extraType: b.extraType,
        extraRuns: b.extraRuns,
        totalRuns: ballTotalRuns(b),
        isWicket: b.isWicket,
        dismissalType: b.dismissalType,
      }));

      const res = await this.llm({
        system: COMMENTARY_SYSTEM_PROMPT,
        user: JSON.stringify(payload),
        timeoutMs: this.timeoutMs,
        maxTokens: 1024,
        temperature: 0.3,
        reasoningEffort: "low",
      });
      if (!res) return;

      const bySeq = new Map(batch.map((b) => [b.seq, b]));
      const items = parseBatchResponse(res.text);

      for (const item of items) {
        const ball = bySeq.get(item.seq);
        if (!ball) continue;

        this.stats.llmLinesChecked += 1;
        const facts = buildBallFacts(ball, ALL_SIM_PLAYERS);
        const check = validateGroundedLine(item.line, facts);

        if (!check.valid) {
          this.stats.llmLinesRejected += 1;
          const note = `seq=${ball.seq}: ${check.reason} -> "${item.line}"`;
          this.stats.recentRejections.push(note);
          if (this.stats.recentRejections.length > 20) {
            this.stats.recentRejections.shift();
          }
          continue;
        }

        this.stats.llmLinesAccepted += 1;
        await this.prisma.commentary.upsert({
          where: {
            matchId_ballSeq: { matchId: ball.matchId, ballSeq: ball.seq },
          },
          update: {
            content: item.line,
            source: "LLM",
            provider: res.provider,
          },
          create: {
            matchId: ball.matchId,
            ballSeq: ball.seq,
            content: item.line,
            source: "LLM",
            provider: res.provider,
          },
        });

        // Broadcast replacement commentary with NO new seq.
        try {
          await this.eventBus.publish(ball.matchId, {
            type: "commentary",
            matchId: ball.matchId,
            ballSeq: ball.seq,
            content: item.line,
            source: "LLM",
          });
        } catch (err) {
          console.error(
            `[commentary] publish failed for seq=${ball.seq}:`,
            err instanceof Error ? err.message : err
          );
        }
      }
    } finally {
      this.flushing = false;
    }
  }
}
