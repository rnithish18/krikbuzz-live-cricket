import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Users, WifiOff, RefreshCw, Clock, Activity } from "lucide-react";
import type { BallRecord, MatchScorecard, MatchSummary } from "@krikbuzz/shared";
import type { BurstEvent, WsStatus } from "../hooks/useLiveMatch";
import {
  BROADCAST_EASE,
  IMPACT_EASE,
  MOTION_DURATION,
  MOTION_DURATION_MS,
  SCORE_SPRING,
  useIsMobileMotion,
} from "../motion/motionTokens";
import { getBallBadge } from "./ballFormat";
import { TeamLogo } from "./DesignPrimitives";
import { ParticleBurst, RollingNumber } from "./MotionPrimitives";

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
        <span className="kb-live-dot h-1.5 w-1.5 rounded-full bg-[#FF5D53]" aria-hidden="true" />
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
  onOpenBall,
  onSelectPlayer,
}: ScoreboardProps) {
  const isMobile = useIsMobileMotion();
  const inn = scorecard.current;
  const activeBatter = inn?.batters.find((b) => b.name === inn.currentBatter);
  const nonStriker = inn?.batters.find((b) => b.name === inn.currentNonStriker);
  const activeBowler = inn?.bowlers.find((b) => b.name === inn.currentBowler);
  const lastBall = inn?.lastBall ?? null;
  const lastBadge = lastBall ? getBallBadge(lastBall) : null;

  // Derive active teams directly from authoritative live scorecard innings (never stale 30s match poll).
  const battingShort =
    scorecard.currentInnings === 1 ? match.teamAShort : match.teamBShort;
  const bowlingShort =
    scorecard.currentInnings === 1 ? match.teamBShort : match.teamAShort;

  const maxBalls = match.oversPerInnings * 6;
  const ballsLeft = Math.max(0, maxBalls - scorecard.legalBalls);
  const runsNeeded =
    scorecard.target !== null ? scorecard.target - scorecard.totalRuns : null;
  const rrr =
    runsNeeded !== null && runsNeeded > 0 && ballsLeft > 0
      ? (runsNeeded * 6) / ballsLeft
      : null;

  // Track real score changes only after initial populated render (never fake-animate on page load).
  const prevScoreRef = useRef<{ runs: number; wickets: number } | null>(null);
  const [scoreFlash, setScoreFlash] = useState<"none" | "run" | "wicket">("none");

  useEffect(() => {
    if (scorecard.lastSeq === 0) return;
    const prev = prevScoreRef.current;
    prevScoreRef.current = { runs: scorecard.totalRuns, wickets: scorecard.wickets };
    if (!prev) return;
    if (scorecard.wickets > prev.wickets) {
      setScoreFlash("wicket");
    } else if (scorecard.totalRuns > prev.runs) {
      setScoreFlash("run");
    } else {
      return;
    }
    const t = window.setTimeout(() => setScoreFlash("none"), MOTION_DURATION_MS.scoreHighlight);
    return () => window.clearTimeout(t);
  }, [scorecard.totalRuns, scorecard.wickets, scorecard.lastSeq]);

  const bannerTone =
    burst?.kind === "WICKET"
      ? "bg-[#FF7438] text-[#080A0D]"
      : burst?.kind === "SIX"
        ? "bg-[#C5F45B] text-[#080A0D]"
        : burst?.kind === "FOUR"
          ? "bg-[#151B22] text-[#FF7438] border-b border-[#FF7438]"
          : burst?.kind === "INNINGS_CHANGE"
            ? "bg-[#10141A] text-[#C5F45B] border-b border-[#C5F45B]"
            : "bg-[#10141A] text-[#F5F7FA] border-b border-[#C5F45B]/70";

  return (
    <motion.section
      initial={{ opacity: 0.92, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: BROADCAST_EASE }}
      aria-label="Live scoreboard"
      className={`kb-hero-surface relative overflow-hidden rounded-xl border shadow-lg transition-colors duration-300 ${
        burst?.kind === "WICKET"
          ? "border-[#FF7438]"
          : burst?.kind === "SIX"
            ? "border-[#C5F45B]"
            : burst?.kind === "FOUR"
              ? "border-[#FF7438]/75"
              : "border-[#29333E]"
      }`}
    >
      {/* Subtle slow stadium floodlight sweep (paused when tab hidden or reduced motion) */}
      <div
        aria-hidden="true"
        className="kb-floodlight pointer-events-none absolute inset-y-0 -left-1/4 w-1/2"
      />

      {/* SIX: short lime stadium flash + parabolic ball trajectory */}
      <AnimatePresence>
        {burst?.kind === "SIX" && (
          <motion.div
            key={`six-fx-${burst.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
          >
            <div className="kb-six-flash absolute inset-0 bg-[#C5F45B]/16" />
            <svg
              viewBox="0 0 600 180"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <motion.path
                d={isMobile ? "M 60 155 Q 300 22 540 135" : "M 40 165 Q 300 8 560 130"}
                fill="none"
                stroke="#C5F45B"
                strokeWidth={isMobile ? "2.5" : "3"}
                strokeOpacity="0.72"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0.9 }}
                animate={{ pathLength: 1, opacity: 0 }}
                transition={{ duration: MOTION_DURATION.sixEffect, ease: IMPACT_EASE }}
              />
            </svg>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FOUR: quick diagonal orange boundary sweep */}
      <AnimatePresence>
        {burst?.kind === "FOUR" && (
          <motion.div
            key={`four-fx-${burst.id}`}
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
          >
            <div className="kb-four-sweep absolute inset-y-0 -left-1/3 w-2/3" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Broadcast Event Ribbon (never covers scoreline) */}
      <AnimatePresence mode="wait">
        {burst && (
          <motion.div
            key={burst.id}
            initial={{ opacity: 0, y: -22 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -22 }}
            transition={{ duration: 0.22, ease: IMPACT_EASE }}
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-3 py-1 text-xs font-bold tracking-widest uppercase sm:px-4 ${bannerTone}`}
          >
            <span className="font-display text-sm leading-none sm:text-base">
              {burst.headline}
            </span>
            <span className="truncate pl-2 font-sans text-[10px] font-semibold tracking-normal normal-case sm:text-[11px]">
              {burst.subline}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom impact sweep line on Wicket / Four / Six */}
      <AnimatePresence>
        {burst && (burst.kind === "WICKET" || burst.kind === "SIX" || burst.kind === "FOUR") && (
          <motion.div
            key={`ring-${burst.id}`}
            initial={{ opacity: 0.95, scaleX: 0 }}
            animate={{ opacity: 0, scaleX: 1 }}
            transition={{
              duration:
                burst.kind === "SIX"
                  ? MOTION_DURATION.sixEffect
                  : burst.kind === "WICKET"
                    ? MOTION_DURATION.wicketReveal
                    : MOTION_DURATION.fourEffect,
              ease: IMPACT_EASE,
            }}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] origin-left ${
              burst.kind === "SIX" ? "bg-[#C5F45B]" : "bg-[#FF7438]"
            }`}
          />
        )}
      </AnimatePresence>

      {/* Main Broadcast Hero Arena */}
      <div className="relative z-10 grid grid-cols-1 gap-3 px-4 pt-7 pb-3 md:px-5 lg:grid-cols-12 lg:items-center lg:gap-4">
        {/* Left + Center: Flanking Team Crests & Massive Italic Scoreline */}
        <div className="flex items-center justify-between gap-2 sm:gap-5 lg:col-span-9 lg:justify-around">
          {/* Batting Team Crest */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{
              opacity: 1,
              scale: scoreFlash === "run" ? 1.05 : 1,
            }}
            transition={SCORE_SPRING}
            className="flex flex-col items-center gap-1"
          >
            <div
              className={`rounded-full p-0.5 transition-shadow duration-300 ${
                scoreFlash === "run"
                  ? "ring-2 ring-[#C5F45B]/75"
                  : scoreFlash === "wicket"
                    ? "ring-2 ring-[#FF7438]/75"
                    : ""
              }`}
            >
              <TeamLogo short={battingShort} accent="lime" size="xl" />
            </div>
            <span className="font-display text-xl font-extrabold tracking-wider text-[#F5F7FA] uppercase sm:text-2xl">
              {battingShort}
            </span>
          </motion.div>

          {/* Center Score Block */}
          <div className="relative min-w-0 text-center">
            <div className="mb-1 flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase sm:gap-2">
              <StatusChip status={status} />
              <span className="hidden text-[#F5F7FA]/85 sm:inline">
                {match.tournament}
              </span>
              <span className="whitespace-nowrap rounded-full border border-[#29333E] bg-[#080A0D]/70 px-2 py-0.5 text-[9px] tabular-nums text-[#C5F45B] sm:text-[10px]">
                {match.isSimulated ? "SIM" : "LIVE"} · C{scorecard.cycle} · INN {scorecard.currentInnings}
              </span>
            </div>

            <div className="relative flex flex-col items-center justify-center gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
              {/* Radial shockwave ring on SIX or FOUR */}
              <AnimatePresence>
                {burst && (burst.kind === "SIX" || burst.kind === "FOUR") && (
                  <motion.span
                    key={`sw-${burst.id}`}
                    initial={{ opacity: 0.75, scale: 0.65 }}
                    animate={{ opacity: 0, scale: burst.kind === "SIX" ? (isMobile ? 1.55 : 2.1) : 1.45 }}
                    exit={{ opacity: 0 }}
                    transition={{
                      duration:
                        burst.kind === "SIX" ? MOTION_DURATION.sixEffect : MOTION_DURATION.fourEffect,
                      ease: IMPACT_EASE,
                    }}
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-1/2 left-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                      burst.kind === "SIX" ? "border-[#C5F45B]" : "border-[#FF7438]"
                    }`}
                  />
                )}
              </AnimatePresence>

              {/* Lightweight particle burst strictly on SIX */}
              {burst?.kind === "SIX" && (
                <ParticleBurst
                  id={`six-p-${burst.id}`}
                  color="#C5F45B"
                  desktopCount={10}
                  mobileCount={5}
                  spreadPx={76}
                />
              )}

              <motion.span
                animate={{
                  scale: scoreFlash === "wicket" ? [1, 1.04, 1] : scoreFlash === "run" ? [1, 1.025, 1] : 1,
                }}
                transition={{ duration: MOTION_DURATION.scoreChange, ease: BROADCAST_EASE }}
                className={`font-display text-5xl leading-none font-extrabold italic tabular-nums transition-colors duration-300 sm:text-6xl md:text-7xl ${
                  scoreFlash === "wicket"
                    ? "text-[#FF7438]"
                    : scoreFlash === "run"
                      ? "text-[#C5F45B]"
                      : "text-[#F5F7FA]"
                }`}
              >
                <RollingNumber value={scorecard.totalRuns} durationMs={300} />
                <span className="text-[#929BA7]/80">/</span>
                <RollingNumber value={scorecard.wickets} durationMs={240} />
              </motion.span>
              <span className="whitespace-nowrap font-display text-base font-semibold italic tabular-nums text-[#F5F7FA]/80 sm:text-2xl">
                ({scorecard.oversDisplay} ov)
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-xs font-medium tabular-nums text-[#F5F7FA]/90 sm:text-sm">
              <span>
                CRR:{" "}
                <strong className="text-[#C5F45B]">
                  <RollingNumber value={scorecard.runRate} decimals={2} durationMs={380} />
                </strong>
              </span>
              {rrr !== null && (
                <>
                  <span className="text-[#29333E]">|</span>
                  <span>
                    RR:{" "}
                    <strong className="text-[#FF7438]">
                      <RollingNumber value={rrr} decimals={2} durationMs={380} />
                    </strong>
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
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{
              opacity: 1,
              scale: scoreFlash === "wicket" ? 1.06 : 1,
            }}
            transition={SCORE_SPRING}
            className="flex flex-col items-center gap-1"
          >
            <div
              className={`rounded-full p-0.5 transition-shadow duration-300 ${
                scoreFlash === "wicket" ? "ring-2 ring-[#FF7438]" : ""
              }`}
            >
              <TeamLogo short={bowlingShort} accent="orange" size="xl" />
            </div>
            <span className="font-display text-xl font-extrabold tracking-wider text-[#F5F7FA]/90 uppercase sm:text-2xl">
              {bowlingShort}
            </span>
          </motion.div>
        </div>

        {/* Right: Match Status Column */}
        <div className="flex flex-row items-center justify-between gap-2 border-t border-[#29333E]/80 pt-2.5 lg:col-span-3 lg:flex-col lg:items-start lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
          <div className="flex flex-col gap-1">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-widest text-[#C5F45B] uppercase">
              <Activity className="h-3 w-3" aria-hidden="true" />
              Match Status
            </span>
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#C5F45B]/60 bg-[#C5F45B]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#C5F45B]">
              <span className="kb-live-dot h-1.5 w-1.5 rounded-full bg-[#C5F45B]" aria-hidden="true" />
              In Progress
            </span>
          </div>

          <div className="flex flex-col items-end gap-0.5 text-[11px] tabular-nums text-[#929BA7] lg:items-start">
            <span className="font-semibold text-[#F5F7FA]">
              {scorecard.oversDisplay} / {match.oversPerInnings} Overs
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
              <RollingNumber value={fanCount} durationMs={320} /> {fanCount === 1 ? "fan" : "fans"} live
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
      <div className="relative z-10 grid grid-cols-2 items-center border-t border-[#29333E] bg-[#080A0D]/80 text-xs tabular-nums sm:grid-cols-4">
        {/* Striker */}
        <button
          type="button"
          onClick={() => activeBatter && onSelectPlayer?.(activeBatter.name)}
          disabled={!activeBatter}
          className="flex flex-col items-start justify-center border-r border-b border-[#29333E] px-3 py-2 text-left transition-colors hover:bg-[#151B22] active:scale-[0.99] sm:border-b-0 md:px-4"
        >
          <span className="truncate text-[10px] font-medium text-[#929BA7]">
            {activeBatter ? `${activeBatter.name} *` : "Striker"}
          </span>
          <span className="font-display text-xl leading-tight font-bold text-[#F5F7FA]">
            {activeBatter ? (
              <>
                <RollingNumber value={activeBatter.runs} durationMs={360} />{" "}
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
          className="flex flex-col items-start justify-center border-b border-[#29333E] px-3 py-2 text-left transition-colors hover:bg-[#151B22] active:scale-[0.99] sm:border-r sm:border-b-0 md:px-4"
        >
          <span className="truncate text-[10px] font-medium text-[#929BA7]">
            {nonStriker ? nonStriker.name : "Non-striker"}
          </span>
          <span className="font-display text-xl leading-tight font-bold text-[#F5F7FA]">
            {nonStriker ? (
              <>
                <RollingNumber value={nonStriker.runs} durationMs={360} />{" "}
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
          className="flex flex-col items-start justify-center border-r border-[#29333E] px-3 py-2 text-left transition-colors hover:bg-[#151B22] active:scale-[0.99] md:px-4"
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
              className="flex items-center gap-2 text-left transition-transform hover:opacity-90 active:scale-95"
            >
              <div>
                <span className="block text-[9px] font-bold tracking-wider text-[#929BA7] uppercase">
                  LAST #{lastBall.seq}
                </span>
                <motion.span
                  key={lastBall.seq}
                  initial={{ scale: 0.78, opacity: 0.6 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={SCORE_SPRING}
                  className={`mt-0.5 inline-flex h-6 min-w-[2.2rem] items-center justify-center rounded-full border px-1.5 font-display text-sm leading-none ${lastBadge.cls}`}
                >
                  {lastBadge.code}
                </motion.span>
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
    </motion.section>
  );
}
