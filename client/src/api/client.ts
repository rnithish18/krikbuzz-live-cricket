import type {
  AuthResponse,
  BallRecord,
  MatchMoment,
  MatchScorecard,
  MatchSummary,
  MomentumSnapshot,
  PredictionBucket,
  PublicUser,
  ReactionCode,
  WhatIfDelta,
  WhatIfResult,
  WinProbabilitySnapshot,
} from "@krikbuzz/shared";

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

export interface GlobalLeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  avatarKey: string;
  favouriteTeam: string | null;
  xp: number;
  level: number;
  totalPoints: number;
  scoredCount: number;
  exactCount: number;
  accuracyPct: number;
  currentStreak: number;
  bestStreak: number;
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
  replyToId?: string | null;
  isPinned?: boolean;
  createdAt: string;
}

export interface AskApiResponse {
  answer: string;
  intent: string;
  receipts: number[];
  cycle: number;
  source: "llm" | "keyword" | "refusal";
}

export interface StrategyApiResponse {
  source: "llm" | "template";
  provider?: string | null;
  facts: string[];
  interpretation: string;
  momentum: MomentumSnapshot;
  winProbability: WinProbabilitySnapshot;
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

export interface UserPrefs {
  density?: "compact" | "immersive";
  sounds?: boolean;
  animations?: boolean;
  fontScale?: "normal" | "large";
  reducedMotion?: boolean;
  notifyWickets?: boolean;
  notifySixes?: boolean;
  notifyInnings?: boolean;
  notifyPredictions?: boolean;
}

export interface UserProfileData {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
  favouriteTeam: string | null;
  avatarKey: string;
  xp: number;
  currentStreak: number;
  bestStreak: number;
  prefs: UserPrefs | null;
  levelInfo: {
    level: number;
    currentLevelXp: number;
    nextLevelXp: number;
    progressPct: number;
  };
  stats: {
    totalPredictions: number;
    scoredPredictions: number;
    exactPredictions: number;
    totalPoints: number;
    accuracyPct: number;
    chatMessages: number;
    pollVotes: number;
  };
  achievements: Array<{
    id: string;
    title: string;
    description: string;
    target: number;
    progress: number;
    unlocked: boolean;
  }>;
  recentXp: Array<{
    id: string;
    amount: number;
    reason: string;
    createdAt: string;
  }>;
}

export interface HistoryCycleItem {
  cycle: number;
  isSimulated: boolean;
  ballsCount: number;
  completedAt: string | null;
  resultText: string;
  innings: Array<{
    innings: number;
    team: string;
    runs: number;
    wickets: number;
    oversDisplay: string;
    runRate: number;
    fours: number;
    sixes: number;
    batters: MatchScorecard["innings"][number]["batters"];
    bowlers: MatchScorecard["innings"][number]["bowlers"];
  }>;
  topBatter: MatchScorecard["innings"][number]["batters"][number] | null;
  topBowler: MatchScorecard["innings"][number]["bowlers"][number] | null;
  summaries: Array<{
    innings: number;
    source: "TEMPLATE" | "LLM";
    highlights: SummaryHighlight[];
  }>;
}

export interface PollItem {
  id: string;
  matchId: string;
  question: string;
  options: string[];
  voteCounts: number[];
  totalVotes: number;
  myVote: number | null;
  createdAt: string;
}

export interface ChallengeItem {
  id: string;
  title: string;
  xpReward: number;
  target: number;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

export interface GroupItem {
  id: string;
  name: string;
  inviteCode: string;
  matchId: string;
  memberCount: number;
  standings: Array<{
    rank: number;
    userId: string;
    name: string;
    avatarKey: string;
    xp: number;
    totalPoints: number;
    exactCount: number;
    scoredCount: number;
  }>;
}

export interface AnalyticsApiResponse {
  matchId: string;
  cycle: number;
  momentum: MomentumSnapshot;
  winProbability: WinProbabilitySnapshot;
  participation: {
    cyclePredictions: number;
    connectedFans: number;
    recentReactions: number;
  };
}

export interface ProviderHealth {
  provider: "gemini" | "groq";
  configured: boolean;
  model: string;
  availability: "healthy" | "degraded" | "cooldown" | "unconfigured";
  calls: number;
  successes: number;
  errors: number;
  rateLimited429: number;
  consecutiveFailures: number;
  cooldownUntil: number;
  circuitOpenUntil: number;
  lastSuccessAt: string | null;
  recentErrors: Array<{ at: string; status?: number; message: string }>;
}

export interface AdminAiStatus {
  primaryProvider: "gemini" | "groq";
  fallbackProvider: "gemini" | "groq" | "none";
  providers: { gemini: ProviderHealth; groq: ProviderHealth };
  totals: { calls: number; fallbacks: number; errors: number; rateLimited429: number };
}

export interface AdminOverviewResponse {
  system: {
    status: string;
    uptimeSec: number;
    connectedFansDemo: number;
    vapidPushConfigured: boolean;
    busMode?: string;
    simulatorEnabled?: boolean;
  };
  counts: {
    users: number;
    balls: number;
    predictions: number;
    scoredPredictions: number;
    chatMessages: number;
    openReports: number;
    pushSubscriptions?: number;
  };
  matches: MatchSummary[];
  ai: AdminAiStatus;
}

export interface AdminReportItem {
  id: string;
  reason: string;
  status: string;
  createdAt: string;
  reporter: { id: string; name: string };
  message: {
    id: string;
    text: string;
    matchId: string;
    createdAt: string;
    user: { id: string; name: string };
  };
}

export interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  role: "fan" | "admin";
  xp: number;
  favouriteTeam: string | null;
  createdAt: string;
  _count: { predictions: number; chatMessages: number };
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
  getProfile: (token: string) =>
    apiFetch<{ profile: UserProfileData }>("/api/me/profile", {}, token),
  updateProfile: (
    patch: {
      name?: string;
      favouriteTeam?: string | null;
      avatarKey?: string;
      prefs?: UserPrefs;
    },
    token: string
  ) =>
    apiFetch<{ user: PublicUser & { favouriteTeam?: string | null; avatarKey?: string; prefs?: UserPrefs | null } }>(
      "/api/me/profile",
      { method: "PATCH", body: JSON.stringify(patch) },
      token
    ),
  submitPrediction: (
    matchId: string,
    innings: number,
    over: number,
    bucket: PredictionBucket,
    token: string
  ) =>
    apiFetch<{ prediction: PredictionItem }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: "POST", body: JSON.stringify({ innings, over, bucket }) },
      token
    ),
  getMyPredictions: (matchId: string, token: string) =>
    apiFetch<{ predictions: PredictionItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      {},
      token
    ),
  getCrowdMeter: (matchId: string, cycle: number, innings: number, over: number) =>
    apiFetch<CrowdMeterData>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/crowd?cycle=${cycle}&innings=${innings}&over=${over}`
    ),
  getLeaderboard: (matchId: string) =>
    apiFetch<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),
  getGlobalLeaderboard: () =>
    apiFetch<{ leaderboard: GlobalLeaderboardEntry[] }>("/api/leaderboard/global"),
  getChat: (matchId: string, limit = 50) =>
    apiFetch<{ messages: ChatMessageItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`
    ),
  sendChat: (matchId: string, text: string, token: string, replyToId?: string | null) =>
    apiFetch<{ message: ChatMessageItem }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: "POST",
        body: JSON.stringify({ text, ...(replyToId ? { replyToId } : {}) }),
      },
      token
    ),
  reportChat: (matchId: string, messageId: string, reason: string, token: string) =>
    apiFetch<{ report: { id: string; status: string } }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat/${encodeURIComponent(messageId)}/report`,
      { method: "POST", body: JSON.stringify({ reason }) },
      token
    ),
  pinChat: (matchId: string, messageId: string, token: string) =>
    apiFetch<{ messageId: string; isPinned: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat/${encodeURIComponent(messageId)}/pin`,
      { method: "POST" },
      token
    ),
  getReactions: (matchId: string) =>
    apiFetch<{ matchId: string; counts: Record<string, number> }>(
      `/api/matches/${encodeURIComponent(matchId)}/reactions`
    ),
  sendReaction: (matchId: string, code: ReactionCode, token?: string | null) =>
    apiFetch<{ code: ReactionCode; counts: Record<string, number> }>(
      `/api/matches/${encodeURIComponent(matchId)}/reactions`,
      { method: "POST", body: JSON.stringify({ code }) },
      token
    ),
  getPolls: (matchId: string, token?: string | null) =>
    apiFetch<{ polls: PollItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/polls`,
      {},
      token
    ),
  votePoll: (matchId: string, pollId: string, optionIndex: number, token: string) =>
    apiFetch<{ pollId: string; voteCounts: number[]; totalVotes: number; myVote: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/polls/${encodeURIComponent(pollId)}/vote`,
      { method: "POST", body: JSON.stringify({ optionIndex }) },
      token
    ),
  createPoll: (matchId: string, question: string, options: string[], token: string) =>
    apiFetch<{ poll: PollItem }>(
      `/api/matches/${encodeURIComponent(matchId)}/polls`,
      { method: "POST", body: JSON.stringify({ question, options }) },
      token
    ),
  getChallenges: (matchId: string, token?: string | null) =>
    apiFetch<{ matchId: string; challenges: ChallengeItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/challenges`,
      {},
      token
    ),
  claimChallenge: (matchId: string, challengeId: string, token: string) =>
    apiFetch<{ claimed: boolean; xpAwarded: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/challenges/${encodeURIComponent(challengeId)}/claim`,
      { method: "POST" },
      token
    ),
  getGroups: (token: string) =>
    apiFetch<{ groups: GroupItem[] }>("/api/groups", {}, token),
  createGroup: (name: string, matchId: string, token: string) =>
    apiFetch<{ group: { id: string; name: string; inviteCode: string } }>(
      "/api/groups",
      { method: "POST", body: JSON.stringify({ name, matchId }) },
      token
    ),
  joinGroup: (inviteCode: string, token: string) =>
    apiFetch<{ group: { id: string; name: string; inviteCode: string } }>(
      "/api/groups/join",
      { method: "POST", body: JSON.stringify({ inviteCode }) },
      token
    ),
  getHistory: (matchId: string) =>
    apiFetch<{ matchId: string; history: HistoryCycleItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/history`
    ),
  getMoments: (matchId: string) =>
    apiFetch<{ matchId: string; cycle: number; moments: MatchMoment[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/moments`
    ),
  getAnalytics: (matchId: string) =>
    apiFetch<AnalyticsApiResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/analytics`
    ),
  whatIf: (matchId: string, delta: WhatIfDelta) =>
    apiFetch<WhatIfResult>(
      `/api/matches/${encodeURIComponent(matchId)}/what-if`,
      { method: "POST", body: JSON.stringify(delta) }
    ),
  askMatch: (matchId: string, question: string) =>
    apiFetch<AskApiResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      { method: "POST", body: JSON.stringify({ question }) }
    ),
  askStrategy: (matchId: string) =>
    apiFetch<StrategyApiResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask/strategy`,
      { method: "POST" }
    ),
  getSummaries: (matchId: string) =>
    apiFetch<{ summaries: SummaryItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`
    ),
  simulate: (matchId: string, action: "step" | "start" | "stop", token: string) =>
    apiFetch<{ status: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: "POST", body: JSON.stringify({ action }) },
      token
    ),
  adminOverview: (token: string) =>
    apiFetch<AdminOverviewResponse>("/api/admin/overview", {}, token),
  adminAiStatus: (token: string) =>
    apiFetch<AdminAiStatus>("/api/admin/ai/status", {}, token),
  adminReports: (token: string) =>
    apiFetch<{ reports: AdminReportItem[] }>("/api/admin/reports", {}, token),
  adminResolveReport: (
    reportId: string,
    action: "dismiss" | "resolve" | "delete_message",
    token: string
  ) =>
    apiFetch<{ status?: string }>(
      `/api/admin/reports/${encodeURIComponent(reportId)}`,
      { method: "PATCH", body: JSON.stringify({ action }) },
      token
    ),
  adminUsers: (token: string) =>
    apiFetch<{ users: AdminUserItem[] }>("/api/admin/users", {}, token),
  getPushPublicKey: () =>
    apiFetch<{ enabled: boolean; publicKey: string | null }>("/api/push/public-key"),
  subscribePush: (
    payload: {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      notifyWickets?: boolean;
      notifyInnings?: boolean;
      notifyMatch?: boolean;
    },
    token?: string | null
  ) =>
    apiFetch<{ subscription: { id: string } }>(
      "/api/push/subscribe",
      { method: "POST", body: JSON.stringify(payload) },
      token
    ),
  unsubscribePush: (endpoint: string) =>
    apiFetch<{ removed: number }>("/api/push/subscribe", {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    }),
};
