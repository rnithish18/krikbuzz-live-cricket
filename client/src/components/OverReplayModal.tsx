import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, SkipForward, X } from "lucide-react";
import type { BallRecord } from "@krikbuzz/shared";
import { describeBallOutcome, getBallBadge } from "./ballFormat";

interface OverReplayModalProps {
  title: string;
  balls: BallRecord[];
  onClose: () => void;
}

export function OverReplayModal({
  title,
  balls,
  onClose,
}: OverReplayModalProps) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!playing || balls.length === 0) return;
    if (index >= balls.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIndex((i) => Math.min(balls.length - 1, i + 1));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [playing, index, balls.length]);

  const current = balls[index];
  if (!current) return null;
  const badge = getBallBadge(current);
  const runningRuns = balls
    .slice(0, index + 1)
    .reduce((s, b) => s + b.batterRuns + b.extraRuns, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md border border-[#272E37] bg-[#11151A]">
        <div className="flex items-center justify-between border-b border-[#272E37] px-4 py-3">
          <h2 className="font-display text-lg font-bold tracking-wide text-[#F5F7FA] uppercase">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close replay"
            className="border border-[#272E37] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          <div className="mb-3 flex items-center justify-between text-xs tabular-nums text-[#929BA7]">
            <span>
              Ball {index + 1} / {balls.length} · seq #{current.seq}
            </span>
            <span className="font-semibold text-[#C5F45B]">
              +{runningRuns} runs in sequence
            </span>
          </div>

          <div className="flex items-center gap-3 border border-[#272E37] bg-[#171C22] p-3">
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center border font-display text-2xl tabular-nums ${badge.cls}`}
            >
              {badge.code}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F5F7FA]">
                {current.over}.{current.ballNumber} · {current.bowler} to{" "}
                {current.batter}
              </p>
              <p className="font-display text-base font-bold uppercase text-[#C5F45B]">
                {describeBallOutcome(current)}
              </p>
              <p className="mt-0.5 text-xs text-[#929BA7]">
                {current.commentary ?? badge.label}
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1">
            {balls.map((b, i) => {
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
                  className={`h-7 min-w-[2rem] border px-1 font-display text-xs tabular-nums ${
                    i === index
                      ? "border-[#C5F45B] bg-[#C5F45B] text-[#090B0E]"
                      : i < index
                        ? bd.cls
                        : "border-[#272E37] bg-[#171C22] text-[#929BA7]"
                  }`}
                >
                  {bd.code}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (index >= balls.length - 1) setIndex(0);
                  setPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 border border-[#C5F45B] bg-[#C5F45B] px-3 py-1.5 text-xs font-bold tracking-wider text-[#090B0E] uppercase"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setIndex((i) => Math.min(balls.length - 1, i + 1));
                }}
                className="inline-flex items-center gap-1 border border-[#272E37] bg-[#171C22] px-2.5 py-1.5 text-xs text-[#F5F7FA] hover:border-[#C5F45B]"
              >
                <SkipForward className="h-3.5 w-3.5" />
                Step
              </button>
              <button
                type="button"
                onClick={() => {
                  setIndex(0);
                  setPlaying(true);
                }}
                className="inline-flex items-center gap-1 border border-[#272E37] bg-[#171C22] px-2.5 py-1.5 text-xs text-[#F5F7FA] hover:border-[#C5F45B]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="border border-[#272E37] px-3 py-1.5 text-xs text-[#929BA7] hover:text-[#F5F7FA]"
            >
              Back to Live
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
