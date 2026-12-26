import { ballTotalRuns, type BallRecord } from "@krikbuzz/shared";

// Spelled-out English number words & cricket numeric terms.
const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  nil: 0,
  duck: 0,
  one: 1,
  single: 1,
  two: 2,
  double: 2,
  couple: 2,
  brace: 2,
  pair: 2,
  three: 3,
  triple: 3,
  four: 4,
  fours: 4,
  boundary: 4,
  five: 5,
  six: 6,
  sixes: 6,
  sixer: 6,
  maximum: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  dozen: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  century: 100,
  "half-century": 50,
  "hat-trick": 3,
  hattrick: 3,
};

// Safe English / cricket capitalized words that are NOT player names.
const SAFE_WORDS = new Set([
  "ball", "balls", "over", "overs", "run", "runs", "wide", "wides", "bye", "byes",
  "leg", "no", "dot", "wicket", "wickets", "out", "bowled", "caught", "lbw",
  "stumped", "hit", "crease", "stumps", "pitch", "yorker", "bouncer", "short",
  "full", "good", "sharp", "clean", "tight", "quick", "slow", "crisp", "brilliant",
  "huge", "massive", "solid", "classic", "smart", "calm", "firm", "lofted", "driven",
  "pulled", "cut", "swept", "flicked", "punched", "guided", "tucked", "worked",
  "defended", "blocked", "edged", "missed", "beaten", "appeal", "extra", "extras",
  "innings", "match", "team", "strike", "striker", "batter", "batsman", "bowler",
  "keeper", "fielder", "mid", "deep", "long", "square", "fine", "third", "cover",
  "covers", "point", "slip", "gully", "gullys", "straight", "down", "off", "on",
  "through", "over", "into", "back", "front", "foot", "gap", "fence", "rope",
  "ropes", "crowd", "stands", "power", "pressure", "finish", "highlight", "key",
  "strong", "big", "great", "nice", "well", "high", "low", "wide", "late", "early",
  "what", "that", "this", "the", "and", "but", "for", "with", "from", "just",
  "apex", "strikers", "metro", "titans", "t20", "krikbuzz", "live", "simulated",
  "four", "six", "single", "double", "triple", "zero", "one", "two", "three",
  "five", "total", "spell", "momentum", "shift", "breakthrough", "crucial", "top",
  "best", "final", "opening", "death", "summary", "score", "runrate", "target",
  "chase", "chased", "all", "gone", "dismissed", "leaves", "departs", "strikes",
  "sends", "finds", "beats", "drills", "launches", "slogs", "steers", "pushes",
  "nudges", "taps", "places", "smashes", "cracks", "thumps", "hammers", "clears",
  "dispatches", "threads", "opens", "closes", "holds", "keeps", "adds", "picks",
  "takes", "claims", "gets", "makes", "gives", "puts", "sets", "ends", "turns",
]);

export interface GroundingFacts {
  allowedNumbers: Set<number>;
  allowedNames: Set<string>;
  knownOtherPlayerNames?: Set<string>;
  allowDotWord?: boolean;
  allowBoundaryWord?: boolean;
  allowMaximumWord?: boolean;
}

export interface GroundingCheckResult {
  valid: boolean;
  reason?: string;
}

