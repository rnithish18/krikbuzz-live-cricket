import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, CheckCircle2, Target, BarChart3 } from "lucide-react";
import {
  BALLS_PER_OVER,
  OVER_START,
  PREDICTION_BUCKETS,
  isBallLegal,
  type BallRecord,
  type MatchScorecard,
  type MatchSummary,
  type PredictionBucket,
  type PublicUser,
} from "@krikbuzz/shared";
import { api, ApiError } from "../api/client";
import { getBallBadge } from "./ballFormat";

interface OverCapsuleProps {
  match: MatchSummary;
  scorecard: MatchScorecard;
  user: PublicUser | null;
  token: string | null;
  onRequireAuth: () => void;
  onOpenBall: (ball: BallRecord) => void;
}

export function OverCapsule({
  match,
  scorecard,
  user,
  token,
  onRequireAuth,
  onOpenBall,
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

  const legalBallsInOver = (currentOverSummary?.balls ?? []).filter((b) =>
    isBallLegal(b.extraType)
  );
  const extraBallsInOver = (currentOverSummary?.balls ?? []).filter(
    (b) => !isBallLegal(b.extraType)
  );

  // Target over for prediction: next unbowled over; in innings 2 final over (or any time in inn 2),
  // also offer next-cycle Over 1!
  const inInnings2 = scorecard.currentInnings === 2;
  const nextSameInningsOver = currentOverNum + 1;
  const defaultTarget =
    nextSameInningsOver > match.oversPerInnings
      ? inInnings2
        ? { cycle: scorecard.cycle + 1, innings: 1, over: OVER_START, label: `Cycle ${scorecard.cycle + 1} · Inn 1 Ov ${OVER_START}` }
        : { cycle: scorecard.cycle, innings: 2, over: OVER_START, label: `Inn 2 · Ov ${OVER_START}` }
      : { cycle: scorecard.cycle, innings: scorecard.currentInnings, over: nextSameInningsOver, label: `Inn ${scorecard.currentInnings} · Ov ${nextSameInningsOver}` };

  const [pickNextCycle, setPickNextCycle] = useState(false);
  const canPickNextCycle = inInnings2 && nextSameInningsOver <= match.oversPerInnings;
  const activeTarget =
    canPickNextCycle && pickNextCycle
      ? { cycle: scorecard.cycle + 1, innings: 1, over: OVER_START, label: `Cycle ${scorecard.cycle + 1} · Inn 1 Ov ${OVER_START}` }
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

  // Crowd Meter is fetched for the CURRENT (already-locked) over!
  const { data: crowdCurrent } = useQuery({
    queryKey: ["crowd-meter", match.id, scorecard.cycle, scorecard.currentInnings, currentOverNum],
    queryFn: () =>
      api.getCrowdMeter(match.id, scorecard.cycle, scorecard.currentInnings, currentOverNum),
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
      {/* Over Capsule: 6 legal slots + separate extras */}
      <div className="border border-[#272E37] bg-[#171C22] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
            Over {currentOverNum} Capsule
          </span>
          <span className="inline-flex items-center gap-1 border border-[#272E37] bg-[#11151A] px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#FF7438] uppercase">
            <Lock className="h-3 w-3" aria-hidden="true" />
            {currentOverSummary ? "LOCKED" : "OPEN"}
          </span>
        </div>

        {/* 6 legal ball slots */}
        <div className="grid grid-cols-6 gap-1.5" role="list" aria-label={`Over ${currentOverNum} legal deliveries`}>
          {Array.from({ length: BALLS_PER_OVER }, (_, idx) => {
            const ball = legalBallsInOver[idx];
            const badge = ball ? getBallBadge(ball) : null;
            return (
              <div key={idx} role="listitem">
                {ball && badge ? (
                  <button
                    type="button"
                    onClick={() => onOpenBall(ball)}
                    aria-label={`Ball ${currentOverNum}.${idx + 1}: ${badge.label}`}
                    className={`flex h-10 w-full flex-col items-center justify-center border font-display text-lg leading-none tabular-nums transition-transform hover:scale-[1.03] ${badge.cls}`}
                  >
                    <span>{badge.code}</span>
                    <span className="font-sans text-[9px] font-normal opacity-80">
                      .{idx + 1}
                    </span>
                  </button>
                ) : (
                  <div
                    className="flex h-10 w-full items-center justify-center border border-dashed border-[#272E37] bg-[#11151A] font-sans text-[10px] tabular-nums text-[#929BA7]"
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
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#272E37] pt-2">
            <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
              Extras:
            </span>
            {extraBallsInOver.map((b) => {
              const badge = getBallBadge(b);
              return (
                <button
                  key={b.seq}
                  type="button"
                  onClick={() => onOpenBall(b)}
                  className={`border px-1.5 py-0.5 text-[10px] tabular-nums ${badge.cls}`}
                  aria-label={`${badge.label}, seq ${b.seq}`}
                >
                  {badge.code}
                </button>
              );
            })}
          </div>
        )}

        {/* Crowd Meter — strictly revealed ONLY after lock */}
        <div className="mt-3 border-t border-[#272E37] pt-2.5">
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
                    <div key={b} className="grid grid-cols-[44px_1fr_42px] items-center gap-2 text-[11px] tabular-nums">
                      <span className="font-semibold text-[#F5F7FA]">{b}</span>
                      <div className="h-2 w-full bg-[#11151A]">
                        <div
                          className="h-full bg-[#C5F45B]"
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
      <div className="border border-[#272E37] bg-[#171C22] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-display text-base font-bold tracking-wide text-[#C5F45B] uppercase">
            <Target className="h-4 w-4" aria-hidden="true" />
            Predict {activeTarget.label}
          </span>
          {canPickNextCycle && (
            <button
              type="button"
              onClick={() => setPickNextCycle((v) => !v)}
              className="border border-[#272E37] bg-[#11151A] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#F5F7FA] uppercase hover:border-[#C5F45B]"
            >
              {pickNextCycle ? "Switch to next over" : "Predict Cycle +1 Ov 1"}
            </button>
          )}
        </div>

        <p className="mb-2.5 text-[11px] text-[#929BA7]">
          Exact bucket: 10 pts · Adjacent: 3 pts · Extras count. Locks on first delivery.
        </p>

        {activePred ? (
          <div className="flex items-center justify-between border border-[#C5F45B]/50 bg-[#C5F45B]/10 px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#C5F45B]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Submitted: {activePred.bucket} runs
            </span>
            <span className="text-[11px] uppercase text-[#F5F7FA]">
              {activePred.status}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {PREDICTION_BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                disabled={submitting}
                onClick={() => handlePredict(bucket)}
                className="border border-[#272E37] bg-[#11151A] py-2.5 font-display text-lg font-bold tracking-wide tabular-nums text-[#F5F7FA] transition-colors hover:border-[#C5F45B] hover:bg-[#C5F45B] hover:text-[#090B0E] disabled:opacity-50"
              >
                {bucket}
              </button>
            ))}
          </div>
        )}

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
