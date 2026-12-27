import type {
  AuthResponse,
  BallRecord,
  MatchSummary,
  PredictionBucket,
  PublicUser,
} from "@krikbuzz/shared";
import type { MatchScorecard } from "@krikbuzz/shared";

export interface MatchWithScorecard extends MatchSummary {
  cycleStartSeq?: number | null;
  scorecard: MatchScorecard;
}

export interface PredictionItem {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number;
  actualRuns: number | null;
  status: "PENDING" | "SCORED" | "VOID";
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  exactCount: number;
  adjacentCount: number;
  scoredCount: number;
  accuracyPct: number;
}

export interface CrowdMeterData {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  locked: boolean;
  total: number;
  buckets: Record<PredictionBucket, number> | null;
}

export interface ChatMessageItem {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface AskApiResponse {
  answer: string;
  intent: string;
  receipts: number[];
  cycle: number;
  source: "llm" | "keyword" | "refusal";
}

export interface SummaryHighlight {
  id: number;
  label: string;
  text: string;
  receipts: number[];
  source: "TEMPLATE" | "LLM";
}

export interface SummaryItem {
  matchId: string;
  cycle: number;
  innings: number;
  highlights: SummaryHighlight[];
  source: "TEMPLATE" | "LLM";
  provider: string | null;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly data?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

export const api = {
  getMatches: () => apiFetch<{ matches: MatchWithScorecard[] }>("/api/matches"),
  getBallsSince: (matchId: string, since: number) =>
    apiFetch<{ balls: BallRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    ),
  signup: (email: string, password: string, name: string) =>
    apiFetch<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password, name }),
    }),
  login: (email: string, password: string) =>
    apiFetch<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: (token: string) => apiFetch<{ user: PublicUser }>("/api/auth/me", {}, token),
  submitPrediction: (
    matchId: string,
    innings: number,
    over: number,
    bucket: PredictionBucket,
    token: string
  ) =>
    apiFetch<{ prediction: PredictionItem }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: "POST",
        body: JSON.stringify({ innings, over, bucket }),
      },
      token
    ),
  getMyPredictions: (matchId: string, token: string) =>
    apiFetch<{ predictions: PredictionItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      {},
      token
    ),
  getCrowdMeter: (
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ) =>
    apiFetch<CrowdMeterData>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/crowd?cycle=${cycle}&innings=${innings}&over=${over}`
    ),
  getLeaderboard: (matchId: string) =>
    apiFetch<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),
  getChat: (matchId: string, limit = 50) =>
    apiFetch<{ messages: ChatMessageItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`
    ),
  sendChat: (matchId: string, text: string, token: string) =>
    apiFetch<{ message: ChatMessageItem }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: "POST",
        body: JSON.stringify({ text }),
      },
      token
    ),
  askMatch: (matchId: string, question: string) =>
    apiFetch<AskApiResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: "POST",
        body: JSON.stringify({ question }),
      }
    ),
  getSummaries: (matchId: string) =>
    apiFetch<{ summaries: SummaryItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`
    ),
  simulate: (
    matchId: string,
    action: "step" | "start" | "stop",
    token: string
  ) =>
    apiFetch<{ status: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: "POST",
        body: JSON.stringify({ action }),
      },
      token
    ),
};
