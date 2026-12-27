import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Home,
  MessageSquare,
  Trophy,
  Sparkles,
  LogOut,
  User,
  AlertTriangle,
  RotateCcw,
  Target,
  Menu,
  X,
  Clock,
  Settings,
  Shield,
} from "lucide-react";
import {
  DEMO_MATCH_ID,
  computeMatchMoments,
  computeMomentum,
  computeWinProbability,
  reduce,
  type BallRecord,
  type BallWsEvent,
  type MatchScorecard,
  type PublicUser,
} from "@krikbuzz/shared";
import {
  api,
  type ChatMessageItem,
  type MatchWithScorecard,
  type PollItem,
  type UserPrefs,
} from "./api/client";
import { AdminBar } from "./components/AdminBar";
import { AdminView } from "./components/AdminView";
import {
  MomentumCard,
  StadiumPulseCard,
  WinProbabilityCard,
} from "./components/AnalyticsCards";
import { AuthDrawer } from "./components/AuthDrawer";
import { BallDetailSheet } from "./components/BallDetailSheet";
import { BallTimeline } from "./components/BallTimeline";
import { OfflineVaultBanner, RoleBadge } from "./components/DesignPrimitives";
import { FanChatPanel } from "./components/FanChatPanel";
import { FanZoneView } from "./components/FanZoneView";
import { HistoryView } from "./components/HistoryView";
import { HomeView, type AppRoute } from "./components/HomeView";
import { LeaderboardPanel } from "./components/LeaderboardPanel";
import { LeaderboardView } from "./components/LeaderboardView";
import { MatchMomentsPanel } from "./components/MatchMomentsPanel";
import { OverCapsule } from "./components/OverCapsule";
import { OverReplayModal } from "./components/OverReplayModal";
import { PlayerFaceOffPanel } from "./components/PlayerFaceOffPanel";
import { PredictXView } from "./components/PredictXView";
import { ProfileView } from "./components/ProfileView";
import { PulseLine } from "./components/PulseLine";
import { Scoreboard } from "./components/Scoreboard";
import { SummaryCard } from "./components/SummaryCard";
import { CricketIQStudio } from "./components/VoiceAskPanel";
import { useLiveMatch } from "./hooks/useLiveMatch";
import {
  clearStoredAuth,
  loadStoredAuth,
  saveStoredAuth,
} from "./utils/authStorage";

type MobileArenaTab = "balls" | "chat" | "ranks" | "ask";
type DesktopRightTab = "chat" | "ranks" | "ask";

const VAULT_KEY = "krikbuzz:offline-score-vault";
const VALID_ROUTES: readonly AppRoute[] = [
  "home",
  "live",
  "predictx",
  "fanzone",
  "cricketiq",
  "leaderboard",
  "history",
  "profile",
  "settings",
  "admin",
];

function readInitialRoute(): AppRoute {
  if (typeof window === "undefined") return "home";
  const hash = window.location.hash.replace(/^#\/?/, "").toLowerCase();
  if ((VALID_ROUTES as readonly string[]).includes(hash)) {
    return hash as AppRoute;
  }
  return "home";
}

function loadOfflineVault(): {
  match: MatchWithScorecard;
  scorecard: MatchScorecard;
  savedAt: string;
} | null {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as {
      match: MatchWithScorecard;
      scorecard: MatchScorecard;
      savedAt: string;
    };
  } catch {
    return null;
  }
}

