import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  MessageSquare,
  Trophy,
  Sparkles,
  LogOut,
  User,
  AlertTriangle,
  WifiOff,
  RotateCcw,
} from "lucide-react";
import {
  DEMO_MATCH_ID,
  reduce,
  type BallRecord,
  type PublicUser,
} from "@krikbuzz/shared";
import { api, type ChatMessageItem } from "./api/client";
import { AdminBar } from "./components/AdminBar";
import { AskPanel } from "./components/AskPanel";
import { AuthDrawer } from "./components/AuthDrawer";
import { BallDetailSheet } from "./components/BallDetailSheet";
import { BallTimeline } from "./components/BallTimeline";
import { FanChatPanel } from "./components/FanChatPanel";
import { LeaderboardPanel } from "./components/LeaderboardPanel";
import { OverCapsule } from "./components/OverCapsule";
import { OverReplayModal } from "./components/OverReplayModal";
import { PulseLine } from "./components/PulseLine";
import { Scoreboard } from "./components/Scoreboard";
import { SummaryCard } from "./components/SummaryCard";
import { useLiveMatch } from "./hooks/useLiveMatch";
import {
  clearStoredAuth,
  loadStoredAuth,
  saveStoredAuth,
} from "./utils/authStorage";

type MobileTab = "balls" | "chat" | "ranks" | "ask";
type DesktopRightTab = "chat" | "ranks" | "ask";

