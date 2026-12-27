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
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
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
  Star,
  ArrowRight,
  Flame,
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
  KrikbuzzMark,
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
import { OverCapsule, OverCircularStrip } from "./components/OverCapsule";
import { PulseLine } from "./components/PulseLine";
import {
  FanPulseRingCard,
  PredictXChallengeCard,
  SquadPreviewCard,
} from "./components/RightRailWidgets";
import { Scoreboard } from "./components/Scoreboard";
import { SummaryCard } from "./components/SummaryCard";
import { useLiveMatch } from "./hooks/useLiveMatch";
import {
  SNAPPY_SPRING,
  drawerBottomVariants,
  modalOverlayVariants,
  usePageVisible,
} from "./motion/motionTokens";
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
type DesktopCenterTab = "scorecard" | "ballvision" | "moments" | "faceoff" | "analysis";
type DesktopRightTab = "squad" | "chat" | "ranks" | "ask";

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
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [auth, setAuth] = useState<{ token: string | null; user: PublicUser | null }>(() =>
    loadStoredAuth()
  );
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileArenaTab, setMobileArenaTab] = useState<MobileArenaTab>("live");
  const [centerTab, setCenterTab] = useState<DesktopCenterTab>("scorecard");
  const [rightTab, setRightTab] = useState<DesktopRightTab>("squad");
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
  // Pause nonessential ambient CSS animations while the browser tab is hidden.
  usePageVisible();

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
        ? computeWinProbability(
            scorecard,
            match.oversPerInnings,
            scorecard.currentInnings === 1 ? match.teamA : match.teamB,
            scorecard.currentInnings === 1 ? match.teamB : match.teamA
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
      setCenterTab("ballvision");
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
    ? scorecard.currentInnings === 1
      ? match.teamAShort
      : match.teamBShort
    : "APX";
  const bowlingShort = match
    ? scorecard.currentInnings === 1
      ? match.teamBShort
      : match.teamAShort
    : "MTT";

  return (
    <MotionConfig reducedMotion={prefs.reducedMotion ? "always" : "user"}>
    <div className="min-h-screen overflow-x-hidden bg-[#080A0D] pb-16 text-[#F5F7FA] lg:pb-12">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:border focus:border-[#C5F45B] focus:bg-[#080A0D] focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-[#C5F45B] focus:uppercase"
      >
        Skip to main content
      </a>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {live.announcement?.politeness === "assertive" ? live.announcement.text : ""}
      </div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {live.announcement?.politeness === "polite" ? live.announcement.text : ""}
      </div>

      {/* Desktop Reference Broadcast Sidebar */}
      <aside
        aria-label="Sidebar navigation"
        className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[#29333E] bg-[#080A0D] pb-11 transition-[width] duration-200 lg:flex ${
          sidebarExpanded ? "w-52" : "w-16"
        }`}
      >
        <div className="flex h-14 items-center border-b border-[#29333E] px-3">
          <button
            type="button"
            onClick={() => navigate("home")}
            className={`flex min-w-0 items-center gap-2 text-left ${sidebarExpanded ? "" : "mx-auto"}`}
            aria-label="KRIKBUZZ LIVE Home"
          >
            <KrikbuzzMark size="md" />
            {sidebarExpanded && (
              <span className="truncate font-display text-xl font-extrabold italic tracking-wider text-[#F5F7FA] uppercase">
                KRIKBUZZ <span className="text-[#C5F45B]">LIVE</span>
              </span>
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3" aria-label="Primary">
          {sidebarItems
            .filter((item) => !item.adminOnly || auth.user?.role === "admin")
            .map(({ id, label, icon: Icon, adminOnly }, idx) => {
              const active = route === id;
              return (
                <div key={id}>
                  {idx === 6 && <div className="my-2 border-t border-[#29333E]" />}
                  <button
                    type="button"
                    onClick={() => navigate(id)}
                    aria-current={active ? "page" : undefined}
                    aria-label={label}
                    title={label}
                    className={`relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors active:scale-[0.98] ${
                      active
                        ? "font-bold text-[#080A0D]"
                        : adminOnly
                          ? "text-[#FF7438] hover:bg-[#151B22]"
                          : "text-[#929BA7] hover:bg-[#151B22] hover:text-[#F5F7FA]"
                    } ${sidebarExpanded ? "justify-between" : "justify-center px-0"}`}
                  >
                    {active && (
                      <motion.span
                        layoutId="sidebar-active-pill"
                        transition={SNAPPY_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg bg-[#C5F45B]"
                      />
                    )}
                    <span className="relative flex min-w-0 items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {sidebarExpanded && <span className="truncate">{label}</span>}
                    </span>
                    {sidebarExpanded && id === "live" && (
                      <span
                        className={`kb-live-dot relative h-2 w-2 rounded-full ${
                          active ? "bg-[#080A0D]" : "bg-[#C5F45B]"
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              );
            })}
        </nav>

        {/* Bottom Sidebar Action Card (matches reference visual anchor) */}
        {sidebarExpanded && (
          <div className="kb-promo-surface mx-2.5 mb-2.5 rounded-xl border border-[#29333E] p-3 text-center">
            <Flame className="mx-auto h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
            <p className="mt-1 font-heading text-xs font-bold leading-snug text-[#F5F7FA]">
              Join the Matchday Arena
            </p>
            <p className="mt-0.5 text-[10px] text-[#929BA7]">
              Free skill predictions & live fan XP.
            </p>
            <button
              type="button"
              onClick={() => navigate("predictx")}
              className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-full bg-[#C5F45B] px-2.5 py-1.5 text-[10px] font-bold text-[#080A0D] hover:opacity-90"
            >
              Explore
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="border-t border-[#29333E] p-2">
          <button
            type="button"
            onClick={() => setSidebarExpanded((v) => !v)}
            aria-label={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"}
            className="flex w-full items-center justify-center rounded-lg border border-[#29333E] bg-[#10141A] py-1.5 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            {sidebarExpanded ? (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className={`transition-[padding] duration-200 ${sidebarExpanded ? "lg:pl-52" : "lg:pl-16"}`}>
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 border-b border-[#29333E] bg-[#080A0D]/95 backdrop-blur-sm">
          <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-3 md:px-5">
            {/* Mobile Brand */}
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => navigate("home")}
                className="flex items-center gap-1.5 text-left"
              >
                <KrikbuzzMark size="sm" />
                <span className="whitespace-nowrap font-display text-base font-extrabold italic tracking-wider text-[#F5F7FA] uppercase sm:text-xl">
                  KRIKBUZZ <span className="text-[#C5F45B]">LIVE</span>
                </span>
              </button>
            </div>

            {/* Desktop Tagline + Wide Pill Search */}
            <div className="hidden min-w-0 flex-1 items-center gap-4 lg:flex">
              <span className="hidden border-r border-[#29333E] pr-4 text-[10px] font-semibold tracking-[0.16em] text-[#929BA7] uppercase xl:inline">
                Every Ball. Every Moment. Every Fan.
              </span>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex w-full max-w-md items-center justify-between gap-2 rounded-full border border-[#29333E] bg-[#10141A] px-4 py-1.5 text-xs text-[#929BA7] transition-colors hover:border-[#C5F45B]"
                aria-label="Search players, deliveries, and cycles"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#667382]" aria-hidden="true" />
                  Search players, #seq, or cycles...
                </span>
                <kbd className="rounded bg-[#1D252E] px-1.5 py-0.5 text-[9px] font-semibold text-[#929BA7]">
                  Ctrl + K
                </kbd>
              </button>
            </div>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Open search"
                className="rounded-lg border border-[#29333E] bg-[#10141A] p-1.5 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA] lg:hidden"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => void handleToggleNotif()}
                aria-label="Toggle wicket alerts"
                title={prefs.notifyWickets ? "Wicket alerts on" : "Enable wicket alerts"}
                className={`relative rounded-lg border p-1.5 transition-colors ${
                  prefs.notifyWickets
                    ? "border-[#C5F45B] bg-[#C5F45B]/10 text-[#C5F45B]"
                    : "border-[#29333E] bg-[#10141A] text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
                }`}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {prefs.notifyWickets && (
                  <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#FF7438]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate(auth.user ? "profile" : "squads")}
                aria-label="Favourite teams and squads"
                title="Favourite teams & squads"
                className="hidden rounded-lg border border-[#29333E] bg-[#10141A] p-1.5 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#C5F45B] sm:inline-flex"
              >
                <Star className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                aria-label="Open menu"
                className="rounded-lg border border-[#29333E] bg-[#10141A] p-1.5 text-[#929BA7] lg:hidden"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>

              {auth.user ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate("profile")}
                    className="hidden items-center gap-1.5 rounded-full border border-[#29333E] bg-[#10141A] px-2.5 py-1 text-[11px] font-medium text-[#F5F7FA] hover:border-[#C5F45B] sm:inline-flex"
                  >
                    <User className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
                    <span className="max-w-[96px] truncate">{auth.user.name}</span>
                    <RoleBadge role={auth.user.role} />
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    aria-label="Sign out"
                    className="inline-flex items-center gap-1 rounded-full border border-[#29333E] bg-[#10141A] px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase hover:border-[#FF7438] hover:text-[#F5F7FA]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Out</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthOpen(true)}
                  className="rounded-full bg-[#C5F45B] px-3.5 py-1.5 text-[11px] font-bold tracking-wider text-[#080A0D] uppercase hover:opacity-90"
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
            {/* Mobile Hero Scoreboard (< 1024px) */}
            <div className="px-3 pt-3 md:px-5 lg:hidden">
              <Scoreboard
                match={match}
                scorecard={scorecard}
                fanCount={live.fanCount}
                status={live.status}
                burst={prefs.animations === false ? null : live.burst}
                onBurstDone={live.clearBurst}
                onOpenBall={setSelectedBall}
                onSelectPlayer={setSelectedPlayer}
              />
            </div>

            {/* Mobile Arena Tabs: Live, Scorecard, Commentary, Stats */}
            <nav
              aria-label="Match sections"
              className="sticky top-14 z-20 mt-3 grid grid-cols-4 border-y border-[#29333E] bg-[#080A0D] lg:hidden"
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
                  className={`relative flex flex-col items-center justify-center gap-0.5 px-1 py-2 text-[9px] font-bold tracking-wide uppercase transition-colors sm:flex-row sm:gap-1.5 sm:py-2.5 sm:text-[11px] sm:tracking-wider ${
                    mobileArenaTab === id ? "text-[#FF7438]" : "text-[#929BA7]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">{label}</span>
                  {mobileArenaTab === id && (
                    <motion.span
                      layoutId="mobile-arena-tab"
                      transition={SNAPPY_SPRING}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-[#FF7438]"
                    />
                  )}
                </button>
              ))}
            </nav>

            <main id="main-content" className="mx-auto max-w-[1600px] px-3 py-3 md:px-5 md:py-4">
              {/* Mobile + Tablet (< 1024px) */}
              <div className="space-y-3 lg:hidden">
                {mobileArenaTab === "live" && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="space-y-3">
                      <OverCircularStrip
                        scorecard={scorecard}
                        lastLiveSeq={live.lastLiveSeq}
                        onOpenBall={setSelectedBall}
                        onReplayOver={(overNum, overBalls) =>
                          setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                        }
                      />
                      <PulseLine
                        balls={activeInningsBalls}
                        selectedSeq={highlightSeq}
                        winProbSide={
                          liveWinProb
                            ? {
                                battingShort,
                                battingPct: liveWinProb.battingPct,
                                bowlingShort,
                                bowlingPct: liveWinProb.bowlingPct,
                              }
                            : undefined
                        }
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
                        lastLiveSeq={live.lastLiveSeq}
                        onRequireAuth={() => setAuthOpen(true)}
                        onOpenBall={setSelectedBall}
                        onReplayOver={(overNum, overBalls) =>
                          setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                        }
                      />
                    </div>
                    <div className="space-y-3">
                      <FanPulseRingCard
                        fanCount={live.fanCount}
                        analytics={analyticsQuery.data}
                        reactions={reactions}
                        chatCount={chatMessages.length}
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

              {/* Desktop Reference Broadcast Grid (>= 1024px) */}
              <div className="hidden lg:grid lg:grid-cols-12 lg:gap-4">
                {/* Main Stage: Hero Scoreboard -> Over/Momentum Dual Strip -> Orange-Pill Sub-Tab Deck */}
                <div className="min-w-0 space-y-3.5 lg:col-span-8 xl:col-span-9">
                  <Scoreboard
                    match={match}
                    scorecard={scorecard}
                    fanCount={live.fanCount}
                    status={live.status}
                    burst={prefs.animations === false ? null : live.burst}
                    onBurstDone={live.clearBurst}
                    onOpenBall={setSelectedBall}
                    onSelectPlayer={setSelectedPlayer}
                  />

                  {/* Dual Broadcast Strip: Circular Over Balls | Pulse Momentum + Win Prob */}
                  <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                    <div className="xl:col-span-5">
                      <OverCircularStrip
                        scorecard={scorecard}
                        lastLiveSeq={live.lastLiveSeq}
                        onOpenBall={setSelectedBall}
                        onReplayOver={(overNum, overBalls) =>
                          setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                        }
                      />
                    </div>
                    <div className="xl:col-span-7">
                      <PulseLine
                        balls={activeInningsBalls}
                        selectedSeq={highlightSeq}
                        winProbSide={
                          liveWinProb
                            ? {
                                battingShort,
                                battingPct: liveWinProb.battingPct,
                                bowlingShort,
                                bowlingPct: liveWinProb.bowlingPct,
                              }
                            : undefined
                        }
                        onSelectBall={(b) => {
                          setHighlightSeq(b.seq);
                          setSelectedBall(b);
                        }}
                      />
                    </div>
                  </div>

                  {/* Orange-Pill Central Sub-Tab Deck */}
                  <div
                    className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#29333E] bg-[#10141A] p-1.5"
                    role="tablist"
                    aria-label="Live Arena panels"
                  >
                    {(
                      [
                        { id: "scorecard", label: "Full Scorecard", icon: ClipboardList },
                        { id: "ballvision", label: "BallVision", icon: Activity },
                        { id: "moments", label: "Match Moments", icon: Sparkles },
                        { id: "faceoff", label: "Player Face-Off", icon: Users },
                        { id: "analysis", label: "Analysis", icon: BarChart2 },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={centerTab === id}
                        onClick={() => setCenterTab(id)}
                        className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors active:scale-[0.97] ${
                          centerTab === id
                            ? "text-[#080A0D]"
                            : "text-[#929BA7] hover:bg-[#1D252E] hover:text-[#F5F7FA]"
                        }`}
                      >
                        {centerTab === id && (
                          <motion.span
                            layoutId="desktop-center-tab"
                            transition={SNAPPY_SPRING}
                            aria-hidden="true"
                            className="absolute inset-0 rounded-lg bg-[#FF7438]"
                          />
                        )}
                        <Icon className="relative h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="relative">{label}</span>
                      </button>
                    ))}
                  </div>

                  {centerTab === "scorecard" && (
                    <FullScorecard
                      match={match}
                      scorecard={scorecard}
                      onSelectPlayer={setSelectedPlayer}
                      onOpenSeq={handleOpenSeq}
                      layout="split"
                    />
                  )}
                  {centerTab === "ballvision" && (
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
                  )}
                  {centerTab === "moments" && (
                    <MatchMomentsPanel moments={moments} onOpenSeq={handleOpenSeq} />
                  )}
                  {centerTab === "faceoff" && (
                    <Suspense fallback={<PanelSkeleton height="h-56" />}>
                      <PlayerFaceOffPanel balls={live.balls} scorecard={scorecard} />
                    </Suspense>
                  )}
                  {centerTab === "analysis" && (
                    <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                      <div className="space-y-3 xl:col-span-6">
                        <OverCapsule
                          match={match}
                          scorecard={scorecard}
                          user={auth.user}
                          token={auth.token}
                          lastLiveSeq={live.lastLiveSeq}
                          onRequireAuth={() => setAuthOpen(true)}
                          onOpenBall={setSelectedBall}
                          onReplayOver={(overNum, overBalls) =>
                            setReplay({ title: `Over ${overNum} Replay`, balls: overBalls })
                          }
                        />
                        {auth.user?.role === "admin" && auth.token && (
                          <AdminBar matchId={match.id} token={auth.token} />
                        )}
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
                        <StadiumPulseCard
                          fanCount={live.fanCount}
                          analytics={analyticsQuery.data}
                          reactions={reactions}
                        />
                        <SummaryCard
                          summaries={summariesQuery.data?.summaries ?? []}
                          onOpenSeq={handleOpenSeq}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Broadcast Rail: Tabbed Card (Squad/Chat/Ranks/Ask) + Fan Pulse Ring + PredictX Challenge */}
                <div className="min-w-0 space-y-3.5 lg:col-span-4 xl:col-span-3">
                  <div className="overflow-hidden rounded-xl border border-[#29333E] bg-[#151B22]">
                    <div className="grid grid-cols-4 border-b border-[#29333E] bg-[#10141A]">
                      {(
                        [
                          { id: "squad", label: "Squad" },
                          { id: "chat", label: "Chat" },
                          { id: "ranks", label: "Ranks" },
                          { id: "ask", label: "Ask" },
                        ] as const
                      ).map(({ id, label }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setRightTab(id)}
                          className={`relative py-2.5 text-[11px] font-bold transition-colors ${
                            rightTab === id
                              ? "text-[#F5F7FA]"
                              : "text-[#929BA7] hover:text-[#F5F7FA]"
                          }`}
                        >
                          {label}
                          {rightTab === id && (
                            <motion.span
                              layoutId="desktop-right-tab"
                              transition={SNAPPY_SPRING}
                              aria-hidden="true"
                              className="absolute inset-x-0 bottom-0 h-0.5 bg-[#FF7438]"
                            />
                          )}
                        </button>
                      ))}
                    </div>

                    <div className={rightTab === "squad" ? "p-3" : ""}>
                      {rightTab === "squad" && (
                        <SquadPreviewCard
                          match={match}
                          balls={live.balls}
                          scorecard={scorecard}
                          onSelectPlayer={setSelectedPlayer}
                          onViewAll={() => navigate("squads")}
                        />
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
                    </div>
                  </div>

                  <FanPulseRingCard
                    fanCount={live.fanCount}
                    analytics={analyticsQuery.data}
                    reactions={reactions}
                    chatCount={chatMessages.length}
                  />

                  <PredictXChallengeCard
                    onMakePrediction={() => navigate("predictx")}
                  />
                </div>
              </div>
            </main>

            <BottomBroadcastStrip
              match={match}
              scorecard={scorecard}
              lastLiveSeq={live.lastLiveSeq}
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
            className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[9px] font-semibold uppercase transition-colors active:scale-95 sm:text-[10px] ${
              route === id ? "text-[#C5F45B]" : "text-[#929BA7]"
            }`}
          >
            {route === id && (
              <motion.span
                layoutId="mobile-nav-indicator"
                transition={SNAPPY_SPRING}
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#C5F45B]"
              />
            )}
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </nav>

      {/* Mobile More Drawer */}
      <AnimatePresence>
      {moreOpen && (
        <motion.div
          key="more-drawer-overlay"
          variants={modalOverlayVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 z-50 flex items-end bg-black/75 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More destinations"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <motion.div
            variants={drawerBottomVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="w-full border-t border-[#2A323B] bg-[#11151A] p-4"
          >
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
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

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
      <AnimatePresence>
        {replay && (
          <Suspense key="replay-modal" fallback={null}>
            <OverReplayModal
              title={replay.title}
              balls={replay.balls}
              onClose={() => setReplay(null)}
            />
          </Suspense>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {searchOpen && (
          <Suspense key="search-modal" fallback={null}>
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
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
