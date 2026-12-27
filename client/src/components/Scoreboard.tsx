import { motion, AnimatePresence } from "framer-motion";
import { Radio, Users, WifiOff, RefreshCw, CircleDot } from "lucide-react";
import type { BallRecord, MatchScorecard, MatchSummary } from "@krikbuzz/shared";
import type { BurstEvent, WsStatus } from "../hooks/useLiveMatch";
import { getBallBadge } from "./ballFormat";
import { TeamLogo } from "./DesignPrimitives";

interface ScoreboardProps {
  match: MatchSummary;
  scorecard: MatchScorecard;
  fanCount: number;
  status: WsStatus;
  burst: BurstEvent | null;
  onBurstDone: () => void;
  onOpenBall: (ball: BallRecord) => void;
}

function StatusChip({ status }: { status: WsStatus }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#C5F45B]/60 bg-[#C5F45B]/10 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-[#C5F45B] uppercase">
        <Radio className="h-3 w-3" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  if (status === "offline") {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#FF7438] bg-[#FF7438]/15 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-[#FF7438] uppercase">
        <WifiOff className="h-3 w-3" aria-hidden="true" />
        OFFLINE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 border border-[#FF7438]/60 bg-[#FF7438]/10 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-[#FF7438] uppercase">
      <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
      {status === "reconnecting" ? "RECONNECTING" : "CONNECTING"}
    </span>
  );
}

export function Scoreboard({
  match,
  scorecard,
  fanCount,
  status,
  burst,
  onBurstDone,
  onOpenBall,
}: ScoreboardProps) {
  const inn = scorecard.current;
  const activeBatter = inn?.batters.find((b) => b.name === inn.currentBatter);
  const nonStriker = inn?.batters.find((b) => b.name === inn.currentNonStriker);
  const activeBowler = inn?.bowlers.find((b) => b.name === inn.currentBowler);
  const lastBall = inn?.lastBall ?? null;
  const lastBadge = lastBall ? getBallBadge(lastBall) : null;

  const battingShort =
    match.battingTeam === match.teamA ? match.teamAShort : match.teamBShort;
  const bowlingShort =
    match.bowlingTeam === match.teamA ? match.teamAShort : match.teamBShort;

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden border-b border-[#272E37] bg-[#11151A]"
    >
      {/* Wicket shockwave / Six burst broadcast flash (never blocks score update) */}
      <AnimatePresence>
        {burst && (burst.kind === "WICKET" || burst.kind === "SIX") && (
          <motion.div
            key={burst.id}
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.22 }}
            onAnimationComplete={() => {
              window.setTimeout(onBurstDone, 2200);
            }}
            className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between px-3 py-1.5 text-xs font-bold tracking-widest uppercase ${
              burst.kind === "WICKET"
                ? "bg-[#FF7438] text-[#090B0E]"
                : "bg-[#C5F45B] text-[#090B0E]"
            }`}
          >
            <span className="font-display text-base leading-none">{burst.headline}</span>
            <span className="truncate pl-2 font-sans text-[11px] font-semibold tracking-normal normal-case">
              {burst.subline}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Border shockwave pulse on wicket */}
      {burst?.kind === "WICKET" && (
        <motion.div
          key={`ring-${burst.id}`}
          initial={{ opacity: 0.9, scaleX: 0 }}
          animate={{ opacity: 0, scaleX: 1 }}
          transition={{ duration: 0.65 }}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] origin-left bg-[#FF7438]"
        />
      )}

      <div className="mx-auto max-w-[1440px] px-3 py-3 md:px-5 md:py-4">
        {/* Top meta bar */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#929BA7]">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={status} />
            <span className="border border-[#272E37] bg-[#171C22] px-1.5 py-0.5 font-semibold tracking-wider text-[#F5F7FA] uppercase">
              {match.isSimulated ? "SIMULATED" : "OFFICIAL"}
            </span>
            <span className="hidden truncate sm:inline">{match.tournament}</span>
            <span className="border border-[#272E37] px-1.5 py-0.5 tabular-nums text-[#929BA7]">
              CYCLE {scorecard.cycle} · INN {scorecard.currentInnings}
            </span>
          </div>
          <div className="flex items-center gap-3 tabular-nums">
            <span
              className="inline-flex items-center gap-1 font-medium text-[#F5F7FA]"
              aria-label={`${fanCount} live fans connected`}
            >
              <Users className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              {fanCount} {fanCount === 1 ? "fan" : "fans"}
            </span>
          </div>
        </div>

        {/* Main score + live crease */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-center">
          {/* Left: Scoreline */}
          <div className="flex items-end justify-between gap-3 lg:col-span-5">
            <div className="min-w-0">
              <div className="mb-1 flex items-center gap-2">
                <TeamLogo short={battingShort} accent="lime" size="sm" />
                <span className="font-display text-lg font-bold tracking-wide text-[#C5F45B] uppercase sm:text-xl">
                  {battingShort}
                </span>
                <span className="text-xs text-[#65707D]">vs</span>
                <TeamLogo short={bowlingShort} accent="orange" size="sm" />
                <span className="font-display text-lg font-semibold tracking-wide text-[#929BA7] uppercase sm:text-xl">
                  {bowlingShort}
                </span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <motion.span
                  key={`${scorecard.totalRuns}-${scorecard.wickets}`}
                  initial={{ opacity: 0.72, y: -3 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  className="font-display text-5xl leading-none font-extrabold tabular-nums text-[#F5F7FA] sm:text-6xl"
                >
                  {scorecard.totalRuns}/{scorecard.wickets}
                </motion.span>
                <div className="flex flex-col text-xs leading-tight tabular-nums">
                  <span className="font-semibold text-[#F5F7FA]">
                    {scorecard.oversDisplay} ov
                  </span>
                  <span className="text-[#929BA7]">
                    CRR {scorecard.runRate.toFixed(2)}
                  </span>
                </div>
              </div>
              {scorecard.target !== null && (
                <p className="mt-1 text-xs font-medium tabular-nums text-[#C5F45B]">
                  {scorecard.totalRuns >= scorecard.target
                    ? `Target ${scorecard.target} chased`
                    : scorecard.legalBalls >= match.oversPerInnings * 6 ||
                        scorecard.wickets >= 10
                      ? `Target ${scorecard.target} · Short by ${scorecard.target - scorecard.totalRuns}`
                      : `Target ${scorecard.target} · Need ${scorecard.target - scorecard.totalRuns} off ${Math.max(0, match.oversPerInnings * 6 - scorecard.legalBalls)}b (RRR ${(
                          ((scorecard.target - scorecard.totalRuns) * 6) /
                          Math.max(1, match.oversPerInnings * 6 - scorecard.legalBalls)
                        ).toFixed(2)})`}
                </p>
              )}
            </div>

            {lastBall && lastBadge && (
              <button
                type="button"
                onClick={() => onOpenBall(lastBall)}
                className="flex shrink-0 flex-col items-stretch gap-1 border border-[#272E37] bg-[#171C22] px-2.5 py-1.5 text-center transition-colors hover:border-[#C5F45B]"
                aria-label={`Open latest ball ${lastBall.over}.${lastBall.ballNumber}: ${lastBadge.label}`}
              >
                <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
                  LAST #{lastBall.seq}
                </span>
                <span
                  className={`inline-flex w-full min-w-[2.5rem] items-center justify-center border px-1.5 py-0.5 font-display text-lg leading-none tabular-nums ${lastBadge.cls}`}
                >
                  {lastBadge.code}
                </span>
              </button>
            )}
          </div>

          {/* Right: Batters & Bowler strips */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:col-span-7">
            <div className="border border-[#272E37] bg-[#171C22] px-3 py-2">
              <div className="mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
                <span>Batting</span>
                <span className="tabular-nums">R (B) · SR</span>
              </div>
              <div className="space-y-1 text-xs tabular-nums">
                {activeBatter ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-[#F5F7FA]">
                      <CircleDot className="h-3 w-3 shrink-0 text-[#C5F45B]" aria-hidden="true" />
                      <span className="truncate">{activeBatter.name}</span>
                      <span className="sr-only">(on strike)</span>
                    </span>
                    <span className="shrink-0 font-semibold text-[#F5F7FA]">
                      {activeBatter.runs} ({activeBatter.balls}) ·{" "}
                      {activeBatter.strikeRate.toFixed(0)}
                    </span>
                  </div>
                ) : (
                  <p className="text-[#929BA7]">Waiting for first delivery</p>
                )}
                {nonStriker && (
                  <div className="flex items-center justify-between gap-2 text-[#929BA7]">
                    <span className="truncate pl-[18px]">{nonStriker.name}</span>
                    <span className="shrink-0">
                      {nonStriker.runs} ({nonStriker.balls}) ·{" "}
                      {nonStriker.strikeRate.toFixed(0)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="border border-[#272E37] bg-[#171C22] px-3 py-2">
              <div className="mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
                <span>Bowling</span>
                <span className="tabular-nums">W-R (O) · ECON</span>
              </div>
              {activeBowler ? (
                <div className="space-y-1 text-xs tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#F5F7FA]">
                      {activeBowler.name}
                    </span>
                    <span className="shrink-0 font-semibold text-[#FF7438]">
                      {activeBowler.wickets}-{activeBowler.runsConceded} (
                      {activeBowler.oversDisplay}) ·{" "}
                      {activeBowler.economy.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#929BA7]">
                    <span>Partnership</span>
                    <span className="text-[#F5F7FA]">
                      {inn?.partnership.runs ?? 0} ({inn?.partnership.balls ?? 0})
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#929BA7]">Waiting for bowler</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