export function App() {
  const queryClient = useQueryClient();
  const [route, setRoute] = useState<AppRoute>(readInitialRoute);
  const [moreOpen, setMoreOpen] = useState(false);
  const [auth, setAuth] = useState<{ token: string | null; user: PublicUser | null }>(() =>
    loadStoredAuth()
  );
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileArenaTab, setMobileArenaTab] = useState<MobileArenaTab>("balls");
  const [rightTab, setRightTab] = useState<DesktopRightTab>("chat");
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [reactions, setReactions] = useState<Record<string, number>>({});
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [selectedBall, setSelectedBall] = useState<BallRecord | null>(null);
  const [highlightSeq, setHighlightSeq] = useState<number | null>(null);
  const [replay, setReplay] = useState<{ title: string; balls: BallRecord[] } | null>(null);
  const [prefs, setPrefs] = useState<UserPrefs>({});
  const [vaultSavedAt, setVaultSavedAt] = useState<string | null>(() => loadOfflineVault()?.savedAt ?? null);
  const lastAlertRef = useRef<number>(0);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    setMoreOpen(false);
    if (window.location.hash !== `#${next}`) {
      window.location.hash = next;
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(readInitialRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Apply persisted accessibility / display preferences.
  useEffect(() => {
    document.documentElement.dataset.font = prefs.fontScale === "large" ? "large" : "normal";
    document.documentElement.dataset.motion = prefs.reducedMotion ? "reduced" : "auto";
  }, [prefs]);

  useEffect(() => {
    if (!auth.token) return;
    api
      .me(auth.token)
      .then((res) => {
        saveStoredAuth(auth.token!, res.user);
        setAuth({ token: auth.token, user: res.user });
      })
      .catch(() => {
        clearStoredAuth();
        setAuth({ token: null, user: null });
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const matchesQuery = useQuery({
    queryKey: ["matches"],
    queryFn: api.getMatches,
    refetchInterval: 30_000,
  });

  const cachedVault = useMemo(() => loadOfflineVault(), []);
  const match =
    matchesQuery.data?.matches.find((m) => m.id === DEMO_MATCH_ID) ??
    matchesQuery.data?.matches[0] ??
    cachedVault?.match ??
    null;
  const matchId = match?.id ?? DEMO_MATCH_ID;

  const initialSinceRef = useRef<number | null>(null);
  if (matchesQuery.data && match && initialSinceRef.current === null) {
    initialSinceRef.current =
      match.cycleStartSeq && match.cycleStartSeq > 0
        ? match.cycleStartSeq - 1
        : 0;
  }
  const initialSince = initialSinceRef.current ?? 0;

  const ballsQuery = useQuery({
    queryKey: ["balls-initial", matchId],
    queryFn: () => api.getBallsSince(matchId, initialSince),
    enabled: Boolean(matchesQuery.data && match),
  });

  const chatQuery = useQuery({
    queryKey: ["chat", matchId],
    queryFn: () => api.getChat(matchId, 50),
    enabled: Boolean(match),
  });
  useEffect(() => {
    if (chatQuery.data?.messages) setChatMessages(chatQuery.data.messages);
  }, [chatQuery.data]);

  const reactionsQuery = useQuery({
    queryKey: ["reactions", matchId],
    queryFn: () => api.getReactions(matchId),
    enabled: Boolean(match),
    refetchInterval: 20_000,
  });
  useEffect(() => {
    if (reactionsQuery.data?.counts) setReactions(reactionsQuery.data.counts);
  }, [reactionsQuery.data]);

  const pollsQuery = useQuery({
    queryKey: ["polls", matchId, auth.user?.id],
    queryFn: () => api.getPolls(matchId, auth.token),
    enabled: Boolean(match),
  });
  useEffect(() => {
    if (pollsQuery.data?.polls) setPolls(pollsQuery.data.polls);
  }, [pollsQuery.data]);

  const leaderboardQuery = useQuery({
    queryKey: ["leaderboard", matchId],
    queryFn: () => api.getLeaderboard(matchId),
    enabled: Boolean(match),
    refetchInterval: 10_000,
  });

  const summariesQuery = useQuery({
    queryKey: ["summaries", matchId],
    queryFn: () => api.getSummaries(matchId),
    enabled: Boolean(match),
    refetchInterval: 20_000,
  });

  const historyQuery = useQuery({
    queryKey: ["history", matchId],
    queryFn: () => api.getHistory(matchId),
    enabled: Boolean(match) && (route === "home" || route === "history"),
    refetchInterval: 30_000,
  });

  const analyticsQuery = useQuery({
    queryKey: ["analytics", matchId],
    queryFn: () => api.getAnalytics(matchId),
    enabled: Boolean(match),
    refetchInterval: 6_000,
  });

  const appendChatUnique = useCallback((msg: ChatMessageItem) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-120);
    });
  }, []);

  const handlePredictionScored = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["leaderboard", matchId] });
    if (auth.user) {
      void queryClient.invalidateQueries({
        queryKey: ["my-predictions", matchId, auth.user.id],
      });
      void queryClient.invalidateQueries({
        queryKey: ["profile", auth.user.id],
      });
    }
  }, [queryClient, matchId, auth.user]);

  const handlePollUpdate = useCallback(
    (pollId: string, voteCounts: number[], totalVotes: number) => {
      setPolls((prev) =>
        prev.map((p) => (p.id === pollId ? { ...p, voteCounts, totalVotes } : p))
      );
    },
    []
  );

  const handleChatPin = useCallback((messageId: string, isPinned: boolean) => {
    setChatMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, isPinned } : m))
    );
  }, []);

  const handleLiveNotification = useCallback(
    (ev: BallWsEvent) => {
      if (
        !ev.isWicket ||
        !prefs.notifyWickets ||
        typeof Notification === "undefined" ||
        Notification.permission !== "granted"
      ) {
        return;
      }
      // Rate limit alerts since demo loops continuously.
      if (Date.now() - lastAlertRef.current < 15_000) return;
      lastAlertRef.current = Date.now();
      new Notification("KRIKBUZZ LIVE · WICKET", {
        body: `${ev.batter} out off ${ev.bowler} (${ev.over}.${ev.ballNumber})`,
        icon: "/icon.svg",
        tag: "krikbuzz-wicket",
      });
    },
    [prefs.notifyWickets]
  );

  const live = useLiveMatch({
    matchId,
    initialBalls: ballsQuery.data?.balls ?? [],
    initialSince,
    connectEnabled:
      Boolean(matchesQuery.data && match) &&
      (ballsQuery.isFetched || ballsQuery.isError),
    onChat: appendChatUnique,
    onPredictionScored: handlePredictionScored,
    onReaction: (_code, counts) => setReactions(counts),
    onPollUpdate: handlePollUpdate,
    onChatPin: handleChatPin,
    onLiveEvent: handleLiveNotification,
  });

  const scorecard = useMemo(() => {
    if (live.balls.length > 0) return reduce(live.balls);
    return match?.scorecard ?? cachedVault?.scorecard ?? reduce([]);
  }, [live.balls, match?.scorecard, cachedVault?.scorecard]);

  // Save latest synchronized scorecard snapshot into Offline Score Vault.
  useEffect(() => {
    if (!match || live.status === "offline") return;
    if (scorecard.lastSeq === 0) return;
    const savedAt = new Date().toISOString();
    try {
      localStorage.setItem(
        VAULT_KEY,
        JSON.stringify({ match, scorecard, savedAt })
      );
      setVaultSavedAt(savedAt);
    } catch {
      // Storage quota full
    }
  }, [match, scorecard, live.status]);

  const activeInningsBalls = useMemo(
    () =>
      live.balls.filter(
        (b) => b.cycle === scorecard.cycle && b.innings === scorecard.currentInnings
      ),
    [live.balls, scorecard.cycle, scorecard.currentInnings]
  );

  const moments = useMemo(
    () =>
      computeMatchMoments(
        live.balls.filter((b) => b.cycle === scorecard.cycle)
      ),
    [live.balls, scorecard.cycle]
  );

  const liveMomentum = useMemo(
    () =>
      match
        ? computeMomentum(scorecard, match.oversPerInnings)
        : analyticsQuery.data?.momentum,
    [match, scorecard, analyticsQuery.data?.momentum]
  );

  const liveWinProb = useMemo(
    () =>
      match
        ? computeWinProbability(
            scorecard,
            match.oversPerInnings,
            match.battingTeam,
            match.bowlingTeam
          )
        : analyticsQuery.data?.winProbability,
    [match, scorecard, analyticsQuery.data?.winProbability]
  );

  const handleOpenSeq = useCallback(
    (seq: number) => {
      const found = live.balls.find((b) => b.seq === seq) ?? null;
      if (!found) return;
      setHighlightSeq(seq);
      setSelectedBall(found);
      setRoute("live");
      setMobileArenaTab("balls");
      window.setTimeout(() => {
        document
          .getElementById(`ball-seq-${seq}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    },
    [live.balls]
  );

  const handleAuthSuccess = (token: string, user: PublicUser) => {
    saveStoredAuth(token, user);
    setAuth({ token, user });
  };

  const handleLogout = () => {
    clearStoredAuth();
    setAuth({ token: null, user: null });
    if (route === "admin") navigate("home");
  };

  const primaryNav: Array<{ id: AppRoute; label: string; icon: typeof Home }> = [
    { id: "home", label: "Home", icon: Home },
    { id: "live", label: "Live Arena", icon: Activity },
    { id: "predictx", label: "PredictX", icon: Target },
    { id: "fanzone", label: "FanZone", icon: MessageSquare },
    { id: "cricketiq", label: "CricketIQ", icon: Sparkles },
    { id: "leaderboard", label: "Leaderboard", icon: Trophy },
  ];

  const secondaryNav: Array<{ id: AppRoute; label: string; icon: typeof Clock; adminOnly?: boolean }> = [
    { id: "history", label: "History", icon: Clock },
    { id: "profile", label: "Profile", icon: User },
    { id: "settings", label: "Settings", icon: Settings },
    { id: "admin", label: "Admin", icon: Shield, adminOnly: true },
  ];

  const battingShort = match
    ? match.battingTeam === match.teamA
      ? match.teamAShort
      : match.teamBShort
    : "APX";
  const bowlingShort = match
    ? match.bowlingTeam === match.teamA
      ? match.teamAShort
      : match.teamBShort
    : "MTT";

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#090B0E] pb-16 text-[#F5F7FA] lg:pb-0">
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {live.announcement?.politeness === "assertive" ? live.announcement.text : ""}
      </div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {live.announcement?.politeness === "polite" ? live.announcement.text : ""}
      </div>

      {/* Desktop + Mobile Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#2A323B] bg-[#090B0E]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 md:px-5">
          <button
            type="button"
            onClick={() => navigate("home")}
            className="flex min-w-0 shrink-0 items-center gap-2.5 text-left"
          >
            <span className="inline-block h-6 w-1 bg-[#C5F45B]" aria-hidden="true" />
            <div className="min-w-0 leading-none">
              <span className="block font-display text-xl font-extrabold tracking-wider text-[#F5F7FA] uppercase">
                KRIKBUZZ <span className="text-[#C5F45B]">LIVE</span>
              </span>
              <span className="hidden text-[9px] tracking-[0.14em] text-[#65707D] uppercase sm:block">
                Every Ball. Every Moment. Every Fan.
              </span>
            </div>
          </button>

          {/* Desktop Primary Nav */}
          <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex">
            {primaryNav.map(({ id, label, icon: Icon }) => {
              const active = route === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate(id)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-[11px] font-bold tracking-wider uppercase transition-colors ${
                    active
                      ? "border-[#C5F45B] text-[#C5F45B]"
                      : "border-transparent text-[#929BA7] hover:text-[#F5F7FA]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => navigate("history")}
              aria-current={route === "history" ? "page" : undefined}
              className={`border-b-2 px-2 py-2 text-[11px] font-bold tracking-wider uppercase ${
                route === "history"
                  ? "border-[#C5F45B] text-[#C5F45B]"
                  : "border-transparent text-[#929BA7] hover:text-[#F5F7FA]"
              }`}
            >
              History
            </button>
            {auth.user?.role === "admin" && (
              <button
                type="button"
                onClick={() => navigate("admin")}
                aria-current={route === "admin" ? "page" : undefined}
                className={`border-b-2 px-2 py-2 text-[11px] font-bold tracking-wider uppercase ${
                  route === "admin"
                    ? "border-[#FF7438] text-[#FF7438]"
                    : "border-transparent text-[#FF7438]/80 hover:text-[#FF7438]"
                }`}
              >
                Admin
              </button>
            )}
          </nav>

          {/* Right Auth / Profile Controls */}
          <div className="flex shrink-0 items-center gap-1.5">
            {auth.user ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate("profile")}
                  className="hidden items-center gap-1.5 border border-[#2A323B] bg-[#11151A] px-2.5 py-1.5 text-[11px] font-medium text-[#F5F7FA] hover:border-[#C5F45B] sm:inline-flex"
                >
                  <User className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
                  <span className="max-w-[96px] truncate">{auth.user.name}</span>
                  <RoleBadge role={auth.user.role} />
                </button>
                <button
                  type="button"
                  onClick={() => navigate("settings")}
                  aria-label="Settings"
                  className="hidden border border-[#2A323B] bg-[#11151A] p-1.5 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA] sm:inline-flex"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 border border-[#2A323B] bg-[#11151A] px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase hover:border-[#FF7438] hover:text-[#F5F7FA]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="border border-[#C5F45B] bg-[#C5F45B] px-3 py-1.5 text-[11px] font-bold tracking-wider text-[#090B0E] uppercase hover:opacity-90"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Score Vault Banner */}
      {live.status === "offline" && (
        <OfflineVaultBanner updatedAt={live.lastUpdatedAt ?? vaultSavedAt} />
      )}

      {/* Catch-up Replay Banner */}
      {live.missedCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C5F45B]/60 bg-[#171C22] px-3 py-2 text-xs md:px-5"
        >
          <span className="font-medium text-[#F5F7FA]">
            You missed <strong className="tabular-nums text-[#C5F45B]">{live.missedCount}</strong>{" "}
            balls while reconnecting.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setReplay({
                  title: `Catch-up Replay (${live.catchUpQueue.length} balls)`,
                  balls: live.catchUpQueue,
                });
                live.dismissCatchUp();
              }}
              className="inline-flex items-center gap-1 border border-[#C5F45B] bg-[#C5F45B] px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#090B0E] uppercase"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Replay
            </button>
            <button
              type="button"
              onClick={live.dismissCatchUp}
              className="border border-[#2A323B] px-2.5 py-1 text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase hover:text-[#F5F7FA]"
            >
              Jump to Live
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {matchesQuery.isLoading && !match ? (
        <main className="mx-auto max-w-[1440px] space-y-3 p-4">
          <div className="h-36 animate-pulse border border-[#2A323B] bg-[#11151A]" />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="h-64 animate-pulse border border-[#2A323B] bg-[#171C22]" />
            <div className="h-64 animate-pulse border border-[#2A323B] bg-[#171C22]" />
            <div className="h-64 animate-pulse border border-[#2A323B] bg-[#171C22]" />
          </div>
        </main>
      ) : !match ? (
        <main className="mx-auto max-w-lg p-6 text-center">
          <div className="border border-[#FF7438] bg-[#171C22] p-6">
            <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-[#FF7438]" />
            <h1 className="font-display text-2xl font-bold uppercase text-[#F5F7FA]">
              Match Feed Unavailable
            </h1>
            <p className="mt-1 text-xs text-[#929BA7]">
              Could not reach the KRIKBUZZ LIVE API and no cached offline scorecard was found.
            </p>
            <button
              type="button"
              onClick={() => void matchesQuery.refetch()}
              className="mt-4 border border-[#C5F45B] bg-[#C5F45B] px-4 py-2 text-xs font-bold tracking-wider text-[#090B0E] uppercase"
            >
              Retry
            </button>
          </div>
        </main>
      ) : route === "live" ? (
        <>
          <Scoreboard
            match={match}
            scorecard={scorecard}
            fanCount={live.fanCount}
            status={live.status}
            burst={prefs.animations === false ? null : live.burst}
            onBurstDone={live.clearBurst}
            onOpenBall={setSelectedBall}
          />

          {/* Mobile Arena Tabs */}
          <nav
            aria-label="Match sections"
            className="sticky top-14 z-20 grid grid-cols-4 border-b border-[#2A323B] bg-[#090B0E] lg:hidden"
          >
            {(
              [
                { id: "balls", label: "Balls", icon: Activity },
                { id: "chat", label: "Chat", icon: MessageSquare },
                { id: "ranks", label: "Ranks", icon: Trophy },
                { id: "ask", label: "Ask", icon: Sparkles },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMobileArenaTab(id)}
                aria-current={mobileArenaTab === id ? "page" : undefined}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-[11px] font-bold tracking-wider uppercase ${
                  mobileArenaTab === id
                    ? "border-[#C5F45B] text-[#C5F45B]"
                    : "border-transparent text-[#929BA7]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </nav>

          <main className="mx-auto max-w-[1440px] px-3 py-3 md:px-5 md:py-4">
            {/* Mobile Arena */}
            <div className="space-y-3 lg:hidden">
              {mobileArenaTab === "balls" && (
                <>
                  <StadiumPulseCard
                    fanCount={live.fanCount}
                    analytics={analyticsQuery.data}
                    reactions={reactions}
                  />
                  <PulseLine
                    balls={activeInningsBalls}
                    selectedSeq={highlightSeq}
                    onSelectBall={(b) => {
                      setHighlightSeq(b.seq);
                      setSelectedBall(b);
                    }}
                  />
                  <OverCapsule
                    match={match}
                    scorecard={scorecard}
                    user={auth.user}
                    token={auth.token}
                    onRequireAuth={() => setAuthOpen(true)}
                    onOpenBall={setSelectedBall}
                  />
                  {liveMomentum && <MomentumCard momentum={liveMomentum} />}
                  {liveWinProb && (
                    <WinProbabilityCard
                      prob={liveWinProb}
                      battingShort={battingShort}
                      bowlingShort={bowlingShort}
                    />
                  )}
                  {auth.user?.role === "admin" && auth.token && (
                    <AdminBar matchId={match.id} token={auth.token} />
                  )}
                  <SummaryCard
                    summaries={summariesQuery.data?.summaries ?? []}
                    onOpenSeq={handleOpenSeq}
                  />
                  <BallTimeline
                    balls={live.balls}
                    activeCycle={scorecard.cycle}
                    activeInnings={scorecard.currentInnings}
                    highlightSeq={highlightSeq}
                    onSelectBall={setSelectedBall}
                    onReplayOver={(overNum, overBalls) =>
                      setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                    }
                  />
                  <MatchMomentsPanel moments={moments} onOpenSeq={handleOpenSeq} />
                  <PlayerFaceOffPanel balls={live.balls} scorecard={scorecard} />
                </>
              )}
              {mobileArenaTab === "chat" && (
                <FanChatPanel
                  matchId={match.id}
                  messages={chatMessages}
                  fanCount={live.fanCount}
                  user={auth.user}
                  token={auth.token}
                  onRequireAuth={() => setAuthOpen(true)}
                  onMessageSent={appendChatUnique}
                />
              )}
              {mobileArenaTab === "ranks" && (
                <LeaderboardPanel
                  entries={leaderboardQuery.data?.leaderboard ?? []}
                  loading={leaderboardQuery.isLoading}
                  user={auth.user}
                />
              )}
              {mobileArenaTab === "ask" && (
                <CricketIQStudio
                  matchId={match.id}
                  summaries={summariesQuery.data?.summaries ?? []}
                  onOpenSeq={handleOpenSeq}
                  compact
                />
              )}
            </div>

            {/* Desktop 3-Column Live Broadcast Grid */}
            <div className="hidden lg:grid lg:grid-cols-12 lg:gap-4">
              <div className="space-y-3 lg:col-span-4">
                <StadiumPulseCard
                  fanCount={live.fanCount}
                  analytics={analyticsQuery.data}
                  reactions={reactions}
                />
                <PulseLine
                  balls={activeInningsBalls}
                  selectedSeq={highlightSeq}
                  onSelectBall={(b) => {
                    setHighlightSeq(b.seq);
                    setSelectedBall(b);
                  }}
                />
                <OverCapsule
                  match={match}
                  scorecard={scorecard}
                  user={auth.user}
                  token={auth.token}
                  onRequireAuth={() => setAuthOpen(true)}
                  onOpenBall={setSelectedBall}
                />
                {liveMomentum && <MomentumCard momentum={liveMomentum} />}
                {liveWinProb && (
                  <WinProbabilityCard
                    prob={liveWinProb}
                    battingShort={battingShort}
                    bowlingShort={bowlingShort}
                  />
                )}
                {auth.user?.role === "admin" && auth.token && (
                  <AdminBar matchId={match.id} token={auth.token} />
                )}
                <SummaryCard
                  summaries={summariesQuery.data?.summaries ?? []}
                  onOpenSeq={handleOpenSeq}
                />
              </div>

              <div className="space-y-4 lg:col-span-5">
                <BallTimeline
                  balls={live.balls}
                  activeCycle={scorecard.cycle}
                  activeInnings={scorecard.currentInnings}
                  highlightSeq={highlightSeq}
                  onSelectBall={setSelectedBall}
                  onReplayOver={(overNum, overBalls) =>
                    setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                  }
                />
                <PlayerFaceOffPanel balls={live.balls} scorecard={scorecard} />
              </div>

              <div className="space-y-3 lg:col-span-3">
                <div className="grid grid-cols-3 border border-[#2A323B] bg-[#11151A]">
                  {(
                    [
                      { id: "chat", label: "Chat", icon: MessageSquare },
                      { id: "ranks", label: "Ranks", icon: Trophy },
                      { id: "ask", label: "Ask", icon: Sparkles },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRightTab(id)}
                      className={`flex items-center justify-center gap-1 border-b-2 py-2 text-[11px] font-bold tracking-wider uppercase ${
                        rightTab === id
                          ? "border-[#C5F45B] bg-[#171C22] text-[#C5F45B]"
                          : "border-transparent text-[#929BA7] hover:text-[#F5F7FA]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
                {rightTab === "chat" && (
                  <FanChatPanel
                    matchId={match.id}
                    messages={chatMessages}
                    fanCount={live.fanCount}
                    user={auth.user}
                    token={auth.token}
                    onRequireAuth={() => setAuthOpen(true)}
                    onMessageSent={appendChatUnique}
                  />
                )}
                {rightTab === "ranks" && (
                  <LeaderboardPanel
                    entries={leaderboardQuery.data?.leaderboard ?? []}
                    loading={leaderboardQuery.isLoading}
                    user={auth.user}
                  />
                )}
                {rightTab === "ask" && (
                  <CricketIQStudio
                    matchId={match.id}
                    summaries={summariesQuery.data?.summaries ?? []}
                    onOpenSeq={handleOpenSeq}
                    compact
                  />
                )}
                <MatchMomentsPanel moments={moments} onOpenSeq={handleOpenSeq} />
              </div>
            </div>
          </main>
        </>
      ) : (
        <main className="mx-auto max-w-[1440px] px-3 py-4 md:px-5 md:py-5">
          {route === "home" && (
            <HomeView
              match={match}
              scorecard={scorecard}
              fanCount={live.fanCount}
              analytics={analyticsQuery.data}
              history={historyQuery.data?.history ?? []}
              moments={moments}
              leaderboard={leaderboardQuery.data?.leaderboard ?? []}
              chatMessages={chatMessages}
              polls={polls}
              user={auth.user}
              onNavigate={navigate}
              onOpenSeq={handleOpenSeq}
            />
          )}
          {route === "predictx" && (
            <PredictXView
              match={match}
              scorecard={scorecard}
              user={auth.user}
              token={auth.token}
              leaderboard={leaderboardQuery.data?.leaderboard ?? []}
              leaderboardLoading={leaderboardQuery.isLoading}
              onRequireAuth={() => setAuthOpen(true)}
              onOpenBall={setSelectedBall}
            />
          )}
          {route === "fanzone" && (
            <FanZoneView
              matchId={match.id}
              messages={chatMessages}
              fanCount={live.fanCount}
              reactions={reactions}
              polls={polls}
              user={auth.user}
              token={auth.token}
              onRequireAuth={() => setAuthOpen(true)}
              onMessageSent={appendChatUnique}
              onReactionUpdated={setReactions}
              onPollVoted={() =>
                void queryClient.invalidateQueries({ queryKey: ["polls", match.id] })
              }
            />
          )}
          {route === "cricketiq" && (
            <CricketIQStudio
              matchId={match.id}
              summaries={summariesQuery.data?.summaries ?? []}
              onOpenSeq={handleOpenSeq}
            />
          )}
          {route === "leaderboard" && (
            <LeaderboardView
              matchEntries={leaderboardQuery.data?.leaderboard ?? []}
              matchLoading={leaderboardQuery.isLoading}
              user={auth.user}
              token={auth.token}
            />
          )}
          {route === "history" && (
            <HistoryView
              history={historyQuery.data?.history ?? []}
              loading={historyQuery.isLoading}
            />
          )}
          {(route === "profile" || route === "settings") && (
            <ProfileView
              mode={route}
              user={auth.user}
              token={auth.token}
              onRequireAuth={() => setAuthOpen(true)}
              onPrefsApplied={setPrefs}
            />
          )}
          {route === "admin" && (
            <AdminView matchId={match.id} user={auth.user} token={auth.token} />
          )}
        </main>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#2A323B] bg-[#090B0E] lg:hidden"
      >
        {(
          [
            { id: "home", label: "Home", icon: Home },
            { id: "live", label: "Live", icon: Activity },
            { id: "predictx", label: "Predict", icon: Target },
            { id: "fanzone", label: "FanZone", icon: MessageSquare },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => navigate(id)}
            aria-current={route === id ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold uppercase ${
              route === id ? "text-[#C5F45B]" : "text-[#929BA7]"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-[#929BA7] uppercase"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
          More
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/75 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More destinations"
        >
          <div className="w-full border-t border-[#2A323B] bg-[#11151A] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-heading text-sm font-bold uppercase text-[#F5F7FA]">
                More Destinations
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="border border-[#2A323B] p-1 text-[#929BA7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "cricketiq" as const, label: "CricketIQ", icon: Sparkles },
                { id: "leaderboard" as const, label: "Leaderboard", icon: Trophy },
                ...secondaryNav.filter((n) => !n.adminOnly || auth.user?.role === "admin"),
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate(id)}
                  className="flex items-center gap-2 border border-[#2A323B] bg-[#171C22] px-3 py-2.5 text-xs font-semibold text-[#F5F7FA] uppercase"
                >
                  <Icon className="h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <AuthDrawer
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthSuccess}
      />
      <BallDetailSheet ball={selectedBall} onClose={() => setSelectedBall(null)} />
      {replay && (
        <OverReplayModal
          title={replay.title}
          balls={replay.balls}
          onClose={() => setReplay(null)}
        />
      )}
    </div>
  );
}