function tokenizeName(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

export function buildBallFacts(
  ball: Pick<
    BallRecord,
    "over" | "ballNumber" | "batter" | "nonStriker" | "bowler" | "batterRuns" | "extraType" | "extraRuns" | "isWicket"
  >,
  allRosterNames: readonly string[] = []
): GroundingFacts {
  const total = ballTotalRuns(ball);
  const allowedNumbers = new Set<number>([
    ball.over,
    ball.ballNumber,
    total,
  ]);
  if (ball.batterRuns > 0) allowedNumbers.add(ball.batterRuns);
  if (ball.extraRuns > 0) allowedNumbers.add(ball.extraRuns);
  const allowedNames = new Set<string>();
  for (const fullName of [ball.batter, ball.nonStriker, ball.bowler]) {
    for (const tok of tokenizeName(fullName)) {
      allowedNames.add(tok);
    }
  }

  const knownOtherPlayerNames = new Set<string>();
  for (const fullName of allRosterNames) {
    for (const tok of tokenizeName(fullName)) {
      if (tok.length >= 3 && !allowedNames.has(tok)) {
        knownOtherPlayerNames.add(tok);
      }
    }
  }

  return {
    allowedNumbers,
    allowedNames,
    knownOtherPlayerNames,
    allowDotWord: total === 0 && !ball.isWicket,
    allowBoundaryWord: ball.batterRuns === 4 || ball.batterRuns === 6,
    allowMaximumWord: ball.batterRuns === 6,
  };
}

export function validateGroundedLine(
  line: string,
  facts: GroundingFacts
): GroundingCheckResult {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return { valid: false, reason: "empty line" };
  }
  if (trimmed.length > 240) {
    return { valid: false, reason: "line too long" };
  }

  // 1. Numeric digits check (e.g., 4, 12, 100, 1.3 -> splits decimal/over notation).
  const digitMatches = trimmed.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const raw of digitMatches) {
    if (raw.includes(".")) {
      const [a, b] = raw.split(".");
      if (
        (a !== undefined && !facts.allowedNumbers.has(Number(a))) ||
        (b !== undefined && !facts.allowedNumbers.has(Number(b)))
      ) {
        return { valid: false, reason: `ungrounded number "${raw}"` };
      }
    } else if (!facts.allowedNumbers.has(Number(raw))) {
      return { valid: false, reason: `ungrounded number "${raw}"` };
    }
  }

  // 2. Spelled-out number check (including "six", "four", "single", "double", "fifty", "hundred", etc.).
  const lowered = trimmed.toLowerCase();
  if (/\bhalf-century\b/.test(lowered) && !facts.allowedNumbers.has(50)) {
    return { valid: false, reason: 'ungrounded number word "half-century"' };
  }
  if (/\bhat-trick\b/.test(lowered) && !facts.allowedNumbers.has(3)) {
    return { valid: false, reason: 'ungrounded number word "hat-trick"' };
  }
  const wordTokens = lowered.match(/[a-z]+/g) ?? [];
  for (const tok of wordTokens) {
    if (tok === "dot" && facts.allowDotWord === false) {
      return { valid: false, reason: 'ungrounded word "dot"' };
    }
    if (tok === "boundary" && facts.allowBoundaryWord === false) {
      return { valid: false, reason: 'ungrounded word "boundary"' };
    }
    if ((tok === "maximum" || tok === "sixer" || tok === "six") && facts.allowMaximumWord === false) {
      return { valid: false, reason: `ungrounded number word "${tok}"` };
    }
    if (tok in NUMBER_WORDS) {
      const val = NUMBER_WORDS[tok]!;
      // Allow "one" in idioms? No — strict check prevents "a one" on a dot ball.
      if (!facts.allowedNumbers.has(val)) {
        return { valid: false, reason: `ungrounded number word "${tok}" (${val})` };
      }
    }
  }

  // 3. Other known roster player names (rejected regardless of capitalization or sentence position).
  if (facts.knownOtherPlayerNames) {
    for (const tok of wordTokens) {
      if (facts.knownOtherPlayerNames.has(tok)) {
        return { valid: false, reason: `wrong player name "${tok}"` };
      }
    }
  }

  // 4. Unknown capitalized proper nouns anywhere in the line (catches e.g. "Kohli", "Smith", "Bumrah").
  const rawWords = trimmed.match(/\b[A-Za-z][A-Za-z'-]*\b/g) ?? [];
  for (const word of rawWords) {
    if (!/^[A-Z][a-z]{2,}$/.test(word)) continue;
    const lc = word.toLowerCase();
    if (facts.allowedNames.has(lc) || SAFE_WORDS.has(lc)) continue;
    return { valid: false, reason: `ungrounded name "${word}"` };
  }

  return { valid: true };
}
