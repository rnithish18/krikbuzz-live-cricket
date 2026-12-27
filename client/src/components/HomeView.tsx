import { ArrowRight, Radio, Trophy, Sparkles, Flame, MessageSquare, Clock } from "lucide-react";
import type { BallRecord, MatchMoment, MatchScorecard, MatchSummary, PublicUser } from "@krikbuzz/shared";
import type {
  AnalyticsApiResponse,
  ChatMessageItem,
  HistoryCycleItem,
  LeaderboardEntry,
  PollItem,
} from "../api/client";
import { FanAvatar, SectionHeader, TeamLogo } from "./DesignPrimitives";

export type AppRoute =
  | "home"
  | "live"
  | "predictx"
  | "fanzone"
  | "cricketiq"
  | "leaderboard"
  | "squads"
  | "history"
  | "profile"
  | "settings"
  | "admin";

export function HomeView({
  match,
  scorecard,
  fanCount,
  analytics,
  history,
  moments,
  leaderboard,
  chatMessages,
  polls,
  user,
  onNavigate,
  onOpenSeq,
}: {
  match: MatchSummary;
  scorecard: MatchScorecard;
  fanCount: number;
  analytics?: AnalyticsApiResponse;
  history: HistoryCycleItem[];
  moments: MatchMoment[];
  leaderboard: LeaderboardEntry[];
  chatMessages: ChatMessageItem[];
  polls: PollItem[];
  user: PublicUser | null;
  onNavigate: (route: AppRoute) => void;
  onOpenSeq: (seq: number) => void;
  lastBall?: BallRecord | null;
}) {
  const battingShort = match.battingTeam === match.teamA ? match.teamAShort : match.teamBShort;
  const bowlingShort = match.bowlingTeam === match.teamA ? match.teamAShort : match.teamBShort;
  const myRank = user ? leaderboard.find((e) => e.userId === user.id) : null;

  return (
    <div className="space-y-6">
      {/* Editorial Hero */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col justify-between border border-[#2A323B] bg-[#11151A] p-5 lg:col-span-7 lg:p-7">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-wider uppercase">
              <span className="inline-flex items-center gap-1.5 border border-[#C5F45B]/60 bg-[#C5F45B]/10 px-2 py-0.5 text-[#C5F45B]">
                <Radio className="h-3 w-3" aria-hidden="true" />
                Live Simulated Feed
              </span>
              <span className="border border-[#2A323B] bg-[#171C22] px-2 py-0.5 text-[#929BA7]">
                {match.tournament}
              </span>
              <span className="tabular-nums text-[#929BA7]">{fanCount} online</span>
            </div>

            <h1 className="font-heading text-3xl leading-[1.05] font-bold text-[#F5F7FA] sm:text-4xl lg:text-5xl">
              Every Ball. Every Moment.{" "}
              <span className="text-[#C5F45B]">Every Fan.</span>
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#929BA7]">
              Real-time ball-by-ball cricket match centre with replay-safe WebSockets,
              over predictions, live fan polls, moderated stadium chat, and database-grounded
              CricketIQ intelligence.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate("live")}
              className="inline-flex items-center gap-1.5 border border-[#C5F45B] bg-[#C5F45B] px-4 py-2.5 text-xs font-bold tracking-wider text-[#090B0E] uppercase hover:opacity-90"
            >
              Enter Live Arena
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("predictx")}
              className="inline-flex items-center gap-1.5 border border-[#2A323B] bg-[#171C22] px-4 py-2.5 text-xs font-bold tracking-wider text-[#F5F7FA] uppercase hover:border-[#C5F45B] hover:text-[#C5F45B]"
            >
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              Play PredictX
            </button>
            <button
              type="button"
              onClick={() => onNavigate("cricketiq")}
              className="inline-flex items-center gap-1.5 border border-[#2A323B] bg-[#171C22] px-4 py-2.5 text-xs font-bold tracking-wider text-[#F5F7FA] uppercase hover:border-[#C5F45B] hover:text-[#C5F45B]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Ask CricketIQ
            </button>
          </div>
        </div>

        {/* Featured Live Match Card */}
        <div className="flex flex-col justify-between border border-[#2A323B] bg-[#171C22] p-5 lg:col-span-5">
          <div>
            <div className="mb-4 flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase">
              <span>Featured Match · Cycle {scorecard.cycle}</span>
              <span className="border border-[#2A323B] bg-[#11151A] px-1.5 py-0.5 text-[#F5F7FA]">
                SIMULATED
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <TeamLogo short={battingShort} accent="lime" size="lg" />
                <div>
                  <p className="font-heading text-base font-bold text-[#F5F7FA]">{match.battingTeam}</p>
                  <p className="text-[11px] text-[#C5F45B] uppercase">Batting · Inn {scorecard.currentInnings}</p>
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="font-display text-4xl leading-none font-extrabold text-[#F5F7FA] sm:text-5xl">
                  {scorecard.totalRuns}/{scorecard.wickets}
                </div>
                <div className="mt-0.5 text-xs text-[#929BA7]">
                  {scorecard.oversDisplay} ov · CRR {scorecard.runRate.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="my-4 flex items-center gap-2.5 border-y border-[#2A323B] py-3">
              <TeamLogo short={bowlingShort} accent="orange" size="sm" />
              <span className="text-xs font-medium text-[#929BA7]">
                vs <strong className="text-[#F5F7FA]">{match.bowlingTeam}</strong>
              </span>
              {scorecard.target !== null && (
                <span className="ml-auto text-xs font-semibold tabular-nums text-[#C5F45B]">
                  Target {scorecard.target}
                </span>
              )}
            </div>

            {analytics && (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-[11px] text-[#929BA7]">
                  <span>Win Prob Est ({battingShort})</span>
                  <span className="font-semibold tabular-nums text-[#C5F45B]">
                    {analytics.winProbability.battingPct}%
                  </span>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden bg-[#202730]">
                  <div className="bg-[#C5F45B]" style={{ width: `${analytics.winProbability.battingPct}%` }} />
                  <div className="bg-[#FF7438]" style={{ width: `${analytics.winProbability.bowlingPct}%` }} />
                </div>
                <p className="text-[10px] text-[#65707D]">
                  Momentum: {analytics.momentum.label} ({analytics.momentum.index > 0 ? `+${analytics.momentum.index}` : analytics.momentum.index}) · Estimate only
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#2A323B] pt-3 text-center tabular-nums">
            <div>
              <span className="block text-[10px] text-[#65707D] uppercase">Fans</span>
              <span className="font-display text-xl font-bold text-[#F5F7FA]">{fanCount}</span>
            </div>
            <div>
              <span className="block text-[10px] text-[#65707D] uppercase">Cycle Picks</span>
              <span className="font-display text-xl font-bold text-[#C5F45B]">
                {analytics?.participation.cyclePredictions ?? 0}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#65707D] uppercase">My Rank</span>
              <span className="font-display text-xl font-bold text-[#F5F7FA]">
                {myRank ? `#${myRank.rank}` : "—"}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Varied Editorial Discovery Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Recent Highlights / Moments */}
        <div className="space-y-3 lg:col-span-5">
          <SectionHeader
            eyebrow="Current Cycle"
            title="Live Highlights"
            right={
              <button
                type="button"
                onClick={() => onNavigate("live")}
                className="text-[11px] font-semibold text-[#C5F45B] uppercase hover:underline"
              >
                Open Arena
              </button>
            }
          />
          <div className="divide-y divide-[#2A323B] border border-[#2A323B] bg-[#171C22]">
            {moments.slice(0, 5).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onNavigate("live");
                  onOpenSeq(m.seq);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-[#202730]"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#F5F7FA]">{m.title}</p>
                  <p className="truncate text-[11px] text-[#929BA7]">{m.detail}</p>
                </div>
                <span className="shrink-0 font-display text-sm tabular-nums text-[#C5F45B]">
                  #{m.seq}
                </span>
              </button>
            ))}
            {moments.length === 0 && (
              <p className="p-4 text-xs text-[#929BA7]">Highlights will populate as balls arrive.</p>
            )}
          </div>
        </div>

        {/* Trending FanZone + Poll */}
        <div className="space-y-3 lg:col-span-4">
          <SectionHeader
            eyebrow="FanZone"
            title="Trending Discussion"
            right={
              <button
                type="button"
                onClick={() => onNavigate("fanzone")}
                className="text-[11px] font-semibold text-[#C5F45B] uppercase hover:underline"
              >
                Join Chat
              </button>
            }
          />
          <div className="border border-[#2A323B] bg-[#171C22] p-3">
            {polls[0] ? (
              <div className="mb-3 border-b border-[#2A323B] pb-3">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#FF7438] uppercase">
                  <Flame className="h-3 w-3" aria-hidden="true" />
                  Active Poll · {polls[0].totalVotes} votes
                </span>
                <p className="mt-1 text-xs font-semibold text-[#F5F7FA]">{polls[0].question}</p>
                <button
                  type="button"
                  onClick={() => onNavigate("fanzone")}
                  className="mt-2 border border-[#2A323B] bg-[#11151A] px-2.5 py-1 text-[10px] font-bold text-[#C5F45B] uppercase hover:border-[#C5F45B]"
                >
                  Vote Now
                </button>
              </div>
            ) : null}

            <div className="space-y-2">
              {chatMessages.slice(-3).map((msg) => (
                <div key={msg.id} className="flex items-start gap-2">
                  <FanAvatar name={msg.userName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-[#F5F7FA]">{msg.userName}</p>
                    <p className="truncate text-xs text-[#929BA7]">{msg.text}</p>
                  </div>
                </div>
              ))}
              {chatMessages.length === 0 && (
                <p className="flex items-center gap-1.5 text-xs text-[#929BA7]">
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  No messages yet — start the conversation in FanZone.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Top PredictX Leaders */}
        <div className="space-y-3 lg:col-span-3">
          <SectionHeader
            eyebrow="PredictX"
            title="Top Predictors"
            right={
              <button
                type="button"
                onClick={() => onNavigate("leaderboard")}
                className="text-[11px] font-semibold text-[#C5F45B] uppercase hover:underline"
              >
                All
              </button>
            }
          />
          <div className="divide-y divide-[#2A323B] border border-[#2A323B] bg-[#171C22]">
            {leaderboard.slice(0, 4).map((e) => (
              <div key={e.userId} className="flex items-center justify-between gap-2 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`font-display text-lg font-extrabold tabular-nums ${
                      e.rank === 1 ? "text-[#C5F45B]" : "text-[#929BA7]"
                    }`}
                  >
                    #{e.rank}
                  </span>
                  <span className="truncate text-xs font-semibold text-[#F5F7FA]">{e.name}</span>
                </div>
                <span className="shrink-0 font-display text-base font-bold tabular-nums text-[#C5F45B]">
                  {e.totalPoints} pts
                </span>
              </div>
            ))}
            {leaderboard.length === 0 && (
              <p className="p-4 text-xs text-[#929BA7]">No scored predictions yet.</p>
            )}
          </div>
        </div>
      </section>

      {/* Real Completed Match Results (Simulated Cycles from PostgreSQL — zero fake fixtures!) */}
      <section className="space-y-3">
        <SectionHeader
          eyebrow="Persisted Archive"
          title="Recent Completed Simulated Cycles"
          right={
            <button
              type="button"
              onClick={() => onNavigate("history")}
              className="text-[11px] font-semibold text-[#C5F45B] uppercase hover:underline"
            >
              Full History
            </button>
          }
        />
        {history.length === 0 ? (
          <div className="border border-[#2A323B] bg-[#171C22] p-5 text-xs text-[#929BA7]">
            No completed cycles recorded yet. Once Cycle {scorecard.cycle} finishes, its verified scorecard and AI summary appear here automatically.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {history.slice(0, 3).map((h) => (
              <button
                key={h.cycle}
                type="button"
                onClick={() => onNavigate("history")}
                className="border border-[#2A323B] bg-[#171C22] p-3.5 text-left transition-colors hover:border-[#C5F45B]"
              >
                <div className="mb-2 flex items-center justify-between text-[10px] font-semibold text-[#929BA7] uppercase">
                  <span>Cycle {h.cycle} · Simulated</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {h.ballsCount} balls
                  </span>
                </div>
                <div className="space-y-1 text-xs tabular-nums">
                  {h.innings.map((inn) => (
                    <div key={inn.innings} className="flex justify-between">
                      <span className="text-[#929BA7]">{inn.team}</span>
                      <span className="font-bold text-[#F5F7FA]">
                        {inn.runs}/{inn.wickets} ({inn.oversDisplay})
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 border-t border-[#2A323B] pt-2 text-[11px] font-semibold text-[#C5F45B]">
                  {h.resultText}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
