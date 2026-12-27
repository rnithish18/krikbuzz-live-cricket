import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Sparkles } from "lucide-react";
import { ballTotalRuns, isBallLegal, type BallRecord } from "@krikbuzz/shared";
import { modalOverlayVariants, modalPanelVariants } from "../motion/motionTokens";
import { describeBallOutcome, getBallBadge } from "./ballFormat";

interface BallDetailSheetProps {
  ball: BallRecord | null;
  onClose: () => void;
}

export function BallDetailSheet({ ball, onClose }: BallDetailSheetProps) {
  useEffect(() => {
    if (!ball) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ball, onClose]);

  const badge = ball ? getBallBadge(ball) : null;
  const total = ball ? ballTotalRuns(ball) : 0;
  const legal = ball ? isBallLegal(ball.extraType) : true;

  return (
    <AnimatePresence>
    {ball && badge && (
    <motion.div
      key="ball-detail-overlay"
      variants={modalOverlayVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Ball detail seq ${ball.seq}`}
    >
      <motion.div
        variants={modalPanelVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-md border border-[#272E37] bg-[#11151A]"
      >
        <div className="flex items-center justify-between border-b border-[#272E37] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="font-display text-lg font-bold tracking-wide text-[#F5F7FA] uppercase">
              Over {ball.over}.{ball.ballNumber}
            </span>
            <span className="border border-[#272E37] px-1.5 py-0.5 text-[10px] tabular-nums text-[#929BA7]">
              SEQ #{ball.seq} · CYCLE {ball.cycle}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ball detail"
            className="border border-[#272E37] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center gap-3 border border-[#272E37] bg-[#171C22] p-3">
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center border font-display text-2xl tabular-nums ${badge.cls}`}
            >
              {badge.code}
            </span>
            <div>
              <p className="font-display text-lg font-bold tracking-wide text-[#C5F45B] uppercase">
                {describeBallOutcome(ball)}
              </p>
              <p className="text-xs text-[#F5F7FA]">
                {ball.bowler} to {ball.batter} (non-striker: {ball.nonStriker})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
            <div className="border border-[#272E37] bg-[#171C22] py-2">
              <span className="block text-[10px] text-[#929BA7] uppercase">Total Runs</span>
              <span className="font-display text-xl font-bold text-[#F5F7FA]">{total}</span>
            </div>
            <div className="border border-[#272E37] bg-[#171C22] py-2">
              <span className="block text-[10px] text-[#929BA7] uppercase">Bat / Ext</span>
              <span className="font-display text-xl font-bold text-[#F5F7FA]">
                {ball.batterRuns} / {ball.extraRuns}
              </span>
            </div>
            <div className="border border-[#272E37] bg-[#171C22] py-2">
              <span className="block text-[10px] text-[#929BA7] uppercase">Legal Ball</span>
              <span className="font-display text-xl font-bold text-[#F5F7FA]">
                {legal ? "YES" : "NO"}
              </span>
            </div>
          </div>

          <div className="border border-[#272E37] bg-[#171C22] p-3 text-xs">
            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
              <span>Commentary</span>
              {ball.commentarySource === "LLM" && (
                <span className="inline-flex items-center gap-0.5 text-[#C5F45B]">
                  <Sparkles className="h-3 w-3" />
                  AI Upgraded
                </span>
              )}
            </div>
            <p className="leading-relaxed text-[#F5F7FA]">
              {ball.commentary ?? badge.label}
            </p>
          </div>
        </div>
      </motion.div>
    </motion.div>
    )}
    </AnimatePresence>
  );
}
