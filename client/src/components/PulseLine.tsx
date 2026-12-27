import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Activity } from "lucide-react";
import { ballTotalRuns, isBallLegal, type BallRecord } from "@krikbuzz/shared";
import { BROADCAST_EASE } from "../motion/motionTokens";
import { describeBallOutcome, getBallBadge } from "./ballFormat";
import { RollingNumber } from "./MotionPrimitives";

interface PulseLineProps {
  balls: readonly BallRecord[];
  selectedSeq: number | null;
  onSelectBall: (ball: BallRecord) => void;
  winProbSide?: {
    battingShort: string;
    battingPct: number;
    bowlingShort: string;
    bowlingPct: number;
  };
}

export function PulseLine({
  balls,
  selectedSeq,
  onSelectBall,
  winProbSide,
}: PulseLineProps) {
  const [windowMode, setWindowMode] = useState<"recent" | "full">("recent");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const recent = useMemo(
    () => (windowMode === "recent" ? balls.slice(-36) : balls),
    [balls, windowMode]
  );

  const width = 560;
  const height = 124;
  const padX = 18;
  const padTop = 20;
  const padBottom = 22;
  const midY = 66;

  const stats = useMemo(() => {
    let fours = 0;
    let sixes = 0;
    let wickets = 0;
    const overRuns = new Map<number, number>();
    for (const b of balls) {
      if (b.isWicket) wickets += 1;
      else if (b.batterRuns === 6) sixes += 1;
      else if (b.batterRuns === 4) fours += 1;
      overRuns.set(b.over, (overRuns.get(b.over) ?? 0) + ballTotalRuns(b));
    }
    let peakOver: { over: number; runs: number } | null = null;
    for (const [over, runs] of overRuns) {
      if (!peakOver || runs > peakOver.runs) peakOver = { over, runs };
    }
    return { fours, sixes, wickets, peakOver };
  }, [balls]);

  if (recent.length === 0) {
    return (
      <div className="border border-[#2A323B] bg-[#171C22] p-3">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase">
          <Activity className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Pulse Line
        </div>
        <p className="py-5 text-center text-xs text-[#929BA7]">
          No deliveries yet in this innings.
        </p>
      </div>
    );
  }

  const step =
    recent.length === 1 ? 0 : (width - padX * 2) / (recent.length - 1);

  const points = recent.map((b, idx) => {
    const x = recent.length === 1 ? width / 2 : padX + idx * step;
    const total = ballTotalRuns(b);
    let y = midY;
    if (b.isWicket) {
      y = height - padBottom - 8;
    } else if (b.batterRuns >= 6) {
      y = padTop;
    } else if (b.batterRuns >= 4) {
      y = padTop + 10;
    } else if (total > 0) {
      y = midY - Math.min(24, total * 8);
    } else {
      y = midY + 4;
    }
    return { ball: b, x, y, total, idx };
  });

  // Build alternating over bands and over-start markers strictly from real ball.over boundaries.
  const overBands: Array<{
    over: number;
    xStart: number;
    xEnd: number;
    runs: number;
    even: boolean;
  }> = [];
  for (const pt of points) {
    const last = overBands[overBands.length - 1];
    const half = step > 0 ? step / 2 : width / 4;
    if (!last || last.over !== pt.ball.over) {
      overBands.push({
        over: pt.ball.over,
        xStart: Math.max(0, pt.x - (last ? half : padX)),
        xEnd: Math.min(width, pt.x + half),
        runs: pt.total,
        even: overBands.length % 2 === 0,
      });
    } else {
      last.xEnd = Math.min(width, pt.x + half);
      last.runs += pt.total;
    }
  }
  if (overBands.length > 0) {
    overBands[overBands.length - 1]!.xEnd = width;
  }

  const polyline = points
    .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const activePoint =
    hoveredIdx !== null && points[hoveredIdx] ? points[hoveredIdx]! : null;
  const activeBadge = activePoint ? getBallBadge(activePoint.ball) : null;
  const lastIdx = points.length - 1;
  const currentOverNum = recent[lastIdx]?.over ?? null;
  const dense = recent.length > 48;
  const inningsKey = `${recent[0]?.cycle ?? 0}:${recent[0]?.innings ?? 0}:${windowMode}`;

  // Keep tooltip horizontally clamped inside container (percent coordinates).
  const tooltipLeftPct = activePoint
    ? Math.max(18, Math.min(82, (activePoint.x / width) * 100))
    : 50;

  return (
    <div className="rounded-xl border border-[#29333E] bg-[#151B22] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
            <Activity className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
            Pulse Line
          </span>
          <span className="hidden text-[10px] text-[#65707D] sm:inline">
            <span className="text-[#C5F45B]">UP 4/6</span> ·{" "}
            <span className="text-[#FF7438]">DROP W</span>
          </span>
        </div>

        <div className="flex items-center gap-1" role="group" aria-label="Pulse Line range">
          {(
            [
              { id: "recent", label: "Last 36" },
              { id: "full", label: `Full (${balls.length})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setHoveredIdx(null);
                setWindowMode(opt.id);
              }}
              aria-pressed={windowMode === opt.id}
              className={`border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase transition-colors ${
                windowMode === opt.id
                  ? "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                  : "border-[#2A323B] bg-[#11151A] text-[#929BA7] hover:text-[#F5F7FA]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chart viewport + hover/focus tooltip + optional win-probability estimate strip */}
      <div className={winProbSide ? "grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-center" : ""}>
      <div
        className="relative rounded-lg bg-[#10141A]"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <AnimatePresence>
          {activePoint && activeBadge && (
            <motion.div
              key={activePoint.ball.seq}
              role="tooltip"
              initial={{ opacity: 0, y: 4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 2, scale: 0.98 }}
              transition={{ duration: 0.14, ease: BROADCAST_EASE }}
              className="pointer-events-none absolute -top-1.5 z-10 w-56 -translate-x-1/2 -translate-y-full border border-[#C5F45B]/70 bg-[#090B0E] px-2.5 py-2 text-[11px] shadow-lg"
              style={{ left: `${tooltipLeftPct}%` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F5F7FA] tabular-nums">
                  <span
                    className={`inline-flex h-5 min-w-[1.5rem] items-center justify-center border px-1 font-display text-xs leading-none ${activeBadge.cls}`}
                  >
                    {activeBadge.code}
                  </span>
                  {activePoint.ball.over}.{activePoint.ball.ballNumber}
                </span>
                <span className="text-[10px] tabular-nums text-[#65707D]">
                  #{activePoint.ball.seq}
                </span>
              </div>
              <p className="mt-1 truncate font-medium text-[#C5F45B]">
                {describeBallOutcome(activePoint.ball)} ·{" "}
                <span className="text-[#F5F7FA]">{activePoint.ball.batter}</span>
              </p>
              <p className="truncate text-[10px] text-[#929BA7]">
                {activePoint.ball.commentary ??
                  `${activePoint.ball.bowler} to ${activePoint.ball.batter}`}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[124px] w-full select-none"
          role="img"
          aria-label={`Innings Pulse Line showing ${recent.length} deliveries across ${overBands.length} overs. Boundaries spike upward, wickets drop downward.`}
        >
          {/* Alternating subtle over bands + current-over highlight */}
          {overBands.map((band, bi) => {
            const isCurrentOver = currentOverNum !== null && band.over === currentOverNum;
            return (
              <g key={`${band.over}-${bi}`}>
                {(band.even || isCurrentOver) && (
                  <rect
                    x={band.xStart}
                    y={0}
                    width={Math.max(0, band.xEnd - band.xStart)}
                    height={height - 16}
                    fill={isCurrentOver ? "#C5F45B" : "#171C22"}
                    fillOpacity={isCurrentOver ? "0.08" : "0.45"}
                  />
                )}
                {bi > 0 && (
                  <line
                    x1={band.xStart}
                    y1={0}
                    x2={band.xStart}
                    y2={height - 16}
                    stroke="#2A323B"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                )}
                {band.xEnd - band.xStart >= (dense ? 26 : 18) && (
                  <text
                    x={(band.xStart + band.xEnd) / 2}
                    y={height - 4}
                    textAnchor="middle"
                    fill={isCurrentOver ? "#C5F45B" : "#65707D"}
                    fontSize="8.5"
                    fontWeight={isCurrentOver ? "700" : "600"}
                    fontFamily="Inter, sans-serif"
                  >
                    OV {band.over}
                  </text>
                )}
              </g>
            );
          })}

          {/* Baseline reference grid */}
          <line
            x1={padX}
            y1={midY}
            x2={width - padX}
            y2={midY}
            stroke="#2A323B"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={padTop}
            x2={width - padX}
            y2={padTop}
            stroke="#2A323B"
            strokeOpacity="0.45"
          />
          <line
            x1={padX}
            y1={height - padBottom - 8}
            x2={width - padX}
            y2={height - padBottom - 8}
            stroke="#2A323B"
            strokeOpacity="0.45"
          />

          {/* Heartbeat polyline with smooth draw-in on innings/mode change */}
          <motion.polyline
            key={inningsKey}
            initial={{ pathLength: 0, opacity: 0.5 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.65, ease: BROADCAST_EASE }}
            fill="none"
            stroke="#929BA7"
            strokeWidth={dense ? "1.35" : "1.75"}
            points={polyline}
          />

          {/* Hover vertical guide */}
          {activePoint && (
            <line
              x1={activePoint.x}
              y1={4}
              x2={activePoint.x}
              y2={height - 18}
              stroke="#C5F45B"
              strokeOpacity="0.55"
              strokeWidth="1"
            />
          )}

          {/* Interactive nodes */}
          {points.map(({ ball, x, y, total, idx }) => {
            const isSelected = selectedSeq === ball.seq;
            const isHovered = hoveredIdx === idx;
            const isLatest = idx === lastIdx;
            const isSix = ball.batterRuns >= 6 && !ball.isWicket;
            const isFour = ball.batterRuns === 4 && !ball.isWicket;
            const isExtra = !isBallLegal(ball.extraType);
            const fill = ball.isWicket
              ? "#FF7438"
              : isSix || isFour
                ? "#C5F45B"
                : isExtra
                  ? "#FF7438"
                  : "#F5F7FA";
            const radius =
              isSelected || isHovered
                ? 5.5
                : ball.isWicket || isSix || isFour
                  ? dense
                    ? 3.2
                    : 4.5
                  : dense
                    ? 1.7
                    : 2.5;

            return (
              <g
                key={ball.seq}
                role="button"
                tabIndex={0}
                aria-label={`Ball ${ball.over}.${ball.ballNumber}, seq ${ball.seq}, ${
                  ball.isWicket ? "Wicket" : `${total} runs`
                }`}
                onClick={() => onSelectBall(ball)}
                onMouseEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectBall(ball);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <circle cx={x} cy={y} r={dense ? 7 : 11} fill="transparent" />
                {isLatest && (
                  <circle
                    cx={x}
                    cy={y}
                    r={7}
                    fill="none"
                    stroke={fill}
                    strokeOpacity="0.65"
                    strokeWidth="1.25"
                    className="animate-ping"
                    style={{ transformOrigin: `${x}px ${y}px` }}
                  />
                )}
                {ball.isWicket ? (
                  <polygon
                    points={`${x},${y - 5.5} ${x + 5.5},${y} ${x},${y + 5.5} ${x - 5.5},${y}`}
                    fill={fill}
                    stroke={isSelected || isHovered ? "#F5F7FA" : "#090B0E"}
                    strokeWidth={isSelected || isHovered ? 2 : 1}
                  />
                ) : (
                  <circle
                    cx={x}
                    cy={y}
                    r={radius}
                    fill={fill}
                    stroke={isSelected || isHovered ? "#F5F7FA" : "#090B0E"}
                    strokeWidth={isSelected || isHovered ? 2 : 1}
                  />
                )}
                {(ball.isWicket || isSix || isFour) && (!dense || isHovered || isSelected) && (
                  <text
                    x={x}
                    y={ball.isWicket ? y + 13 : y - 7}
                    textAnchor="middle"
                    fill={fill}
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="Barlow Condensed, sans-serif"
                  >
                    {ball.isWicket ? "W" : isSix ? "6" : "4"}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {winProbSide && (
        <div className="flex flex-row items-center justify-around gap-3 rounded-lg border border-[#29333E] bg-[#10141A] px-3 py-2 text-center tabular-nums sm:flex-col sm:justify-center sm:py-3">
          <div>
            <span className="block text-[9px] font-bold tracking-wider text-[#929BA7] uppercase">
              {winProbSide.battingShort}
            </span>
            <span className="font-display text-xl leading-none font-extrabold text-[#C5F45B]">
              <RollingNumber value={winProbSide.battingPct} suffix="%" durationMs={400} />
            </span>
          </div>
          <div className="h-6 w-px bg-[#29333E] sm:h-px sm:w-full" />
          <div>
            <span className="block text-[9px] font-bold tracking-wider text-[#929BA7] uppercase">
              {winProbSide.bowlingShort}
            </span>
            <span className="font-display text-xl leading-none font-extrabold text-[#FF7438]">
              <RollingNumber value={winProbSide.bowlingPct} suffix="%" durationMs={400} />
            </span>
          </div>
          <span className="hidden text-[8px] font-semibold tracking-wider text-[#667382] uppercase sm:block">
            Est.
          </span>
        </div>
      )}
      </div>

      {/* Compact Innings Pulse Summary */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#2A323B] pt-2 text-[10px] tabular-nums text-[#929BA7]">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            4s <strong className="text-[#C5F45B]">{stats.fours}</strong>
          </span>
          <span>
            6s <strong className="text-[#C5F45B]">{stats.sixes}</strong>
          </span>
          <span>
            W <strong className="text-[#FF7438]">{stats.wickets}</strong>
          </span>
          {stats.peakOver && (
            <span>
              Peak Ov{" "}
              <strong className="text-[#F5F7FA]">
                {stats.peakOver.over} ({stats.peakOver.runs}r)
              </strong>
            </span>
          )}
        </div>
        <span className="text-[#65707D]">Hover or tap spike for details</span>
      </div>
    </div>
  );
}
