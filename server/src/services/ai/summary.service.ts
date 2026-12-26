import type { PrismaClient } from "@prisma/client";
import { reduce, type BallRecord } from "@krikbuzz/shared";
import { ALL_SIM_PLAYERS } from "../simulator/simulator.service.js";
import { validateGroundedLine, type GroundingFacts } from "./grounding.js";
import type { LlmClient } from "./llm.js";

export interface SummaryHighlight {
  id: number;
  label: string;
  text: string;
  receipts: number[];
  source: "TEMPLATE" | "LLM";
}

interface HighlightCandidate {
  id: number;
  label: string;
  template: string;
  receipts: number[];
  facts: GroundingFacts;
}

export interface StoredSummary {
  matchId: string;
  cycle: number;
  innings: number;
  highlights: SummaryHighlight[];
  source: "TEMPLATE" | "LLM";
  provider: string | null;
  createdAt: string;
}

function tokenize(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

export function pickThreeHighlights(
  cycleBalls: readonly BallRecord[],
  cycle: number,
  innings: number
): HighlightCandidate[] {
  const card = reduce(cycleBalls, cycle);
  const inn = card.innings.find((i) => i.innings === innings);
  if (!inn) return [];
  const innBalls = cycleBalls.filter((b) => b.innings === innings);
  const otherNames = (allowed: Set<string>) => {
    const out = new Set<string>();
    for (const p of ALL_SIM_PLAYERS) {
      for (const t of tokenize(p)) {
        if (t.length >= 3 && !allowed.has(t)) out.add(t);
      }
    }
    return out;
  };

  // Highlight 1: highest-scoring over
  const topOver = [...inn.overs].sort((a, b) =>
    b.runs !== a.runs ? b.runs - a.runs : a.over - b.over
  )[0]!;
  const h1Names = new Set<string>();
  const h1Nums = new Set<number>([topOver.over, topOver.runs, topOver.wickets]);
  const h1Template = `Over ${topOver.over} was the biggest over with ${topOver.runs} runs and ${topOver.wickets} wicket${topOver.wickets === 1 ? "" : "s"}.`;

  // Highlight 2: best bowler spell
  const bestBowler = [...inn.bowlers].sort((a, b) =>
    b.wickets !== a.wickets
      ? b.wickets - a.wickets
      : a.runsConceded - b.runsConceded
  )[0]!;
  const h2Names = new Set<string>(tokenize(bestBowler.name));
  const h2Nums = new Set<number>([
    bestBowler.wickets,
    bestBowler.runsConceded,
    ...bestBowler.oversDisplay.split(".").map(Number),
  ]);
  const h2Wickets = innBalls
    .filter(
      (b) =>
        b.bowler === bestBowler.name &&
        b.isWicket &&
        b.dismissalType !== "RUN_OUT"
    )
    .map((b) => b.seq);
  const h2Receipts =
    h2Wickets.length > 0
      ? h2Wickets
      : innBalls.filter((b) => b.bowler === bestBowler.name).map((b) => b.seq);
  const h2Template = `${bestBowler.name} led the attack with ${bestBowler.wickets} wicket${bestBowler.wickets === 1 ? "" : "s"} for ${bestBowler.runsConceded} runs in ${bestBowler.oversDisplay} overs.`;

  // Highlight 3: innings finish & top batter
  const topBatter = [...inn.batters].sort((a, b) =>
    b.runs !== a.runs ? b.runs - a.runs : a.balls - b.balls
  )[0]!;
  const h3Names = new Set<string>(tokenize(topBatter.name));
  const h3Nums = new Set<number>([
    innings,
    inn.runs,
    inn.wickets,
    topBatter.runs,
    topBatter.balls,
    ...inn.oversDisplay.split(".").map(Number),
  ]);
  const lastSeq = innBalls[innBalls.length - 1]?.seq ?? 0;
  const h3Template = `Innings ${innings} closed on ${inn.runs}/${inn.wickets} in ${inn.oversDisplay} overs, topped by ${topBatter.name} with ${topBatter.runs} off ${topBatter.balls} balls.`;

  return [
    {
      id: 1,
      label: "Peak Over",
      template: h1Template,
      receipts: topOver.balls.map((b) => b.seq),
      facts: {
        allowedNumbers: h1Nums,
        allowedNames: h1Names,
        knownOtherPlayerNames: otherNames(h1Names),
        allowDotWord: topOver.runs === 0,
        allowBoundaryWord: topOver.runs >= 4,
        allowMaximumWord: topOver.runs >= 6,
      },
    },
    {
      id: 2,
      label: "Key Spell",
      template: h2Template,
      receipts: h2Receipts.slice(0, 6),
      facts: {
        allowedNumbers: h2Nums,
        allowedNames: h2Names,
        knownOtherPlayerNames: otherNames(h2Names),
        allowDotWord: bestBowler.runsConceded === 0,
        allowBoundaryWord: false,
        allowMaximumWord: false,
      },
    },
    {
      id: 3,
      label: "Innings Anchor",
      template: h3Template,
      receipts: [lastSeq].filter((s) => s > 0),
      facts: {
        allowedNumbers: h3Nums,
        allowedNames: h3Names,
        knownOtherPlayerNames: otherNames(h3Names),
        allowDotWord: inn.runs === 0,
        allowBoundaryWord: false,
        allowMaximumWord: false,
      },
    },
  ];
}

const SUMMARY_SYSTEM_PROMPT = [
  "Rewrite the 3 cricket innings highlights into crisp one-sentence broadcast wording (max 20 words each).",
  "CRITICAL: keep EVERY number and player name strictly identical to the provided input for that highlight.",
  "Do not add any extra numbers, spelled-out numbers, or player names. No emojis.",
  'Reply with JSON array only: [{"id":1,"text":"..."},{"id":2,"text":"..."},{"id":3,"text":"..."}].',
].join(" ");

export class SummaryService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly llm: LlmClient,
    private readonly timeoutMs = 4000
  ) {}

  async generateInningsSummary(
    matchId: string,
    cycle: number,
    innings: number,
    cycleBalls: readonly BallRecord[]
  ): Promise<StoredSummary | null> {
    const candidates = pickThreeHighlights(cycleBalls, cycle, innings);
    if (candidates.length === 0) return null;

    let llmLines = new Map<number, string>();
    let provider: string | null = null;

    const llmRes = await this.llm({
      system: SUMMARY_SYSTEM_PROMPT,
      user: JSON.stringify(
        candidates.map((c) => ({ id: c.id, fact: c.template }))
      ),
      timeoutMs: this.timeoutMs,
      maxTokens: 1024,
      temperature: 0.2,
      reasoningEffort: "low",
    });

    if (llmRes) {
      provider = llmRes.provider;
      const cleaned = llmRes.text.replace(/```json|```/gi, "").trim();
      const s = cleaned.indexOf("[");
      const e = cleaned.lastIndexOf("]");
      if (s !== -1 && e > s) {
        try {
          const parsed = JSON.parse(cleaned.slice(s, e + 1)) as unknown;
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (
                typeof item === "object" &&
                item !== null &&
                typeof (item as { id?: unknown }).id === "number" &&
                typeof (item as { text?: unknown }).text === "string"
              ) {
                llmLines.set(
                  (item as { id: number }).id,
                  (item as { text: string }).text.trim()
                );
              }
            }
          }
        } catch {
          llmLines = new Map();
        }
      }
    }

    let anyLlmAccepted = false;
    const highlights: SummaryHighlight[] = candidates.map((c) => {
      const candidateLine = llmLines.get(c.id);
      if (candidateLine) {
        const check = validateGroundedLine(candidateLine, c.facts);
        if (check.valid) {
          anyLlmAccepted = true;
          return {
            id: c.id,
            label: c.label,
            text: candidateLine,
            receipts: c.receipts,
            source: "LLM",
          };
        }
      }
      return {
        id: c.id,
        label: c.label,
        text: c.template,
        receipts: c.receipts,
        source: "TEMPLATE",
      };
    });

    const source = anyLlmAccepted ? "LLM" : "TEMPLATE";
    const row = await this.prisma.summary.upsert({
      where: {
        matchId_cycle_innings: { matchId, cycle, innings },
      },
      update: {
        highlights: highlights as unknown as object,
        source,
        provider: anyLlmAccepted ? provider : "template",
      },
      create: {
        matchId,
        cycle,
        innings,
        highlights: highlights as unknown as object,
        source,
        provider: anyLlmAccepted ? provider : "template",
      },
    });

    return {
      matchId: row.matchId,
      cycle: row.cycle,
      innings: row.innings,
      highlights,
      source: row.source,
      provider: row.provider,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listSummaries(matchId: string): Promise<StoredSummary[]> {
    const rows = await this.prisma.summary.findMany({
      where: { matchId },
      orderBy: [{ cycle: "desc" }, { innings: "desc" }],
      take: 10,
    });
    return rows.map((r) => ({
      matchId: r.matchId,
      cycle: r.cycle,
      innings: r.innings,
      highlights: r.highlights as unknown as SummaryHighlight[],
      source: r.source,
      provider: r.provider,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
