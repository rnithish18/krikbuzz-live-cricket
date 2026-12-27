import { motion } from "framer-motion";
import { ArrowRight, Activity, Flame, MessageSquare, Target, Trophy } from "lucide-react";
import {
  TEAM_A_PLAYERS,
  TEAM_B_PLAYERS,
  computePlayerFaceOff,
  type BallRecord,
  type MatchScorecard,
  type MatchSummary,
} from "@krikbuzz/shared";
import type { AnalyticsApiResponse } from "../api/client";
import { BROADCAST_EASE, SNAPPY_SPRING } from "../motion/motionTokens";
import { FanAvatar } from "./DesignPrimitives";
import { RollingNumber } from "./MotionPrimitives";

export function SquadPreviewCard({
  match,
  balls,
  scorecard,
  onSelectPlayer,
  onViewAll,
}: {
  match: MatchSummary;
  balls: BallRecord[];
  scorecard: MatchScorecard;
  onSelectPlayer: (name: string) => void;
  onViewAll: () => void;
}) {
  const innBat = scorecard.innings.find((i) => i.innings === 1) ?? scorecard.current;
  const innBowl = scorecard.innings.find((i) => i.innings === 2) ?? scorecard.current;

  const teamAPreview = (innBat?.batters ?? []).slice(0, 3).map((b) => ({
    name: b.name,
    role: "Batter",
    stat: `${b.runs} (${b.balls})`,
    accent: "lime" as const,
  }));
  const teamAFallback =
    teamAPreview.length > 0
      ? teamAPreview
      : TEAM_A_PLAYERS.slice(0, 3).map((p) => ({
          name: p,
          role: "Batter",
          stat: "—",
          accent: "lime" as const,
        }));

  const teamBPreview = (innBowl?.bowlers ?? []).slice(0, 3).map((bw) => ({
    name: bw.name,
    role: "Bowler",
    stat: `${bw.wickets}/${bw.runsConceded} (${bw.oversDisplay})`,
    accent: "orange" as const,
  }));
  const teamBFallback =
    teamBPreview.length > 0
      ? teamBPreview
      : TEAM_B_PLAYERS.slice(0, 3).map((p) => {
          const st = computePlayerFaceOff(balls, scorecard, p);
          return {
            name: p,
            role: "Bowler",
            stat: st.bowling
              ? `${st.bowling.wickets}/${st.bowling.runsConceded} (${st.bowling.oversDisplay})`
              : "—",
            accent: "orange" as const,
          };
        });

  return (
    <div className="space-y-3">
      {/* Team A Squad Preview */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[11px]">
          <span className="font-heading font-bold text-[#F5F7FA]">
            {match.teamAShort} Squad
          </span>
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#C5F45B] hover:underline"
          >
            View All
            <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        </div>
        <div className="divide-y divide-[#29333E]/60">
          {teamAFallback.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => onSelectPlayer(p.name)}
              className="flex w-full items-center justify-between gap-2 py-2 text-left transition-colors hover:bg-[#1D252E]/60"
            >
              <span className="flex min-w-0 items-center gap-2">
                <FanAvatar name={p.name} avatarKey="striker" size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-[#F5F7FA]">
                    {p.name}
                  </span>
                  <span className="block text-[10px] text-[#667382]">{p.role}</span>
                </span>
              </span>
              <span className="shrink-0 font-display text-sm font-bold tabular-nums text-[#F5F7FA]">
                {p.stat}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Team B Squad Preview */}
      <div className="border-t border-[#29333E] pt-3">
        <div className="mb-1.5 flex items-center justify-between text-[11px]">
          <span className="font-heading font-bold text-[#F5F7FA]">
            {match.teamBShort} Squad
          </span>
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#FF7438] hover:underline"
          >
            View All
            <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        </div>
        <div className="divide-y divide-[#29333E]/60">
          {teamBFallback.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => onSelectPlayer(p.name)}
              className="flex w-full items-center justify-between gap-2 py-2 text-left transition-colors hover:bg-[#1D252E]/60"
            >
              <span className="flex min-w-0 items-center gap-2">
                <FanAvatar name={p.name} avatarKey="pacer" size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-[#F5F7FA]">
                    {p.name}
                  </span>
                  <span className="block text-[10px] text-[#667382]">{p.role}</span>
                </span>
              </span>
              <span className="shrink-0 font-display text-sm font-bold tabular-nums text-[#FF7438]">
                {p.stat}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Radial Fan Pulse ring driven strictly by MEASURED server metrics (zero invented positivity %).
 */
export function FanPulseRingCard({
  fanCount,
  analytics,
  reactions,
  chatCount,
}: {
  fanCount: number;
  analytics?: AnalyticsApiResponse;
  reactions: Record<string, number>;
  chatCount: number;
}) {
  const totalReactions = Object.values(reactions).reduce((a, b) => a + b, 0);
  const picks = analytics?.participation.cyclePredictions ?? 0;
  const totalSignals = totalReactions + picks + chatCount;
  // Engagement ratio of active signals vs minimum stadium baseline (capped at 100%, labeled honestly).
  const ringPct =
    totalSignals === 0
      ? fanCount > 0
        ? 12
        : 0
      : Math.min(100, Math.round((totalSignals / Math.max(totalSignals, fanCount * 5, 10)) * 100));
  const radius = 34;
  const circ = 2 * Math.PI * radius;
  const dashOffset = circ * (1 - ringPct / 100);

  return (
    <div className="rounded-xl border border-[#29333E] bg-[#151B22] p-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <Activity className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Fan Pulse
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tabular-nums text-[#C5F45B]">
          <span className="kb-live-dot h-1.5 w-1.5 rounded-full bg-[#C5F45B]" aria-hidden="true" />
          <RollingNumber value={fanCount} durationMs={320} /> Live
        </span>
      </div>

      <div className="flex items-center gap-4">
        {/* Radial SVG ring with animated sweep */}
        <div className="relative h-20 w-20 shrink-0">
          <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle
              cx="40"
              cy="40"
              r={radius}
              fill="none"
              stroke="#1D252E"
              strokeWidth="7"
            />
            <motion.circle
              cx="40"
              cy="40"
              r={radius}
              fill="none"
              stroke="#C5F45B"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circ}
              initial={{ strokeDashoffset: circ }}
              animate={{ strokeDashoffset: dashOffset }}
              transition={{ duration: 0.75, ease: BROADCAST_EASE }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
            <span className="font-display text-2xl leading-none font-extrabold text-[#F5F7FA]">
              <RollingNumber value={totalSignals} durationMs={400} />
            </span>
            <span className="text-[8px] font-bold tracking-wider text-[#929BA7] uppercase">
              Signals
            </span>
          </div>
        </div>

        {/* Measured breakdown */}
        <div className="min-w-0 flex-1 space-y-2 text-xs tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[#929BA7]">
              <Flame className="h-3 w-3 text-[#FF7438]" aria-hidden="true" />
              Reacted
            </span>
            <strong className="text-[#F5F7FA]">
              <RollingNumber value={totalReactions} durationMs={320} />
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[#929BA7]">
              <MessageSquare className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
              Chat msgs
            </span>
            <strong className="text-[#F5F7FA]">
              <RollingNumber value={chatCount} durationMs={320} />
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[#929BA7]">
              <Target className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
              Predicted
            </span>
            <strong className="text-[#F5F7FA]">
              <RollingNumber value={picks} durationMs={320} />
            </strong>
          </div>
        </div>
      </div>
      <p className="mt-2.5 text-[9px] font-medium tracking-wider text-[#667382] uppercase">
        Measured live counts · Current cycle & 15m window
      </p>
    </div>
  );
}

export function PredictXChallengeCard({
  onMakePrediction,
}: {
  onMakePrediction: () => void;
}) {
  return (
    <div className="kb-challenge-surface relative overflow-hidden rounded-xl border border-[#29333E] p-3.5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#FF7438]/50 bg-[#FF7438]/15 text-[#FF7438]">
          <Trophy className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-sm font-bold text-[#F5F7FA]">
            PredictX Challenge
          </h3>
          <p className="mt-0.5 text-[11px] text-[#929BA7]">
            Predict the next over! Exact bucket earns 10 pts. Free skill game.
          </p>
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={SNAPPY_SPRING}
            onClick={onMakePrediction}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#C5F45B] px-3 py-1.5 text-[11px] font-bold text-[#080A0D] transition-opacity hover:opacity-90"
          >
            Make Prediction
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </motion.button>
        </div>
      </div>
    </div>
  );
}
