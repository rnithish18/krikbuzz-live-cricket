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

// Ordinary English & cricket vocabulary allowed when capitalized (e.g., sentence start, emphasis).
// Never add real player surnames, cities, countries, stadiums, or tournaments here.
const SAFE_WORDS = new Set([
  // Determiners / pronouns / connectors / sentence starters
  "a", "an", "the", "that", "this", "these", "those", "there", "here", "it",
  "he", "him", "his", "she", "her", "they", "them", "their", "we", "our", "you",
  "your", "what", "which", "who", "when", "where", "why", "how", "and", "but",
  "or", "nor", "for", "with", "from", "into", "onto", "over", "under", "across",
  "around", "through", "between", "behind", "beyond", "without", "within",
  "against", "toward", "towards", "along", "near", "past", "after", "before",
  "while", "until", "since", "because", "though", "although", "unless", "just",
  "only", "even", "still", "yet", "now", "then", "also", "very", "such", "so",
  "too", "not", "no", "yes", "all", "both", "each", "some", "any", "another",
  "again", "away", "back", "down", "up", "off", "on", "out", "in", "at", "by",
  "to", "of", "as", "is", "was", "are", "were", "be", "been", "has", "have",
  "had", "does", "did", "can", "could", "will", "would", "should", "may", "might",
  "mere", "almost", "nearly", "right", "straight", "oh", "wow", "boom", "bang",
  "whoa", "alas", "ouch", "phew", "wait", "look", "watch", "listen",
  // Cricket nouns & positions
  "ball", "balls", "delivery", "deliveries", "over", "overs", "run", "runs",
  "wide", "wides", "bye", "byes", "leg", "dot", "wicket", "wickets", "bowled",
  "caught", "lbw", "stumped", "hit", "crease", "stumps", "stump", "bails",
  "bail", "woodwork", "timber", "pitch", "deck", "surface", "turf", "outfield",
  "infield", "ground", "ring", "circle", "yorker", "bouncer", "beemer", "full",
  "toss", "length", "line", "width", "angle", "height", "speed", "pace", "spin",
  "seam", "swing", "drift", "flight", "dip", "turn", "bounce", "grip", "extra",
  "extras", "innings", "match", "team", "strike", "striker", "batter", "batsman",
  "bowler", "keeper", "wicketkeeper", "fielder", "fielding", "mid", "midwicket",
  "midoff", "midon", "deep", "long", "square", "fine", "third", "man", "cover",
  "covers", "point", "backward", "forward", "silly", "slip", "slips", "gully",
  "cow", "corner", "legside", "offside", "onside", "side", "gap", "gaps", "fence",
  "rope", "ropes", "boundary", "boundaries", "crowd", "stands", "sky", "air",
  "foot", "feet", "front", "pad", "pads", "glove", "gloves", "bat", "blade",
  "edge", "toe", "wrist", "wrists", "elbow", "head", "eyes", "balance", "timing",
  "placement", "power", "pressure", "finish", "highlight", "key", "spell",
  "momentum", "shift", "breakthrough", "summary", "score", "runrate", "target",
  "chase", "chased", "peak", "anchor", "opening", "death", "powerplay", "shot",
  "stroke", "drive", "pull", "hook", "cut", "sweep", "flick", "glance", "push",
  "nudge", "tap", "chip", "loft", "slog", "dab", "scoop", "ramp", "steer",
  "guide", "block", "defense", "defence", "leave", "appeal", "shout", "duck",
  "zero", "one", "two", "three", "four", "fours", "five", "six", "sixes", "sixer",
  "single", "double", "triple", "pair", "maximum", "total", "play", "middle",
  "sweet", "spot", "zone", "slot", "channel", "area", "region", "pocket",
  "attack", "total", "error", "mistake", "chance", "effort", "reaction",
  "apex", "strikers", "metro", "titans", "krikbuzz", "live", "simulated", "t20",
  // Cricket adjectives & adverbs
  "short", "good", "sharp", "clean", "tight", "tidy", "neat", "quick", "fast",
  "slow", "slower", "faster", "flat", "crisp", "brilliant", "superb", "huge",
  "massive", "solid", "classic", "classy", "smart", "calm", "cool", "firm",
  "lofted", "driven", "pulled", "cut", "swept", "flicked", "punched", "guided",
  "tucked", "worked", "defended", "blocked", "edged", "missed", "beaten", "gone",
  "dropped", "taken", "strong", "big", "great", "nice", "well", "high", "low",
  "late", "early", "easy", "simple", "routine", "quiet", "soft", "hard", "heavy",
  "gentle", "brave", "bold", "pure", "rare", "safe", "close", "far", "wild",
  "loose", "errant", "wayward", "expensive", "economical", "dangerous", "lethal",
  "unplayable", "disciplined", "patient", "steady", "crucial", "vital", "top",
  "best", "final", "clinical", "ruthless", "effortless", "gorgeous", "stunning",
  "cracking", "tremendous", "magnificent", "sensational", "delightful", "impressive",
  "outstanding", "imperious", "textbook", "fierce", "aggressive", "sharp",
  "accurate", "pinpoint", "relentless", "decisive", "unlucky", "lucky", "dead",
  "outside", "inside", "free", "full", "half", "volley", "length", "pitched",
  "ripper", "beauty", "cracker", "tracer", "bullet", "rocket", "stunner",
  "dismissed", "cleanly", "neatly", "softly", "firmly", "fiercely", "comfortably",
  "easily", "quickly", "smartly", "calmly", "safely", "bravely", "smoothly",
  "effortlessly", "clinically", "beautifully", "deftly", "gently", "heavily",
  "straight", "directly", "squarely", "sweetly",
  // Action verbs
  "leaves", "departs", "strikes", "sends", "finds", "beats", "drills", "launches",
  "slogs", "steers", "pushes", "nudges", "taps", "places", "smashes", "cracks",
  "thumps", "hammers", "clears", "dispatches", "threads", "opens", "closes",
  "holds", "keeps", "adds", "picks", "takes", "claims", "gets", "makes", "gives",
  "puts", "sets", "ends", "turns", "runs", "races", "streaks", "sails", "flies",
  "soars", "lands", "drops", "hits", "misses", "clips", "pierces", "splits",
  "grabs", "snatches", "collects", "stops", "saves", "chases", "works", "tucks",
  "punches", "dabs", "flicks", "sweeps", "pulls", "cuts", "drives", "hooks",
  "lofts", "ramps", "scoops", "defends", "blocks", "watches", "strays", "sprays",
  "drifts", "angles", "bangs", "bowls", "delivers", "fires", "tosses", "floats",
  "loops", "pitches", "skids", "shatters", "cartwheels", "knocks", "pops", "skies",
  "splices", "rattles", "traps", "pins", "crashes", "blazes", "zips", "whips",
  "smacks", "slams", "belts", "crushes", "clobbers", "rockets", "laces", "strokes",
  "glides", "slides", "rolls", "bounces", "trickles", "scampers", "darts", "rushes",
  "rotates", "retains", "offers", "earns", "extends", "builds", "lifts", "boosts",
  "halts", "checks", "stifles", "squeezes", "tests", "probes", "draws", "tempts",
  "invites", "fools", "deceives", "bamboozles", "outsmarts", "shakes", "breaks",
  "scores", "calls", "signals", "waves", "rules", "finishes", "starts", "begins",
  "continues", "follows", "moves", "stays", "remains", "comes", "goes", "falls",
  "rises", "sits", "waits", "yielded", "finished", "closed", "topped", "led",
  "bowled", "played", "pushed", "nudged", "tapped", "steered", "worked", "clipped",
  "glanced", "slashed", "heaved", "tonked", "whacked", "belted", "crushed",
  "crunched", "carved", "caressed", "patted", "dabbed", "padded", "swung",
  "swiped", "hoicked", "mowed", "lapped", "ramped", "scooped", "punted",
]);