export function App() {
  const queryClient = useQueryClient();
  const [auth, setAuth] = useState<{ token: string | null; user: PublicUser | null }>(() =>
    loadStoredAuth()
  );
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("balls");
  const [rightTab, setRightTab] = useState<DesktopRightTab>("chat");
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [selectedBall, setSelectedBall] = useState<BallRecord | null>(null);
  const [highlightSeq, setHighlightSeq] = useState<number | null>(null);
  const [replay, setReplay] = useState<{ title: string; balls: BallRecord[] } | null>(null);

  // Verify stored token against DB on mount.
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

  const match =
    matchesQuery.data?.matches.find((m) => m.id === DEMO_MATCH_ID) ??
    matchesQuery.data?.matches[0] ??
    null;
  const matchId = match?.id ?? DEMO_MATCH_ID;

  // Capture cold-load cursor at the start of the current cycle so the first REST/WS load
  // skips earlier completed cycles while keeping every row and the API contract unchanged.
  const initialSinceRef = useRef<number | null>(null);
  if (match && initialSinceRef.current === null) {
    initialSinceRef.current =
      match.cycleStartSeq && match.cycleStartSeq > 0
        ? match.cycleStartSeq - 1
        : 0;
  }
  const initialSince = initialSinceRef.current ?? 0;

  const ballsQuery = useQuery({
    queryKey: ["balls-initial", matchId],
    queryFn: () => api.getBallsSince(matchId, initialSince),
    enabled: Boolean(match),
  });

  const chatQuery = useQuery({
    queryKey: ["chat", matchId],
    queryFn: () => api.getChat(matchId, 50),
    enabled: Boolean(match),
  });

  useEffect(() => {
    if (chatQuery.data?.messages) {
      setChatMessages(chatQuery.data.messages);
    }
  }, [chatQuery.data]);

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
    }
  }, [queryClient, matchId, auth.user]);

  const live = useLiveMatch({
    matchId,
    initialBalls: ballsQuery.data?.balls ?? [],
    initialSince,
    connectEnabled: Boolean(match) && (ballsQuery.isFetched || ballsQuery.isError),
    onChat: appendChatUnique,
    onPredictionScored: handlePredictionScored,
  });

  // Single shared reduce(balls) scorecard computation — identical to server.
  const scorecard = useMemo(() => reduce(live.balls), [live.balls]);
  const activeInningsBalls = useMemo(
    () =>
      live.balls.filter(
        (b) =>
          b.cycle === scorecard.cycle && b.innings === scorecard.currentInnings
      ),
    [live.balls, scorecard.cycle, scorecard.currentInnings]
  );

  const handleOpenSeq = useCallback(
    (seq: number) => {
      const found = live.balls.find((b) => b.seq === seq) ?? null;
      if (!found) return;
      setHighlightSeq(seq);
      setSelectedBall(found);
      setMobileTab("balls");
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
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#090B0E] text-[#F5F7FA]">
      {/* Accessible screen-reader live announcements */}
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {live.announcement?.politeness === "assertive" ? live.announcement.text : ""}
      </div>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {live.announcement?.politeness === "polite" ? live.announcement.text : ""}
      </div>

      {/* Top brand bar */}
      <header className="sticky top-0 z-30 border-b border-[#272E37] bg-[#090B0E]">
        <div className="mx-auto flex h-12 max-w-[1440px] items-center justify-between gap-2 px-3 md:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-block h-5 w-1 bg-[#C5F45B]" aria-hidden="true" />
            <div className="min-w-0 leading-none">
              <span className="block font-display text-xl font-extrabold tracking-wider text-[#F5F7FA] uppercase">
                KRIKBUZZ <span className="text-[#C5F45B]">LIVE</span>
              </span>
              <span className="hidden text-[9px] tracking-widest text-[#929BA7] uppercase sm:block">
                Every Ball. Every Moment. Every Fan.
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {auth.user ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden items-center gap-1 border border-[#272E37] bg-[#11151A] px-2 py-1 text-[11px] font-medium text-[#F5F7FA] sm:inline-flex">
                  <User className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
                  <span className="max-w-[110px] truncate">{auth.user.name}</span>
                  {auth.user.role === "admin" && (
                    <span className="ml-1 text-[9px] font-bold text-[#FF7438] uppercase">
                      ADMIN
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 border border-[#272E37] bg-[#11151A] px-2.5 py-1 text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase hover:border-[#FF7438] hover:text-[#F5F7FA]"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="border border-[#C5F45B] bg-[#C5F45B] px-3 py-1 text-[11px] font-bold tracking-wider text-[#090B0E] uppercase hover:opacity-90"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline banner */}
      {live.status === "offline" && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 border-b border-[#FF7438] bg-[#FF7438]/15 px-3 py-1.5 text-xs font-medium text-[#FF7438]"
        >
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Offline — showing last known scorecard
          {live.lastUpdatedAt
            ? ` (updated ${new Date(live.lastUpdatedAt).toLocaleTimeString()})`
            : ""}
        </div>
      )}

      {/* Catch-up Replay banner */}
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
              className="border border-[#272E37] px-2.5 py-1 text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase hover:text-[#F5F7FA]"
            >
              Jump to Live
            </button>
          </div>
        </div>
      )}

      {/* Loading / Error states */}
      {matchesQuery.isLoading ? (
        <main className="mx-auto max-w-[1440px] space-y-3 p-4">
          <div className="h-32 animate-pulse border border-[#272E37] bg-[#11151A]" />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="h-64 animate-pulse border border-[#272E37] bg-[#171C22]" />
            <div className="h-64 animate-pulse border border-[#272E37] bg-[#171C22]" />
            <div className="h-64 animate-pulse border border-[#272E37] bg-[#171C22]" />
          </div>
        </main>
      ) : matchesQuery.isError || !match ? (
        <main className="mx-auto max-w-lg p-6 text-center">
          <div className="border border-[#FF7438] bg-[#171C22] p-6">
            <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-[#FF7438]" />
            <h1 className="font-display text-2xl font-bold uppercase text-[#F5F7FA]">
              Match Feed Unavailable
            </h1>
            <p className="mt-1 text-xs text-[#929BA7]">
              Could not reach the KRIKBUZZ LIVE API. Check that the server is running and retry.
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
      ) : (
        <>
          <Scoreboard
            match={match}
            scorecard={scorecard}
            fanCount={live.fanCount}
            status={live.status}
            burst={live.burst}
            onBurstDone={live.clearBurst}
            onOpenBall={setSelectedBall}
          />

          {/* Mobile sticky tab bar */}
          <nav
            aria-label="Match sections"
            className="sticky top-12 z-20 grid grid-cols-4 border-b border-[#272E37] bg-[#090B0E] lg:hidden"
          >
            {(
              [
                { id: "balls", label: "Balls", icon: Activity },
                { id: "chat", label: "Chat", icon: MessageSquare },
                { id: "ranks", label: "Ranks", icon: Trophy },
                { id: "ask", label: "Ask", icon: Sparkles },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = mobileTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobileTab(id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-[11px] font-bold tracking-wider uppercase ${
                    active
                      ? "border-[#C5F45B] text-[#C5F45B]"
                      : "border-transparent text-[#929BA7]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Main responsive grid: 1-col mobile, 2/3-col desktop */}
          <main className="mx-auto max-w-[1440px] px-3 py-3 md:px-5 md:py-4">
            {/* Mobile view */}
            <div className="space-y-3 lg:hidden">
              {mobileTab === "balls" && (
                <>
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
                </>
              )}

              {mobileTab === "chat" && (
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

              {mobileTab === "ranks" && (
                <LeaderboardPanel
                  entries={leaderboardQuery.data?.leaderboard ?? []}
                  loading={leaderboardQuery.isLoading}
                  user={auth.user}
                />
              )}

              {mobileTab === "ask" && (
                <AskPanel matchId={match.id} onOpenSeq={handleOpenSeq} />
              )}
            </div>

            {/* Desktop 3-column broadcast layout */}
            <div className="hidden lg:grid lg:grid-cols-12 lg:gap-4">
              {/* Left telemetry rail */}
              <div className="space-y-3 lg:col-span-4 xl:col-span-4">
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
                {auth.user?.role === "admin" && auth.token && (
                  <AdminBar matchId={match.id} token={auth.token} />
                )}
                <SummaryCard
                  summaries={summariesQuery.data?.summaries ?? []}
                  onOpenSeq={handleOpenSeq}
                />
              </div>

              {/* Center ball-by-ball timeline */}
              <div className="lg:col-span-4 xl:col-span-5">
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
              </div>

              {/* Right fan rail */}
              <div className="space-y-3 lg:col-span-4 xl:col-span-3">
                <div className="grid grid-cols-3 border border-[#272E37] bg-[#11151A]">
                  {(
                    [
                      { id: "chat", label: "Chat", icon: MessageSquare },
                      { id: "ranks", label: "Ranks", icon: Trophy },
                      { id: "ask", label: "Ask", icon: Sparkles },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = rightTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRightTab(id)}
                        className={`flex items-center justify-center gap-1 border-b-2 py-2 text-[11px] font-bold tracking-wider uppercase ${
                          active
                            ? "border-[#C5F45B] bg-[#171C22] text-[#C5F45B]"
                            : "border-transparent text-[#929BA7] hover:text-[#F5F7FA]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {label}
                      </button>
                    );
                  })}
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
                  <AskPanel matchId={match.id} onOpenSeq={handleOpenSeq} />
                )}
              </div>
            </div>
          </main>
        </>
      )}

      <AuthDrawer
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthSuccess}
      />

      <BallDetailSheet
        ball={selectedBall}
        onClose={() => setSelectedBall(null)}
      />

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
