import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MotionConfig, motion } from "framer-motion";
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
  Users,
  Search,
  Bell,
  ChevronRight,
  ChevronLeft,
  ClipboardList,
  BarChart2,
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
import {
  MomentumCard,
  StadiumPulseCard,
  WinProbabilityCard,
} from "./components/AnalyticsCards";
import { AuthDrawer } from "./components/AuthDrawer";
import { BallDetailSheet } from "./components/BallDetailSheet";
import { BallTimeline } from "./components/BallTimeline";
import { BottomBroadcastStrip } from "./components/BottomBroadcastStrip";
import {
  OfflineVaultBanner,
  PanelSkeleton,
  RoleBadge,
  TeamLogo,
} from "./components/DesignPrimitives";
import { FanChatPanel } from "./components/FanChatPanel";
import { FullScorecard } from "./components/FullScorecard";
import type { AppRoute } from "./components/HomeView";
import { LeaderboardPanel } from "./components/LeaderboardPanel";
import { MatchMomentsPanel } from "./components/MatchMomentsPanel";
import { OverCapsule } from "./components/OverCapsule";
import { PulseLine } from "./components/PulseLine";
import { Scoreboard } from "./components/Scoreboard";
import { SummaryCard } from "./components/SummaryCard";
import { useLiveMatch } from "./hooks/useLiveMatch";
import {
  clearStoredAuth,
  loadStoredAuth,
  saveStoredAuth,
} from "./utils/authStorage";

// Lazy-loaded secondary views & heavy dialogs to keep initial bundle lean.
const HomeView = lazy(() =>
  import("./components/HomeView").then((m) => ({ default: m.HomeView }))
);
const PredictXView = lazy(() =>
  import("./components/PredictXView").then((m) => ({ default: m.PredictXView }))
);
const FanZoneView = lazy(() =>
  import("./components/FanZoneView").then((m) => ({ default: m.FanZoneView }))
);
const CricketIQStudio = lazy(() =>
  import("./components/VoiceAskPanel").then((m) => ({ default: m.CricketIQStudio }))
);
const LeaderboardView = lazy(() =>
  import("./components/LeaderboardView").then((m) => ({ default: m.LeaderboardView }))
);
const HistoryView = lazy(() =>
  import("./components/HistoryView").then((m) => ({ default: m.HistoryView }))
);
const ProfileView = lazy(() =>
  import("./components/ProfileView").then((m) => ({ default: m.ProfileView }))
);
const AdminView = lazy(() =>
  import("./components/AdminView").then((m) => ({ default: m.AdminView }))
);
const SquadExplorer = lazy(() =>
  import("./components/SquadExplorer").then((m) => ({ default: m.SquadExplorer }))
);
const PlayerProfileDialog = lazy(() =>
  import("./components/SquadExplorer").then((m) => ({ default: m.PlayerProfileDialog }))
);
const PlayerFaceOffPanel = lazy(() =>
  import("./components/PlayerFaceOffPanel").then((m) => ({ default: m.PlayerFaceOffPanel }))
);
const OverReplayModal = lazy(() =>
  import("./components/OverReplayModal").then((m) => ({ default: m.OverReplayModal }))
);
const SearchCommandModal = lazy(() =>
  import("./components/SearchCommandModal").then((m) => ({ default: m.SearchCommandModal }))
);

type MobileArenaTab = "live" | "scorecard" | "commentary" | "stats";
type DesktopRightTab = "scorecard" | "squad" | "chat" | "ranks" | "ask";

const VAULT_KEY = "krikbuzz:offline-score-vault";
const VALID_ROUTES: readonly AppRoute[] = [
  "home",
  "live",
  "predictx",
  "fanzone",
  "cricketiq",
  "leaderboard",
  "squads",
  "history",
  "profile",
  "settings",
  "admin",
];

