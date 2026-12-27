import { motion } from "framer-motion";
import { BarChart2 } from "lucide-react";
import {
  OVER_START,
  type BallRecord,
  type MatchScorecard,
  type MatchSummary,
} from "@krikbuzz/shared";
import { SCORE_SPRING } from "../motion/motionTokens";
import { getBallBadge } from "./ballFormat";
import { RollingNumber } from "./MotionPrimitives";

export function BottomBroadcastStrip({
  match,
  scorecard,
  lastLiveSeq = null,
  onOpenBall,
  onSelectPlayer,
}: {
  match: MatchSummary;
  scorecard: MatchScorecard;
  lastLiveSeq?: number | null;
  onOpenBall: (ball: BallRecord) => void;
  onSelectPlayer: (name: string) => void;
}) {
  const inn = scorecard.current;
  const activeBatter = inn?.batters.find((b) => b.name === inn.currentBatter);
  const nonStriker = inn?.batters.find((b) => b.name === inn.currentNonStriker);
  const activeBowler = inn?.bowlers.find((b) => b.name === inn.currentBowler);
  const currentOverNum = inn
    ? inn.ballsInOver === 0 && inn.legalBalls > 0
      ? inn.completedOvers
      : inn.completedOvers + OVER_START
    : OVER_START;
  const overBalls =
    inn?.overs.find((o) => o.over === currentOverNum)?.balls ?? [];

  const battingShort =
    scorecard.currentInnings === 1 ? match.teamAShort : match.teamBShort;

  return (
    <aside
      aria-label="Live broadcast strip"
      className="fixed inset-x-0 bottom-0 z-50 hidden h-11 border-t border-[#29333E] bg-[#080A0D] lg:flex lg:items-center lg:px-5"
    >
      <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-4 text-xs tabular-nums">
        {/* Left: LIVE Pill + Rolling Score */}
        <div className="flex shrink-0 items-center gap-2.5 border-r border-[#29333E] pr-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FF3B30]/20 px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#FF5D53] uppercase">
            <span className="kb-live-dot h-1.5 w-1.5 rounded-full bg-[#FF5D53]" aria-hidden="true" />
            Live
          </span>
          <span className="font-display text-lg font-extrabold tracking-wide text-[#F5F7FA]">
            <span className="text-[#C5F45B]">{battingShort}</span>{" "}
            <RollingNumber value={scorecard.totalRuns} durationMs={260} />/
            <RollingNumber value={scorecard.wickets} durationMs={220} />{" "}
            <span className="font-sans text-[11px] font-medium text-[#929BA7]">
              ({scorecard.oversDisplay})
            </span>
          </span>
        </div>

        {/* Center: Batters + Bowler */}
        <div className="flex min-w-0 flex-1 items-center gap-5 overflow-hidden">
          {activeBatter && (
            <motion.button
              key={`st-${activeBatter.name}`}
              initial={{ opacity: 0.65, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2 }}
              type="button"
              onClick={() => onSelectPlayer(activeBatter.name)}
              className="truncate text-left transition-colors hover:text-[#C5F45B]"
            >
              <span className="font-semibold text-[#F5F7FA]">
                {activeBatter.name}*
              </span>{" "}
              <span className="font-bold text-[#C5F45B]">
                <RollingNumber value={activeBatter.runs} durationMs={320} />
              </span>{" "}
              <span className="text-[#929BA7]">({activeBatter.balls})</span>
            </motion.button>
          )}
          {nonStriker && (
            <motion.button
              key={`ns-${nonStriker.name}`}
              initial={{ opacity: 0.65, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2 }}
              type="button"
              onClick={() => onSelectPlayer(nonStriker.name)}
              className="hidden truncate border-l border-[#29333E] pl-5 text-left transition-colors hover:text-[#C5F45B] xl:inline-block"
            >
              <span className="font-medium text-[#F5F7FA]/90">
                {nonStriker.name}
              </span>{" "}
              <span className="font-semibold text-[#F5F7FA]">
                <RollingNumber value={nonStriker.runs} durationMs={320} />
              </span>{" "}
              <span className="text-[#929BA7]">({nonStriker.balls})</span>
            </motion.button>
          )}
          {activeBowler && (
            <motion.button
              key={`bw-${activeBowler.name}`}
              initial={{ opacity: 0.65, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2 }}
              type="button"
              onClick={() => onSelectPlayer(activeBowler.name)}
              className="hidden truncate border-l border-[#29333E] pl-5 text-left transition-colors hover:text-[#FF7438] xl:inline-block"
            >
              <span className="text-[#929BA7]">{activeBowler.name}</span>{" "}
              <span className="font-bold text-[#FF7438]">
                {activeBowler.wickets}/{activeBowler.runsConceded}
              </span>{" "}
              <span className="text-[#667382]">
                ({activeBowler.oversDisplay})
              </span>
            </motion.button>
          )}
        </div>

        {/* Right: Last Balls Circular Strip + Current Over Indicator */}
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
            Last Balls · Ov {currentOverNum}:
          </span>
          <div className="flex items-center gap-1">
            {overBalls.slice(-7).map((b) => {
              const badge = getBallBadge(b);
              const isFresh = b.seq === lastLiveSeq;
              const ringCls = isFresh
                ? b.isWicket || b.batterRuns === 4
                  ? "ring-2 ring-[#FF7438]"
                  : b.batterRuns === 6
                    ? "ring-2 ring-[#C5F45B]"
                    : "ring-1 ring-[#F5F7FA]/70"
                : "";
              return (
                <motion.button
                  key={b.seq}
                  initial={{ scale: 0.72, opacity: 0 }}
                  animate={{ scale: isFresh ? [1, 1.15, 1] : 1, opacity: 1 }}
                  transition={SCORE_SPRING}
                  type="button"
                  onClick={() => onOpenBall(b)}
                  title={`Over ${b.over}.${b.ballNumber} (#${b.seq})`}
                  className={`inline-flex h-6 min-w-[1.5rem] items-center justify-center rounded-full border px-1 font-display text-xs leading-none transition-transform hover:scale-110 ${badge.cls} ${ringCls}`}
                >
                  {badge.code}
                </motion.button>
              );
            })}
          </div>
          <span className="hidden items-center gap-1.5 border-l border-[#29333E] pl-3 text-[10px] font-bold tracking-wider text-[#C5F45B] uppercase 2xl:inline-flex">
            {match.isSimulated ? "SIMULATED T20" : "OFFICIAL"}
            <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </aside>
  );
}
