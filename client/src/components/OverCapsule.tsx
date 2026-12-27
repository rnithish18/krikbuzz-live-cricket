import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  Lock,
  CheckCircle2,
  Target,
  BarChart3,
  Play,
  ArrowRight,
} from "lucide-react";
import {
  BALLS_PER_OVER,
  OVER_START,
  PREDICTION_BUCKETS,
  ballTotalRuns,
  isBallLegal,
  type BallRecord,
  type MatchScorecard,
  type MatchSummary,
  type PredictionBucket,
  type PublicUser,
} from "@krikbuzz/shared";
import { api, ApiError } from "../api/client";
import { BROADCAST_EASE, SCORE_SPRING, SNAPPY_SPRING } from "../motion/motionTokens";
import { getBallBadge } from "./ballFormat";

interface OverCapsuleProps {
  match: MatchSummary;
  scorecard: MatchScorecard;
  user: PublicUser | null;
  token: string | null;
  lastLiveSeq?: number | null;
  onRequireAuth: () => void;
  onOpenBall: (ball: BallRecord) => void;
  onReplayOver?: (overNum: number, overBalls: BallRecord[]) => void;
}

export function OverCapsule({
  match,
  scorecard,
  user,
  token,
  lastLiveSeq = null,
  onRequireAuth,
  onOpenBall,
  onReplayOver,
}: OverCapsuleProps) {
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const inn = scorecard.current;
  const currentOverNum = inn
    ? inn.ballsInOver === 0 && inn.legalBalls > 0
      ? inn.completedOvers
      : inn.completedOvers + OVER_START
    : OVER_START;
  const currentOverSummary =
    inn?.overs.find((o) => o.over === currentOverNum) ?? null;

  const allOverBalls = currentOverSummary?.balls ?? [];
  const legalBallsInOver = allOverBalls.filter((b) => isBallLegal(b.extraType));
  const extraBallsInOver = allOverBalls.filter((b) => !isBallLegal(b.extraType));
  const overRuns = allOverBalls.reduce((s, b) => s + ballTotalRuns(b), 0);
  const overWickets = allOverBalls.filter((b) => b.isWicket).length;
  const overComplete = legalBallsInOver.length >= BALLS_PER_OVER;

  // Target over for prediction: next unbowled over; in innings 2, also offer next-cycle Over 1!
  const inInnings2 = scorecard.currentInnings === 2;
  const nextSameInningsOver = currentOverNum + 1;
  const isInningsTransition =
    !inInnings2 &&
    (nextSameInningsOver > match.oversPerInnings || scorecard.wickets >= 10);
  const isCycleTransition =
    inInnings2 &&
    (nextSameInningsOver > match.oversPerInnings ||
      scorecard.wickets >= 10 ||
      (scorecard.target !== null && scorecard.totalRuns >= scorecard.target));

  const defaultTarget =
    nextSameInningsOver > match.oversPerInnings
      ? inInnings2
        ? {
            cycle: scorecard.cycle + 1,
            innings: 1,
            over: OVER_START,
            label: `Cycle ${scorecard.cycle + 1} · Inn 1 Ov ${OVER_START}`,
          }
        : {
            cycle: scorecard.cycle,
            innings: 2,
            over: OVER_START,
            label: `Inn 2 · Ov ${OVER_START}`,
          }
      : {
          cycle: scorecard.cycle,
          innings: scorecard.currentInnings,
          over: nextSameInningsOver,
          label: `Inn ${scorecard.currentInnings} · Ov ${nextSameInningsOver}`,
        };

  const [pickNextCycle, setPickNextCycle] = useState(false);
  const canPickNextCycle = inInnings2 && nextSameInningsOver <= match.oversPerInnings;
  const activeTarget =
    canPickNextCycle && pickNextCycle
      ? {
          cycle: scorecard.cycle + 1,
          innings: 1,
          over: OVER_START,
          label: `Cycle ${scorecard.cycle + 1} · Inn 1 Ov ${OVER_START}`,
        }
      : defaultTarget;
  const targetKey = `${activeTarget.cycle}:${activeTarget.innings}:${activeTarget.over}`;

  useEffect(() => {
    setFeedback(null);
  }, [targetKey]);

  useEffect(() => {
    if (!canPickNextCycle) setPickNextCycle(false);
  }, [canPickNextCycle]);

  const { data: myPredictionsData } = useQuery({
    queryKey: ["my-predictions", match.id, user?.id],
    queryFn: () => api.getMyPredictions(match.id, token!),
    enabled: Boolean(user && token),
    refetchInterval: 10_000,
  });

  const activePred = myPredictionsData?.predictions.find(
    (p) =>
      p.cycle === activeTarget.cycle &&
      p.innings === activeTarget.innings &&
      p.over === activeTarget.over
  );

  const { data: crowdCurrent } = useQuery({
    queryKey: [
      "crowd-meter",
      match.id,
      scorecard.cycle,
      scorecard.currentInnings,
      currentOverNum,
    ],
    queryFn: () =>
      api.getCrowdMeter(
        match.id,
        scorecard.cycle,
        scorecard.currentInnings,
        currentOverNum
      ),
    enabled: currentOverSummary !== null,
    refetchInterval: 8_000,
  });

  const handlePredict = async (bucket: PredictionBucket) => {
    setFeedback(null);
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    try {
      await api.submitPrediction(
        match.id,
        activeTarget.innings,
        activeTarget.over,
        bucket,
        token
      );
      setFeedback({
        kind: "ok",
        text: `Locked in ${bucket} runs for ${activeTarget.label}.`,
      });
      await queryClient.invalidateQueries({
        queryKey: ["my-predictions", match.id, user.id],
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not submit prediction. Try again.";
      setFeedback({ kind: "err", text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Over Capsule 2.0: 6 legal slots + progress bar + separate extras + Replay button */}
      <div className="rounded-xl border border-[#29333E] bg-[#151B22] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
              Over {currentOverNum} Capsule
            </span>
            {allOverBalls.length > 0 && (
              <motion.span
                key={`${currentOverNum}-${overRuns}-${overComplete}`}
                initial={{ opacity: 0.6, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={SNAPPY_SPRING}
                className={`border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  overComplete
                    ? "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                    : "border-[#2A323B] bg-[#11151A] text-[#C5F45B]"
                }`}
              >
                {overComplete && overRuns === 0
                  ? "MAIDEN"
                  : `${overRuns}r${overWickets > 0 ? ` · ${overWickets}w` : ""}`}
              </motion.span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {onReplayOver && allOverBalls.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onReplayOver(
                    currentOverNum,
                    [...allOverBalls].sort((a, b) => a.seq - b.seq)
                  )
                }
                aria-label={`Replay Over ${currentOverNum}`}
                className="inline-flex items-center gap-1 border border-[#2A323B] bg-[#11151A] px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#C5F45B] uppercase transition-colors hover:border-[#C5F45B]"
              >
                <Play className="h-2.5 w-2.5" aria-hidden="true" />
                Replay
              </button>
            )}
            <span className="inline-flex items-center gap-1 border border-[#2A323B] bg-[#11151A] px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#FF7438] uppercase">
              <Lock className="h-3 w-3" aria-hidden="true" />
              {currentOverSummary ? "LOCKED" : "OPEN"}
            </span>
          </div>
        </div>

        {/* Legal-ball progress track (GPU scaleX transform) */}
        <div
          className="mb-2 h-1 w-full overflow-hidden bg-[#11151A]"
          aria-label={`${legalBallsInOver.length} of ${BALLS_PER_OVER} legal balls bowled`}
        >
          <motion.div
            animate={{
              scaleX: Math.min(1, legalBallsInOver.length / BALLS_PER_OVER),
            }}
            transition={{ duration: 0.28, ease: BROADCAST_EASE }}
            className={`h-full origin-left ${
              overComplete ? "bg-[#C5F45B]" : "bg-[#C5F45B]/75"
            }`}
          />
        </div>

        {/* 6 legal ball slots */}
        <div
          className="grid grid-cols-6 gap-1.5"
          role="list"
          aria-label={`Over ${currentOverNum} legal deliveries`}
        >
          {Array.from({ length: BALLS_PER_OVER }, (_, idx) => {
            const ball = legalBallsInOver[idx];
            const badge = ball ? getBallBadge(ball) : null;
            const isFresh = ball !== undefined && ball.seq === lastLiveSeq;
            const freshRing =
              isFresh && ball
                ? ball.isWicket || ball.batterRuns === 4
                  ? "ring-2 ring-[#FF7438]"
                  : ball.batterRuns === 6
                    ? "ring-2 ring-[#C5F45B]"
                    : "ring-1 ring-[#F5F7FA]/60"
                : "";
            return (
              <div key={idx} role="listitem">
                {ball && badge ? (
                  <motion.button
                    key={ball.seq}
                    initial={{ opacity: 0, scale: 0.78 }}
                    animate={{ opacity: 1, scale: isFresh ? [1, 1.09, 1] : 1 }}
                    whileTap={{ scale: 0.94 }}
                    transition={SCORE_SPRING}
                    type="button"
                    onClick={() => onOpenBall(ball)}
                    aria-label={`Ball ${currentOverNum}.${idx + 1}: ${badge.label}`}
                    className={`flex h-10 w-full flex-col items-center justify-center border font-display text-lg leading-none tabular-nums transition-transform hover:scale-[1.04] ${badge.cls} ${freshRing}`}
                  >
                    <span>{badge.code}</span>
                    <span className="font-sans text-[9px] font-normal opacity-80">
                      .{idx + 1}
                    </span>
                  </motion.button>
                ) : (
                  <div
                    className="flex h-10 w-full items-center justify-center border border-dashed border-[#2A323B] bg-[#11151A] font-sans text-[10px] tabular-nums text-[#65707D]"
                    aria-label={`Slot ${idx + 1} pending`}
                  >
                    .{idx + 1}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Separate extras tray */}
        {extraBallsInOver.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#2A323B] pt-2">
            <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
              Extras ({extraBallsInOver.length}):
            </span>
            {extraBallsInOver.map((b) => {
              const badge = getBallBadge(b);
              return (
                <button
                  key={b.seq}
                  type="button"
                  onClick={() => onOpenBall(b)}
                  className={`border px-1.5 py-0.5 text-[10px] tabular-nums transition-colors hover:border-[#F5F7FA] ${badge.cls}`}
                  aria-label={`${badge.label}, seq ${b.seq}`}
                >
                  {badge.code}
                </button>
              );
            })}
          </div>
        )}

        {/* Innings / Cycle transition banner */}
        {(isInningsTransition || isCycleTransition) && (
          <div className="mt-2 flex items-center justify-between gap-2 border border-[#C5F45B]/50 bg-[#C5F45B]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#C5F45B]">
            <span className="inline-flex items-center gap-1.5">
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {isCycleTransition
                ? `Cycle ${scorecard.cycle} concluding — Cycle ${scorecard.cycle + 1} Inn 1 Ov 1 open`
                : `Innings 1 concluding — Inn 2 Ov 1 open`}
            </span>
          </div>
        )}

        {/* Crowd Meter — strictly revealed ONLY after lock */}
        <div className="mt-3 border-t border-[#2A323B] pt-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold tracking-wider uppercase">
            <span className="inline-flex items-center gap-1 text-[#929BA7]">
              <BarChart3 className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
              Crowd Meter · Ov {currentOverNum}
            </span>
            <span className="tabular-nums text-[#929BA7]">
              {crowdCurrent?.locked
                ? `${crowdCurrent.total} pick${crowdCurrent.total === 1 ? "" : "s"}`
                : "Hidden until lock"}
            </span>
          </div>

          {crowdCurrent?.locked && crowdCurrent.buckets ? (
            crowdCurrent.total === 0 ? (
              <p className="text-[11px] text-[#929BA7]">
                No fan predictions recorded for this over.
              </p>
            ) : (
              <div className="space-y-1.5">
                {PREDICTION_BUCKETS.map((b) => {
                  const count = crowdCurrent.buckets![b] ?? 0;
                  const pct = Math.round((count / crowdCurrent.total) * 100);
                  return (
                    <div
                      key={b}
                      className="grid grid-cols-[44px_1fr_42px] items-center gap-2 text-[11px] tabular-nums"
                    >
                      <span className="font-semibold text-[#F5F7FA]">{b}</span>
                      <div className="h-2 w-full bg-[#11151A]">
                        <div
                          className="h-full bg-[#C5F45B] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-right text-[#929BA7]">{pct}%</span>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <p className="flex items-center gap-1.5 text-[11px] text-[#929BA7]">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Split reveals automatically once first ball lands.
            </p>
          )}
        </div>
      </div>

      {/* Upcoming Over Prediction Card */}
      <div className="rounded-xl border border-[#29333E] bg-[#151B22] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-display text-base font-bold tracking-wide text-[#C5F45B] uppercase">
            <Target className="h-4 w-4" aria-hidden="true" />
            Predict {activeTarget.label}
          </span>
          {canPickNextCycle && (
            <button
              type="button"
              onClick={() => setPickNextCycle((v) => !v)}
              className="border border-[#2A323B] bg-[#11151A] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#F5F7FA] uppercase hover:border-[#C5F45B]"
            >
              {pickNextCycle ? "Switch to next over" : "Predict Cycle +1 Ov 1"}
            </button>
          )}
        </div>

        <p className="mb-2.5 text-[11px] text-[#929BA7]">
          Exact bucket: 10 pts · Adjacent: 3 pts · Extras count. Locks on first delivery.
        </p>

        <AnimatePresence mode="wait">
          {activePred ? (
            <motion.div
              key={`pred-${activePred.id}`}
              initial={{ opacity: 0, scale: 0.96, y: 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={SNAPPY_SPRING}
              className="flex items-center justify-between border border-[#C5F45B]/60 bg-[#C5F45B]/12 px-3 py-2 text-xs"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#C5F45B]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Submitted: {activePred.bucket} runs
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase text-[#F5F7FA]">
                <Lock className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
                {activePred.status}
              </span>
            </motion.div>
          ) : (
            <motion.div
              key={`pick-${targetKey}`}
              initial={{ opacity: 0.6, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.16, ease: BROADCAST_EASE }}
              className="grid grid-cols-3 gap-2"
            >
              {PREDICTION_BUCKETS.map((bucket) => (
                <motion.button
                  key={bucket}
                  type="button"
                  disabled={submitting}
                  whileTap={{ scale: 0.95 }}
                  whileHover={{ y: -1 }}
                  transition={SNAPPY_SPRING}
                  onClick={() => handlePredict(bucket)}
                  className="border border-[#2A323B] bg-[#11151A] py-2.5 font-display text-lg font-bold tracking-wide tabular-nums text-[#F5F7FA] transition-colors hover:border-[#C5F45B] hover:bg-[#C5F45B] hover:text-[#090B0E] disabled:opacity-50"
                >
                  {bucket}
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {feedback && (
          <p
            role="status"
            className={`mt-2 text-xs ${
              feedback.kind === "ok" ? "text-[#C5F45B]" : "text-[#FF7438]"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Compact circular OVER X.Y delivery strip matching the broadcast hero layout.
 */
export function OverCircularStrip({
  scorecard,
  lastLiveSeq = null,
  onOpenBall,
  onReplayOver,
}: {
  scorecard: MatchScorecard;
  lastLiveSeq?: number | null;
  onOpenBall: (ball: BallRecord) => void;
  onReplayOver?: (overNum: number, overBalls: BallRecord[]) => void;
}) {
  const inn = scorecard.current;
  const currentOverNum = inn
    ? inn.ballsInOver === 0 && inn.legalBalls > 0
      ? inn.completedOvers
      : inn.completedOvers + OVER_START
    : OVER_START;
  const currentOverSummary =
    inn?.overs.find((o) => o.over === currentOverNum) ?? null;
  const allOverBalls = currentOverSummary?.balls ?? [];
  const overRuns = allOverBalls.reduce((s, b) => s + ballTotalRuns(b), 0);
  const legalCount = allOverBalls.filter((b) => isBallLegal(b.extraType)).length;
  const overDone = legalCount >= BALLS_PER_OVER;

  return (
    <div
      className={`flex flex-col justify-between rounded-xl border bg-[#151B22] p-3.5 transition-colors duration-300 lg:h-full ${
        overDone ? "border-[#C5F45B]/60" : "border-[#29333E]"
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <motion.span
            key={scorecard.oversDisplay}
            initial={{ opacity: 0.65, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: BROADCAST_EASE }}
            className="font-display text-lg font-extrabold tracking-wide text-[#F5F7FA] uppercase tabular-nums"
          >
            Over {scorecard.oversDisplay}
          </motion.span>
          {allOverBalls.length > 0 && (
            <motion.span
              key={`${currentOverNum}-${overRuns}-${overDone}`}
              initial={{ scale: 0.9, opacity: 0.7 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={SNAPPY_SPRING}
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                overDone && overRuns === 0
                  ? "bg-[#C5F45B] text-[#080A0D]"
                  : "bg-[#1D252E] text-[#C5F45B]"
              }`}
            >
              {overDone && overRuns === 0 ? "MAIDEN" : `${overRuns} runs`}
            </motion.span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {onReplayOver && allOverBalls.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onReplayOver(
                  currentOverNum,
                  [...allOverBalls].sort((a, b) => a.seq - b.seq)
                )
              }
              aria-label={`Replay Over ${currentOverNum}`}
              className="inline-flex items-center gap-1 rounded-full border border-[#29333E] bg-[#10141A] px-2 py-0.5 text-[10px] font-semibold text-[#C5F45B] uppercase transition-colors hover:border-[#C5F45B]"
            >
              <Play className="h-2.5 w-2.5" aria-hidden="true" />
              Replay
            </button>
          )}
          <span className="inline-flex items-center gap-1 rounded-full border border-[#29333E] bg-[#10141A] px-2 py-0.5 text-[9px] font-bold text-[#FF7438] uppercase">
            <Lock className="h-2.5 w-2.5" aria-hidden="true" />
            {currentOverSummary ? "LOCKED" : "OPEN"}
          </span>
        </div>
      </div>

      {/* Circular delivery pills */}
      <div className="flex flex-wrap items-center gap-2" role="list" aria-label={`Over ${currentOverNum} deliveries`}>
        {allOverBalls.length === 0 ? (
          Array.from({ length: BALLS_PER_OVER }, (_, idx) => (
            <span
              key={idx}
              role="listitem"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-[#29333E] bg-[#10141A] text-[10px] tabular-nums text-[#667382]"
            >
              .{idx + 1}
            </span>
          ))
        ) : (
          <>
            {allOverBalls.map((ball) => {
              const badge = getBallBadge(ball);
              const isFresh = ball.seq === lastLiveSeq;
              const ringCls = isFresh
                ? ball.isWicket || ball.batterRuns === 4
                  ? "ring-2 ring-[#FF7438]"
                  : ball.batterRuns === 6
                    ? "ring-2 ring-[#C5F45B]"
                    : "ring-1 ring-[#F5F7FA]/70"
                : "";
              return (
                <motion.button
                  key={ball.seq}
                  role="listitem"
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: isFresh ? [1, 1.14, 1] : 1 }}
                  whileTap={{ scale: 0.92 }}
                  transition={SCORE_SPRING}
                  type="button"
                  onClick={() => onOpenBall(ball)}
                  aria-label={`Ball ${ball.over}.${ball.ballNumber}: ${badge.label}`}
                  className={`inline-flex h-9 min-w-[2.25rem] items-center justify-center rounded-full border px-1.5 font-display text-base leading-none font-bold tabular-nums transition-transform hover:scale-105 ${badge.cls} ${ringCls}`}
                >
                  {badge.code}
                </motion.button>
              );
            })}
            {Array.from(
              { length: Math.max(0, BALLS_PER_OVER - legalCount) },
              (_, idx) => (
                <span
                  key={`slot-${idx}`}
                  role="listitem"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-[#29333E] bg-[#10141A] text-[10px] tabular-nums text-[#667382]"
                >
                  .{legalCount + idx + 1}
                </span>
              )
            )}
          </>
        )}
      </div>

      {/* Slim progress footer */}
      <div className="mt-3 flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#10141A]">
          <motion.div
            animate={{ scaleX: Math.min(1, legalCount / BALLS_PER_OVER) }}
            transition={{ duration: 0.28, ease: BROADCAST_EASE }}
            className="h-full origin-left rounded-full bg-[#C5F45B]"
          />
        </div>
        <span className="text-[10px] tabular-nums text-[#667382]">
          {legalCount}/{BALLS_PER_OVER} legal
        </span>
      </div>
    </div>
  );
}