export interface GroundingFacts {
  /** All numbers allowed as digits (e.g., over, ballNumber, batterRuns, extraRuns, total). */
  allowedNumbers: Set<number>;
  /** Strictly run/outcome numbers allowed for spelled-out words ("four", "six", "single", "double", etc.). */
  allowedRunNumbers?: Set<number>;
  /** Optional over/ball numbers allowed specifically when paired with "over X" / "ball X". */
  overNumber?: number;
  ballNumber?: number;
  allowedNames: Set<string>;
  knownOtherPlayerNames?: Set<string>;
  allowDotWord?: boolean;
  allowBoundaryWord?: boolean;
  allowMaximumWord?: boolean;
  allowWicketWord?: boolean;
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
  const allowedRunNumbers = new Set<number>([total]);
  if (ball.batterRuns > 0) allowedRunNumbers.add(ball.batterRuns);
  if (ball.extraRuns > 0) allowedRunNumbers.add(ball.extraRuns);

  const allowedNumbers = new Set<number>([
    ball.over,
    ball.ballNumber,
    ...allowedRunNumbers,
  ]);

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
    allowedRunNumbers,
    overNumber: ball.over,
    ballNumber: ball.ballNumber,
    allowedNames,
    knownOtherPlayerNames,
    allowDotWord: total === 0 && !ball.isWicket,
    allowBoundaryWord: ball.batterRuns === 4 || ball.batterRuns === 6,
    allowMaximumWord: ball.batterRuns === 6,
    allowWicketWord: ball.isWicket,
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

  // 1. Numeric digits check (e.g., 4, 12, 100, 1.3 -> splits over.ball notation).
  const runSet = facts.allowedRunNumbers ?? facts.allowedNumbers;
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
  // Reject "<digit> run(s)" if the digit is not an actual run number (e.g. "4 runs" on over 4, 1-run ball).
  for (const m of trimmed.matchAll(/\b(\d+)\s+runs?\b/gi)) {
    const num = Number(m[1]);
    if (!runSet.has(num)) {
      return { valid: false, reason: `ungrounded run count "${m[0]}"` };
    }
  }

