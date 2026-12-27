import { motion, AnimatePresence } from "framer-motion";
import { Radio, Users, WifiOff, RefreshCw, Clock, Activity } from "lucide-react";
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
  onSelectPlayer?: (name: string) => void;
}

function StatusChip({ status }: { status: WsStatus }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FF3B30]/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#FF5D53] uppercase">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#FF5D53]" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  if (status === "offline") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF7438] bg-[#FF7438]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#FF7438] uppercase">
        <WifiOff className="h-3 w-3" aria-hidden="true" />
        OFFLINE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF7438]/60 bg-[#FF7438]/10 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#FF7438] uppercase">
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
  onSelectPlayer,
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

  const maxBalls = match.oversPerInnings * 6;
  const ballsLeft = Math.max(0, maxBalls - scorecard.legalBalls);
  const runsNeeded =
    scorecard.target !== null ? scorecard.target - scorecard.totalRuns : null;
  const rrr =
    runsNeeded !== null && runsNeeded > 0 && ballsLeft > 0
      ? (runsNeeded * 6) / ballsLeft
      : null;

  return (
    <section
      aria-label="Live scoreboard"
      className="kb-hero-surface relative overflow-hidden rounded-xl border border-[#29333E] shadow-lg"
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
            className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-1.5 text-xs font-bold tracking-widest uppercase ${
              burst.kind === "WICKET"
                ? "bg-[#FF7438] text-[#080A0D]"
                : "bg-[#C5F45B] text-[#080A0D]"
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
          initial={{ opacity: 0.95, scaleX: 0 }}
          animate={{ opacity: 0, scaleX: 1 }}
          transition={{ duration: 0.65 }}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] origin-left bg-[#FF7438]"
        />
      )}

      {/* Main Broadcast Hero Arena */}
      <div className="grid grid-cols-1 gap-3 px-4 pt-3.5 pb-3 md:px-5 lg:grid-cols-12 lg:items-center lg:gap-4">
        {/* Left + Center: Flanking Team Crests & Massive Italic Scoreline */}
        <div className="flex items-center justify-between gap-2 sm:gap-5 lg:col-span-9 lg:justify-around">
          {/* Batting Team Crest */}
          <div className="flex flex-col items-center gap-1">
            <TeamLogo short={battingShort} accent="lime" size="xl" />
            <span className="font-display text-xl font-extrabold tracking-wider text-[#F5F7FA] uppercase sm:text-2xl">
              {battingShort}
            </span>
          </div>

          {/* Center Score Block */}
          <div className="min-w-0 text-center">
            <div className="mb-1 flex flex-wrap items-center justify-center gap-2 text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
              <StatusChip status={status} />
              <span className="hidden text-[#F5F7FA]/85 sm:inline">
                {match.tournament}
              </span>
              <span className="rounded-full border border-[#29333E] bg-[#080A0D]/70 px-2 py-0.5 tabular-nums text-[#C5F45B]">
                {match.isSimulated ? "SIMULATED" : "OFFICIAL"} · C{scorecard.cycle} · INN {scorecard.currentInnings}
              </span>
            </div>

            <div className="flex items-baseline justify-center gap-2">
              <motion.span
                key={`${scorecard.totalRuns}-${scorecard.wickets}`}
                initial={{ opacity: 0.72, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="font-display text-5xl leading-none font-extrabold italic tabular-nums text-[#F5F7FA] sm:text-6xl md:text-7xl"
              >
                {scorecard.totalRuns}/{scorecard.wickets}
              </motion.span>
              <span className="font-display text-lg font-semibold italic tabular-nums text-[#F5F7FA]/80 sm:text-2xl">
                ({scorecard.oversDisplay} ov)
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-xs font-medium tabular-nums text-[#F5F7FA]/90 sm:text-sm">
              <span>
                CRR: <strong className="text-[#C5F45B]">{scorecard.runRate.toFixed(2)}</strong>
              </span>
              {rrr !== null && (
                <>
                  <span className="text-[#29333E]">|</span>
                  <span>
                    RR: <strong className="text-[#FF7438]">{rrr.toFixed(2)}</strong>
                  </span>
                </>
              )}
              {scorecard.target !== null && runsNeeded !== null && runsNeeded > 0 && ballsLeft > 0 && (
                <>
                  <span className="hidden text-[#29333E] sm:inline">|</span>
                  <span className="hidden text-xs text-[#929BA7] sm:inline">
                    Need <strong className="text-[#F5F7FA]">{runsNeeded}</strong> off {ballsLeft}b
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Bowling Team Crest */}
          <div className="flex flex-col items-center gap-1">
            <TeamLogo short={bowlingShort} accent="orange" size="xl" />
            <span className="font-display text-xl font-extrabold tracking-wider text-[#F5F7FA]/90 uppercase sm:text-2xl">
              {bowlingShort}
            </span>
          </div>
        </div>

        {/* Right: Match Status Column */}
        <div className="flex flex-row items-center justify-between gap-2 border-t border-[#29333E]/80 pt-2.5 lg:col-span-3 lg:flex-col lg:items-start lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
          <div className="flex flex-col gap-1">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-widest text-[#C5F45B] uppercase">
              <Activity className="h-3 w-3" aria-hidden="true" />
              Match Status
            </span>
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#C5F45B]/60 bg-[#C5F45B]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#C5F45B]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#C5F45B]" aria-hidden="true" />
              In Progress
            </span>
          </div>

          <div className="flex flex-col items-end gap-0.5 text-[11px] tabular-nums text-[#929BA7] lg:items-start">
            <span className="font-semibold text-[#F5F7FA]">
              {scorecard.oversDisplay} / {match.oversPerInnings} Overs
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
              {fanCount} {fanCount === 1 ? "fan" : "fans"} live
            </span>
            {lastBall && (
              <span className="hidden items-center gap-1 text-[10px] text-[#667382] sm:inline-flex">
                <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                {new Date(lastBall.timestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Integrated Bottom Crease + Target Ribbon */}
      <div className="grid grid-cols-2 items-center border-t border-[#29333E] bg-[#080A0D]/80 text-xs tabular-nums sm:grid-cols-4">
        {/* Striker */}
        <button
          type="button"
          onClick={() => activeBatter && onSelectPlayer?.(activeBatter.name)}
          disabled={!activeBatter}
          className="flex flex-col items-start justify-center border-r border-b border-[#29333E] px-3 py-2 text-left transition-colors hover:bg-[#151B22] sm:border-b-0 md:px-4"
        >
          <span className="truncate text-[10px] font-medium text-[#929BA7]">
            {activeBatter ? `${activeBatter.name} *` : "Striker"}
          </span>
          <span className="font-display text-xl leading-tight font-bold text-[#F5F7FA]">
            {activeBatter ? (
              <>
                {activeBatter.runs}{" "}
                <span className="text-sm font-semibold text-[#929BA7]">
                  ({activeBatter.balls})
                </span>
              </>
            ) : (
              "—"
            )}
          </span>
        </button>

        {/* Non-striker */}
        <button
          type="button"
          onClick={() => nonStriker && onSelectPlayer?.(nonStriker.name)}
          disabled={!nonStriker}
          className="flex flex-col items-start justify-center border-b border-[#29333E] px-3 py-2 text-left transition-colors hover:bg-[#151B22] sm:border-r sm:border-b-0 md:px-4"
        >
          <span className="truncate text-[10px] font-medium text-[#929BA7]">
            {nonStriker ? nonStriker.name : "Non-striker"}
          </span>
          <span className="font-display text-xl leading-tight font-bold text-[#F5F7FA]">
            {nonStriker ? (
              <>
                {nonStriker.runs}{" "}
                <span className="text-sm font-semibold text-[#929BA7]">
                  ({nonStriker.balls})
                </span>
              </>
            ) : (
              "—"
            )}
          </span>
        </button>

        {/* Current Bowler */}
        <button
          type="button"
          onClick={() => activeBowler && onSelectPlayer?.(activeBowler.name)}
          disabled={!activeBowler}
          className="flex flex-col items-start justify-center border-r border-[#29333E] px-3 py-2 text-left transition-colors hover:bg-[#151B22] md:px-4"
        >
          <span className="truncate text-[10px] font-medium text-[#929BA7]">
            {activeBowler ? activeBowler.name : "Bowler"}
          </span>
          <span className="font-display text-xl leading-tight font-bold text-[#F5F7FA]">
            {activeBowler ? (
              <>
                {activeBowler.wickets}/{activeBowler.runsConceded}{" "}
                <span className="text-sm font-semibold text-[#929BA7]">
                  ({activeBowler.oversDisplay})
                </span>
              </>
            ) : (
              "—"
            )}
          </span>
        </button>

        {/* Right Highlight: TARGET / LAST #seq */}
        <div className="flex items-center justify-between gap-2 bg-gradient-to-l from-[#FF7438]/25 via-[#FF7438]/10 to-transparent px-3 py-2 md:px-4">
          {lastBall && lastBadge ? (
            <button
              type="button"
              onClick={() => onOpenBall(lastBall)}
              aria-label={`Open latest ball ${lastBall.over}.${lastBall.ballNumber}: ${lastBadge.label}`}
              className="flex items-center gap-2 text-left hover:opacity-90"
            >
              <div>
                <span className="block text-[9px] font-bold tracking-wider text-[#929BA7] uppercase">
                  LAST #{lastBall.seq}
                </span>
                <span
                  className={`mt-0.5 inline-flex h-6 min-w-[2.2rem] items-center justify-center rounded-full border px-1.5 font-display text-sm leading-none ${lastBadge.cls}`}
                >
                  {lastBadge.code}
                </span>
              </div>
            </button>
          ) : (
            <span className="text-[10px] text-[#667382]">Waiting</span>
          )}

          <div className="text-right">
            <span className="block text-[9px] font-bold tracking-widest text-[#FF7438] uppercase">
              {scorecard.target !== null ? "Target" : "P'ship"}
            </span>
            <span className="font-display text-2xl leading-none font-extrabold text-[#F5F7FA]">
              {scorecard.target !== null
                ? scorecard.target
                : `${inn?.partnership.runs ?? 0}(${inn?.partnership.balls ?? 0})`}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