function readInitialRoute(): AppRoute {
  if (typeof window === "undefined") return "live";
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
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [auth, setAuth] = useState<{ token: string | null; user: PublicUser | null }>(() =>
    loadStoredAuth()
  );
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileArenaTab, setMobileArenaTab] = useState<MobileArenaTab>("live");
  const [rightTab, setRightTab] = useState<DesktopRightTab>("scorecard");
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [reactions, setReactions] = useState<Record<string, number>>({});
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [selectedBall, setSelectedBall] = useState<BallRecord | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [highlightSeq, setHighlightSeq] = useState<number | null>(null);
  const [replay, setReplay] = useState<{ title: string; balls: BallRecord[] } | null>(null);
  const [prefs, setPrefs] = useState<UserPrefs>({});
  const [vaultSavedAt, setVaultSavedAt] = useState<string | null>(() => loadOfflineVault()?.savedAt ?? null);
  const [notifHint, setNotifHint] = useState<string | null>(null);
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
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
      if (e.key === "Escape" && moreOpen) {
        setMoreOpen(false);
      }
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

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
    enabled: Boolean(match) && (route === "home" || route === "history" || searchOpen),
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

  useEffect(() => {
    if (!match || live.status === "offline" || scorecard.lastSeq === 0) return;
    const savedAt = new Date().toISOString();
    try {
      localStorage.setItem(VAULT_KEY, JSON.stringify({ match, scorecard, savedAt }));
      setVaultSavedAt(savedAt);
    } catch {}
  }, [match, scorecard, live.status]);

  const activeInningsBalls = useMemo(
    () =>
      live.balls.filter(
        (b) => b.cycle === scorecard.cycle && b.innings === scorecard.currentInnings
      ),
    [live.balls, scorecard.cycle, scorecard.currentInnings]
  );

  const moments = useMemo(
    () => computeMatchMoments(live.balls.filter((b) => b.cycle === scorecard.cycle)),
    [live.balls, scorecard.cycle]
  );

  const liveMomentum = useMemo(
    () => (match ? computeMomentum(scorecard, match.oversPerInnings) : analyticsQuery.data?.momentum),
    [match, scorecard, analyticsQuery.data?.momentum]
  );

  const liveWinProb = useMemo(
    () =>
      match
        ? computeWinProbability(scorecard, match.oversPerInnings, match.battingTeam, match.bowlingTeam)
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
      setMobileArenaTab("commentary");
      window.setTimeout(() => {
        document.getElementById(`ball-seq-${seq}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    },
    [live.balls]
  );

  const handleToggleNotif = async () => {
    if (typeof Notification === "undefined") {
      setNotifHint("Browser alerts unsupported on this device.");
      window.setTimeout(() => setNotifHint(null), 3000);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      setPrefs((prev) => ({ ...prev, notifyWickets: !prev.notifyWickets }));
      setNotifHint(!prefs.notifyWickets ? "Wicket alerts enabled (tab open)." : "Wicket alerts muted.");
    } else {
      setNotifHint(`Alerts ${perm}.`);
    }
    window.setTimeout(() => setNotifHint(null), 3000);
  };

  const handleAuthSuccess = (token: string, user: PublicUser) => {
    saveStoredAuth(token, user);
    setAuth({ token, user });
  };

  const handleLogout = () => {
    clearStoredAuth();
    setAuth({ token: null, user: null });
    if (route === "admin") navigate("home");
  };

  const sidebarItems: Array<{
    id: AppRoute;
    label: string;
    icon: typeof Home;
    adminOnly?: boolean;
  }> = [
    { id: "home", label: "Home", icon: Home },
    { id: "live", label: "Live Arena", icon: Activity },
    { id: "predictx", label: "PredictX", icon: Target },
    { id: "fanzone", label: "FanZone", icon: MessageSquare },
    { id: "cricketiq", label: "CricketIQ", icon: Sparkles },
    { id: "leaderboard", label: "Leaderboard", icon: Trophy },
    { id: "squads", label: "Squads", icon: Users },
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
    <MotionConfig reducedMotion={prefs.reducedMotion ? "always" : "user"}>
    <div className="min-h-screen overflow-x-hidden bg-[#090B0E] pb-16 text-[#F5F7FA] lg:pb-12">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:border focus:border-[#C5F45B] focus:bg-[#090B0E] focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-[#C5F45B] focus:uppercase"
      >
        Skip to main content
      </a>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {live.announcement?.politeness === "assertive" ? live.announcement.text : ""}
      </div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {live.announcement?.politeness === "polite" ? live.announcement.text : ""}
      </div>

      {/* Desktop Slim Icon Sidebar */}
      <aside
        aria-label="Sidebar navigation"
        className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[#2A323B] bg-[#090B0E] transition-[width] duration-200 lg:flex ${
          sidebarExpanded ? "w-52" : "w-16"
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#2A323B] px-3">
          <button
            type="button"
            onClick={() => navigate("home")}
            className="flex min-w-0 items-center gap-2 text-left"
            aria-label="KRIKBUZZ LIVE Home"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-[#C5F45B]/70 bg-[#11151A] font-display text-lg font-extrabold text-[#C5F45B]">
              K
            </span>
            {sidebarExpanded && (
              <span className="truncate font-display text-lg font-extrabold tracking-wider text-[#F5F7FA] uppercase">
                KRIKBUZZ <span className="text-[#C5F45B]">LIVE</span>
              </span>
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="Primary">
          {sidebarItems
            .filter((item) => !item.adminOnly || auth.user?.role === "admin")
            .map(({ id, label, icon: Icon, adminOnly }) => {
              const active = route === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate(id)}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  title={label}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-xs font-semibold tracking-wider uppercase transition-colors ${
                    active
                      ? "border-l-2 border-[#C5F45B] bg-[#171C22] text-[#C5F45B]"
                      : adminOnly
                        ? "border-l-2 border-transparent text-[#FF7438]/85 hover:bg-[#11151A] hover:text-[#FF7438]"
                        : "border-l-2 border-transparent text-[#929BA7] hover:bg-[#11151A] hover:text-[#F5F7FA]"
                  } ${sidebarExpanded ? "justify-start" : "justify-center px-0"}`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {sidebarExpanded && <span className="truncate">{label}</span>}
                </button>
              );
            })}
        </nav>

        <div className="border-t border-[#2A323B] p-2">
          <button
            type="button"
            onClick={() => setSidebarExpanded((v) => !v)}
            aria-label={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"}
            className="flex w-full items-center justify-center border border-[#2A323B] bg-[#11151A] py-2 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            {sidebarExpanded ? (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Shell (offset by desktop slim sidebar) */}
      <div className={`transition-[padding] duration-200 ${sidebarExpanded ? "lg:pl-52" : "lg:pl-16"}`}>
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#2A323B] bg-[#090B0E]">
          <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 md:px-5">
            {/* Mobile Brand */}
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => navigate("home")}
                className="flex items-center gap-2 text-left"
              >
                <span className="inline-block h-5 w-1 bg-[#C5F45B]" aria-hidden="true" />
                <span className="font-display text-xl font-extrabold tracking-wider text-[#F5F7FA] uppercase">
                  KRIKBUZZ <span className="text-[#C5F45B]">LIVE</span>
                </span>
              </button>
            </div>

            {/* Desktop Match Status + Working Search */}
            <div className="hidden min-w-0 flex-1 items-center gap-3 lg:flex">
              {match && (
                <button
                  type="button"
                  onClick={() => navigate("live")}
                  className="inline-flex shrink-0 items-center gap-2 border border-[#2A323B] bg-[#11151A] px-2.5 py-1 text-[11px] font-semibold uppercase hover:border-[#C5F45B]"
                >
                  <TeamLogo short={battingShort} accent="lime" size="sm" />
                  <span className="font-display text-sm font-bold text-[#F5F7FA] tabular-nums">
                    {battingShort} {scorecard.totalRuns}/{scorecard.wickets} ({scorecard.oversDisplay})
                  </span>
                  <span className="border-l border-[#2A323B] pl-2 text-[10px] text-[#C5F45B]">
                    {live.status === "live" ? "LIVE" : live.status.toUpperCase()}
                  </span>
                  <span className="text-[10px] text-[#65707D]">SIMULATED</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex w-full max-w-xs items-center justify-between gap-2 border border-[#2A323B] bg-[#11151A] px-3 py-1.5 text-xs text-[#929BA7] hover:border-[#C5F45B]"
                aria-label="Search players, deliveries, and cycles"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#65707D]" aria-hidden="true" />
                  Search players, #seq, cycles...
                </span>
                <kbd className="border border-[#2A323B] bg-[#090B0E] px-1 text-[9px] text-[#65707D]">
                  Ctrl K
                </kbd>
              </button>
            </div>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Open search"
                className="border border-[#2A323B] bg-[#11151A] p-1.5 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA] lg:hidden"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => void handleToggleNotif()}
                aria-label="Toggle wicket alerts"
                title={prefs.notifyWickets ? "Wicket alerts on" : "Enable wicket alerts"}
                className={`border p-1.5 ${
                  prefs.notifyWickets
                    ? "border-[#C5F45B] bg-[#C5F45B]/10 text-[#C5F45B]"
                    : "border-[#2A323B] bg-[#11151A] text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
                }`}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                aria-label="Open menu"
                className="border border-[#2A323B] bg-[#11151A] p-1.5 text-[#929BA7] lg:hidden"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>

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
          {notifHint && (
            <div className="border-t border-[#2A323B] bg-[#171C22] px-3 py-1 text-center text-[11px] text-[#C5F45B]">
              {notifHint}
            </div>
          )}
        </header>

        {live.status === "offline" && (
          <OfflineVaultBanner updatedAt={live.lastUpdatedAt ?? vaultSavedAt} />
        )}

        {live.missedCount > 0 && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C5F45B]/60 bg-[#171C22] px-3 py-2 text-xs md:px-5"
          >
            <span className="font-medium text-[#F5F7FA]">
              You missed{" "}
              <strong className="tabular-nums text-[#C5F45B]">
                {live.missedCount}
              </strong>{" "}
              {live.missedCount === 1 ? "ball" : "balls"} while reconnecting
              {live.catchUpQueue.length > 0 && (
                <span className="ml-1 text-[11px] tabular-nums text-[#929BA7]">
                  (#{live.catchUpQueue[0]!.seq}
                  {live.catchUpQueue.length > 1
                    ? `–#${live.catchUpQueue[live.catchUpQueue.length - 1]!.seq}`
                    : ""}
                  )
                </span>
              )}
              .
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
            <PanelSkeleton height="h-36" />
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <PanelSkeleton height="h-64" />
              <PanelSkeleton height="h-64" />
              <PanelSkeleton height="h-64" />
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

            {/* Mobile Arena Tabs: Live, Scorecard, Commentary, Stats */}
            <nav
              aria-label="Match sections"
              className="sticky top-14 z-20 grid grid-cols-4 border-b border-[#2A323B] bg-[#090B0E] lg:hidden"
            >
              {(
                [
                  { id: "live", label: "Live", icon: Activity },
                  { id: "scorecard", label: "Scorecard", icon: ClipboardList },
                  { id: "commentary", label: "Commentary", icon: MessageSquare },
                  { id: "stats", label: "Stats", icon: BarChart2 },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobileArenaTab(id)}
                  aria-current={mobileArenaTab === id ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 border-b-2 px-1 py-2 text-[9px] font-bold tracking-wide uppercase sm:flex-row sm:gap-1.5 sm:py-2.5 sm:text-[11px] sm:tracking-wider ${
                    mobileArenaTab === id
                      ? "border-[#C5F45B] text-[#C5F45B]"
                      : "border-transparent text-[#929BA7]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              ))}
            </nav>

            <main id="main-content" className="mx-auto max-w-[1440px] px-3 py-3 md:px-5 md:py-4">
              {/* Mobile + Tablet (< 1024px) */}
              <div className="space-y-3 lg:hidden">
                {mobileArenaTab === "live" && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="space-y-3">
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
                        onReplayOver={(overNum, overBalls) =>
                          setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                        }
                      />
                    </div>
                    <div className="space-y-3">
                      <StadiumPulseCard
                        fanCount={live.fanCount}
                        analytics={analyticsQuery.data}
                        reactions={reactions}
                      />
                      {auth.user?.role === "admin" && auth.token && (
                        <AdminBar matchId={match.id} token={auth.token} />
                      )}
                      <MatchMomentsPanel moments={moments} onOpenSeq={handleOpenSeq} />
                    </div>
                  </div>
                )}

                {mobileArenaTab === "scorecard" && (
                  <div className="space-y-3">
                    <FullScorecard
                      match={match}
                      scorecard={scorecard}
                      onSelectPlayer={setSelectedPlayer}
                      onOpenSeq={handleOpenSeq}
                    />
                    <Suspense fallback={<PanelSkeleton height="h-56" />}>
                      <SquadExplorer
                        match={match}
                        balls={live.balls}
                        scorecard={scorecard}
                        onSelectPlayer={setSelectedPlayer}
                        compact
                      />
                    </Suspense>
                  </div>
                )}

                {mobileArenaTab === "commentary" && (
                  <div className="space-y-3">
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
                    <SummaryCard
                      summaries={summariesQuery.data?.summaries ?? []}
                      onOpenSeq={handleOpenSeq}
                    />
                  </div>
                )}

                {mobileArenaTab === "stats" && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="space-y-3">
                      {liveMomentum && <MomentumCard momentum={liveMomentum} />}
                      {liveWinProb && (
                        <WinProbabilityCard
                          prob={liveWinProb}
                          battingShort={battingShort}
                          bowlingShort={bowlingShort}
                        />
                      )}
                    </div>
                    <div className="space-y-3">
                      <Suspense fallback={<PanelSkeleton height="h-48" />}>
                        <PlayerFaceOffPanel balls={live.balls} scorecard={scorecard} />
                      </Suspense>
                      <LeaderboardPanel
                        entries={leaderboardQuery.data?.leaderboard ?? []}
                        loading={leaderboardQuery.isLoading}
                        user={auth.user}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Desktop Dense Broadcast Grid (>= 1024px): Centre Pulse/Over/Commentary | Right Full Scorecard & Tabs */}
              <div className="hidden lg:grid lg:grid-cols-12 lg:gap-4">
                <div className="space-y-3 lg:col-span-7">
                  <PulseLine
                    balls={activeInningsBalls}
                    selectedSeq={highlightSeq}
                    onSelectBall={(b) => {
                      setHighlightSeq(b.seq);
                      setSelectedBall(b);
                    }}
                  />

                  <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                    <div className="space-y-3 xl:col-span-6">
                      <OverCapsule
                        match={match}
                        scorecard={scorecard}
                        user={auth.user}
                        token={auth.token}
                        onRequireAuth={() => setAuthOpen(true)}
                        onOpenBall={setSelectedBall}
                        onReplayOver={(overNum, overBalls) =>
                          setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                        }
                      />
                      <StadiumPulseCard
                        fanCount={live.fanCount}
                        analytics={analyticsQuery.data}
                        reactions={reactions}
                      />
                    </div>
                    <div className="space-y-3 xl:col-span-6">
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
                    </div>
                  </div>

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

                  <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                    <MatchMomentsPanel moments={moments} onOpenSeq={handleOpenSeq} />
                    <SummaryCard
                      summaries={summariesQuery.data?.summaries ?? []}
                      onOpenSeq={handleOpenSeq}
                    />
                  </div>
                </div>

                {/* Right Rail: Full Scorecard (default) + Squad + Chat + Ranks + Ask */}
                <div className="space-y-3 lg:col-span-5">
                  <div className="grid grid-cols-5 border border-[#2A323B] bg-[#11151A]">
                    {(
                      [
                        { id: "scorecard", label: "Card", icon: ClipboardList },
                        { id: "squad", label: "Squad", icon: Users },
                        { id: "chat", label: "Chat", icon: MessageSquare },
                        { id: "ranks", label: "Ranks", icon: Trophy },
                        { id: "ask", label: "Ask", icon: Sparkles },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRightTab(id)}
                        className={`flex items-center justify-center gap-1 border-b-2 py-2.5 text-[10px] font-bold tracking-wider uppercase ${
                          rightTab === id
                            ? "border-[#C5F45B] bg-[#171C22] text-[#C5F45B]"
                            : "border-transparent text-[#929BA7] hover:text-[#F5F7FA]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {label}
                      </button>
                    ))}
                  </div>

                  {rightTab === "scorecard" && (
                    <FullScorecard
                      match={match}
                      scorecard={scorecard}
                      onSelectPlayer={setSelectedPlayer}
                      onOpenSeq={handleOpenSeq}
                    />
                  )}
                  {rightTab === "squad" && (
                    <Suspense fallback={<PanelSkeleton height="h-64" />}>
                      <SquadExplorer
                        match={match}
                        balls={live.balls}
                        scorecard={scorecard}
                        onSelectPlayer={setSelectedPlayer}
                        compact
                      />
                    </Suspense>
                  )}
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
                    <Suspense fallback={<PanelSkeleton height="h-80" />}>
                      <CricketIQStudio
                        matchId={match.id}
                        summaries={summariesQuery.data?.summaries ?? []}
                        onOpenSeq={handleOpenSeq}
                        compact
                      />
                    </Suspense>
                  )}

                  <Suspense fallback={<PanelSkeleton height="h-44" />}>
                    <PlayerFaceOffPanel balls={live.balls} scorecard={scorecard} />
                  </Suspense>
                </div>
              </div>
            </main>

            <BottomBroadcastStrip
              match={match}
              scorecard={scorecard}
              onOpenBall={setSelectedBall}
              onSelectPlayer={setSelectedPlayer}
            />
          </>
        ) : (
          <main id="main-content" className="mx-auto max-w-[1440px] px-3 py-4 md:px-5 md:py-5">
            <motion.div
              key={route}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
            >
            <Suspense fallback={<PanelSkeleton height="h-96" />}>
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
                  typingUsers={live.typingUsers}
                  onTyping={live.sendTyping}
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
              {route === "squads" && (
                <SquadExplorer
                  match={match}
                  balls={live.balls}
                  scorecard={scorecard}
                  onSelectPlayer={setSelectedPlayer}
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
            </Suspense>
            </motion.div>
          </main>
        )}
      </div>

      {/* Mobile Bottom Navigation (5 exact items: Home, Live, PredictX, FanZone, CricketIQ) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#2A323B] bg-[#090B0E] lg:hidden"
      >
        {(
          [
            { id: "home", label: "Home", icon: Home },
            { id: "live", label: "Live", icon: Activity },
            { id: "predictx", label: "PredictX", icon: Target },
            { id: "fanzone", label: "FanZone", icon: MessageSquare },
            { id: "cricketiq", label: "CricketIQ", icon: Sparkles },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => navigate(id)}
            aria-current={route === id ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[9px] font-semibold uppercase sm:text-[10px] ${
              route === id ? "text-[#C5F45B]" : "text-[#929BA7]"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/75 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More destinations"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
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
                { id: "leaderboard" as const, label: "Leaderboard", icon: Trophy },
                { id: "squads" as const, label: "Squads", icon: Users },
                { id: "history" as const, label: "History", icon: Clock },
                { id: "profile" as const, label: "Profile", icon: User },
                { id: "settings" as const, label: "Settings", icon: Settings },
                ...(auth.user?.role === "admin"
                  ? [{ id: "admin" as const, label: "Admin", icon: Shield }]
                  : []),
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
      {selectedPlayer && match && (
        <Suspense fallback={null}>
          <PlayerProfileDialog
            playerName={selectedPlayer}
            match={match}
            balls={live.balls}
            scorecard={scorecard}
            onClose={() => setSelectedPlayer(null)}
            onOpenSeq={handleOpenSeq}
          />
        </Suspense>
      )}
      {replay && (
        <Suspense fallback={null}>
          <OverReplayModal
            title={replay.title}
            balls={replay.balls}
            onClose={() => setReplay(null)}
          />
        </Suspense>
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <SearchCommandModal
            open={searchOpen}
            balls={live.balls}
            history={historyQuery.data?.history ?? []}
            onClose={() => setSearchOpen(false)}
            onSelectPlayer={setSelectedPlayer}
            onOpenSeq={handleOpenSeq}
            onNavigate={navigate}
          />
        </Suspense>
      )}
    </div>
    </MotionConfig>
  );
}