  // 2. Spelled-out number check (strictly against run numbers when provided,
  //    so "over 4" does NOT falsely permit "Rao hits a four" on a 1-run ball!).
  const lowered = trimmed.toLowerCase();
  if (/\bhalf-century\b/.test(lowered) && !runSet.has(50)) {
    return { valid: false, reason: 'ungrounded number word "half-century"' };
  }
  if (/\bhat-trick\b/.test(lowered) && !runSet.has(3)) {
    return { valid: false, reason: 'ungrounded number word "hat-trick"' };
  }

  const wordTokens = lowered.match(/[a-z]+/g) ?? [];
  for (let i = 0; i < wordTokens.length; i++) {
    const tok = wordTokens[i]!;
    const prev = i > 0 ? wordTokens[i - 1] : undefined;

    if (tok === "dot" && facts.allowDotWord === false) {
      return { valid: false, reason: 'ungrounded word "dot"' };
    }
    if (tok === "boundary" && facts.allowBoundaryWord === false) {
      return { valid: false, reason: 'ungrounded word "boundary"' };
    }
    if ((tok === "maximum" || tok === "sixer" || tok === "six" || tok === "sixes") && facts.allowMaximumWord === false) {
      return { valid: false, reason: `ungrounded number word "${tok}"` };
    }
    if (facts.allowWicketWord === false) {
      if (
        (tok === "wicket" || tok === "wickets") &&
        prev !== "no" &&
        prev !== "zero"
      ) {
        return { valid: false, reason: `ungrounded wicket word "${tok}"` };
      }
      if (
        tok === "dismissed" ||
        tok === "dismissal" ||
        tok === "caught" ||
        tok === "lbw" ||
        tok === "stumped" ||
        tok === "departs" ||
        tok === "gone"
      ) {
        return { valid: false, reason: `ungrounded wicket word "${tok}"` };
      }
      if (tok === "out") {
        const next = wordTokens[i + 1];
        if (
          next !== "of" &&
          next !== "to" &&
          next !== "on" &&
          next !== "near" &&
          next !== "wide" &&
          next !== "through"
        ) {
          return { valid: false, reason: 'ungrounded dismissal word "out"' };
        }
      }
    }
    if (tok in NUMBER_WORDS) {
      const val = NUMBER_WORDS[tok]!;
      // Allow "no one" (idiom referring to fielders/people, not 1 run).
      if (tok === "one" && prev === "no") continue;
      // Allow "over four" / "ball two" strictly matching overNumber / ballNumber.
      if (prev === "over" && facts.overNumber !== undefined && val === facts.overNumber) continue;
      if (prev === "ball" && facts.ballNumber !== undefined && val === facts.ballNumber) continue;
      if (!runSet.has(val)) {
        return { valid: false, reason: `ungrounded number word "${tok}" (${val})` };
      }
    }
  }

  if (
    facts.allowWicketWord === false &&
    (/\b(?:is|gets|got|was|clean)\s+bowled\b(?!\s+(?:a\s+(?:wide|dot|no[\s-]ball|bouncer|yorker|slower)|short|full|wide|well|tight))/i.test(lowered) ||
      /\bbowled\s+(?:him|her)\b/i.test(lowered) ||
      /\brun[-\s]+out\b/i.test(lowered))
  ) {
    return { valid: false, reason: "ungrounded dismissal phrase on non-wicket ball" };
  }

  // 3. Other known roster player names (rejected regardless of capitalization or sentence position).
  if (facts.knownOtherPlayerNames) {
    for (const tok of wordTokens) {
      if (facts.knownOtherPlayerNames.has(tok)) {
        return { valid: false, reason: `wrong player name "${tok}"` };
      }
    }
  }

  // 4. Unknown capitalized proper nouns anywhere in the line (catches e.g. "Kohli", "Smith", "Bumrah", "KOHLI").
  const rawWords = trimmed.match(/\b[A-Za-z][A-Za-z'-]*\b/g) ?? [];
  for (const rawWord of rawWords) {
    // Strip possessive "'s" / contraction "'s" / "'t" so "That's" and "Rao's" resolve cleanly.
    const parts = rawWord.split("-").map((p) => p.replace(/(?:'s|'t|'re|'ve|'ll|'d)$/i, ""));
    for (const word of parts) {
      if (!word) continue;
      const isTitleCase = /^[A-Z][a-z]{2,}$/.test(word);
      const isAllCaps = /^[A-Z]{4,}$/.test(word);
      if (!isTitleCase && !isAllCaps) continue;
      const lc = word.toLowerCase();
      if (facts.allowedNames.has(lc) || SAFE_WORDS.has(lc)) continue;
      return { valid: false, reason: `ungrounded name "${word}"` };
    }
  }

  return { valid: true };
}
