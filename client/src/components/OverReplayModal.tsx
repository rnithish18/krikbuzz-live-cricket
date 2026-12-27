import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { ballTotalRuns, isBallLegal, type BallRecord } from "@krikbuzz/shared";
import { modalOverlayVariants, modalPanelVariants } from "../motion/motionTokens";
import { describeBallOutcome, getBallBadge } from "./ballFormat";

interface OverReplayModalProps {
  title: string;
  balls: BallRecord[];
  onClose: () => void;
}

const SPEEDS = [
  { id: "0.5x", label: "0.5x", ms: 1500 },
  { id: "1x", label: "1x", ms: 900 },
  { id: "2x", label: "2x", ms: 450 },
] as const;

export function OverReplayModal({
  title,
  balls,
  onClose,
}: OverReplayModalProps) {
  // Always replay strictly ascending, deduplicated by seq.
  const orderedBalls = useMemo(() => {
    const map = new Map<number, BallRecord>();
    for (const b of balls) map.set(b.seq, b);
    return [...map.values()].sort((a, b) => a.seq - b.seq);
  }, [balls]);

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speedMs, setSpeedMs] = useState<number>(900);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPlaying(false);
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setPlaying(false);
        setIndex((i) => Math.min(orderedBalls.length - 1, i + 1));
      } else if (e.key === " " && (e.target as HTMLElement)?.tagName !== "BUTTON") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, orderedBalls.length]);

  useEffect(() => {
    if (!playing || orderedBalls.length === 0) return;
    if (index >= orderedBalls.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIndex((i) => Math.min(orderedBalls.length - 1, i + 1));
    }, speedMs);
    return () => window.clearTimeout(timer);
  }, [playing, index, orderedBalls.length, speedMs]);

  const current = orderedBalls[index];
  if (!current) return null;
  const badge = getBallBadge(current);
  const slice = orderedBalls.slice(0, index + 1);
  const runningRuns = slice.reduce((s, b) => s + ballTotalRuns(b), 0);
  const runningWkts = slice.filter((b) => b.isWicket).length;
  const runningLegal = slice.filter((b) => isBallLegal(b.extraType)).length;
  const progressPct =
    orderedBalls.length <= 1
      ? 100
      : Math.round(((index + 1) / orderedBalls.length) * 100);
  const isHighlight =
    current.isWicket || current.batterRuns === 4 || current.batterRuns === 6;

  return (
    <motion.div
      variants={modalOverlayVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        variants={modalPanelVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-md border border-[#2A323B] bg-[#11151A]"
      >
        <div className="flex items-center justify-between border-b border-[#2A323B] bg-[#171C22] px-4 py-3">
          <div>
            <p className="text-[9px] font-bold tracking-widest text-[#C5F45B] uppercase">
              Persisted Delivery Replay Studio
            </p>
            <h2 className="font-display text-lg font-bold tracking-wide text-[#F5F7FA] uppercase">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close replay"
            className="border border-[#2A323B] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Replay Progress Bar */}
        <div className="h-1 w-full bg-[#090B0E]">
          <div
            className={`h-full transition-all duration-200 ${
              current.isWicket ? "bg-[#FF7438]" : "bg-[#C5F45B]"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-[#929BA7]">
            <span>
              Ball {index + 1} / {orderedBalls.length} · seq #{current.seq}
            </span>
            <span className="font-semibold text-[#C5F45B]">
              +{runningRuns}r · {runningWkts}w ({runningLegal} legal)
            </span>
          </div>

          <motion.div
            key={current.seq}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.16 }}
            className={`flex items-start gap-3 border bg-[#171C22] p-3 ${
              current.isWicket
                ? "border-[#FF7438]"
                : isHighlight
                  ? "border-[#C5F45B]/80"
                  : "border-[#2A323B]"
            }`}
          >
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center border font-display text-2xl tabular-nums ${badge.cls}`}
            >
              {badge.code}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="text-xs font-semibold text-[#F5F7FA]">
                  {current.over}.{current.ballNumber} · {current.bowler} to{" "}
                  {current.batter}
                </p>
                {isHighlight && (
                  <span
                    className={`px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase ${
                      current.isWicket
                        ? "bg-[#FF7438] text-[#090B0E]"
                        : "bg-[#C5F45B] text-[#090B0E]"
                    }`}
                  >
                    {current.isWicket ? "Wicket" : "Boundary"}
                  </span>
                )}
              </div>
              <p
                className={`font-display text-base font-bold uppercase ${
                  current.isWicket ? "text-[#FF7438]" : "text-[#C5F45B]"
                }`}
              >
                {describeBallOutcome(current)}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#929BA7]">
                {current.commentary ?? badge.label}
              </p>
            </div>
          </motion.div>

          {/* Delivery Timeline Chips */}
          <div className="mt-3 flex flex-wrap gap-1">
            {orderedBalls.map((b, i) => {
              const bd = getBallBadge(b);
              return (
                <button
                  key={b.seq}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setIndex(i);
                  }}
                  aria-label={`Jump to seq ${b.seq}`}
                  className={`h-7 min-w-[2rem] border px-1 font-display text-xs tabular-nums transition-colors ${
                    i === index
                      ? "border-[#C5F45B] bg-[#C5F45B] text-[#090B0E]"
                      : i < index
                        ? bd.cls
                        : "border-[#2A323B] bg-[#171C22] text-[#929BA7]"
                  }`}
                >
                  {bd.code}
                </button>
              );
            })}
          </div>

          {/* Speed selector + transport controls */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#2A323B] pt-3">
            <div className="flex items-center gap-1" role="group" aria-label="Replay speed">
              {SPEEDS.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setSpeedMs(sp.ms)}
                  aria-pressed={speedMs === sp.ms}
                  className={`border px-2 py-1 text-[10px] font-bold tabular-nums uppercase ${
                    speedMs === sp.ms
                      ? "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                      : "border-[#2A323B] bg-[#171C22] text-[#929BA7]"
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-[#65707D]">
              Keys: ←/→ step · Esc close
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setIndex((i) => Math.max(0, i - 1));
                }}
                disabled={index === 0}
                aria-label="Previous ball"
                className="inline-flex items-center justify-center border border-[#2A323B] bg-[#171C22] p-1.5 text-[#F5F7FA] hover:border-[#C5F45B] disabled:opacity-40"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (index >= orderedBalls.length - 1) setIndex(0);
                  setPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 border border-[#C5F45B] bg-[#C5F45B] px-3 py-1.5 text-xs font-bold tracking-wider text-[#090B0E] uppercase"
              >
                {playing ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {playing ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setIndex((i) => Math.min(orderedBalls.length - 1, i + 1));
                }}
                disabled={index >= orderedBalls.length - 1}
                aria-label="Next ball"
                className="inline-flex items-center justify-center border border-[#2A323B] bg-[#171C22] p-1.5 text-[#F5F7FA] hover:border-[#C5F45B] disabled:opacity-40"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIndex(0);
                  setPlaying(true);
                }}
                aria-label="Reset replay"
                className="inline-flex items-center gap-1 border border-[#2A323B] bg-[#171C22] px-2 py-1.5 text-xs text-[#F5F7FA] hover:border-[#C5F45B]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="border border-[#2A323B] px-3 py-1.5 text-xs text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
            >
              Back to Live
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
