import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Award, CheckCircle2, Target, Trophy, Zap } from "lucide-react";
import type { BallRecord, MatchScorecard, MatchSummary, PublicUser } from "@krikbuzz/shared";
import { api, ApiError, type LeaderboardEntry } from "../api/client";
import { SectionHeader, XPProgressBar } from "./DesignPrimitives";
import { LeaderboardPanel } from "./LeaderboardPanel";
import { OverCapsule } from "./OverCapsule";

export function PredictXView({
  match,
  scorecard,
  user,
  token,
  leaderboard,
  leaderboardLoading,
  onRequireAuth,
  onOpenBall,
}: {
  match: MatchSummary;
  scorecard: MatchScorecard;
  user: PublicUser | null;
  token: string | null;
  leaderboard: LeaderboardEntry[];
  leaderboardLoading: boolean;
  onRequireAuth: () => void;
  onOpenBall: (ball: BallRecord) => void;
}) {
  const queryClient = useQueryClient();
  const [claimMsg, setClaimMsg] = useState<string | null>(null);
  const [boardTab, setBoardTab] = useState<"match" | "global">("match");

  const globalQuery = useQuery({
    queryKey: ["leaderboard-global"],
    queryFn: api.getGlobalLeaderboard,
    enabled: boardTab === "global",
  });

  const profileQuery = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: () => api.getProfile(token!),
    enabled: Boolean(user && token),
  });
  const myPredsQuery = useQuery({
    queryKey: ["my-predictions", match.id, user?.id],
    queryFn: () => api.getMyPredictions(match.id, token!),
    enabled: Boolean(user && token),
    refetchInterval: 10_000,
  });
  const challengesQuery = useQuery({
    queryKey: ["challenges", match.id, user?.id],
    queryFn: () => api.getChallenges(match.id, token),
    refetchInterval: 15_000,
  });

  const handleClaim = async (challengeId: string) => {
    if (!user || !token) return onRequireAuth();
    setClaimMsg(null);
    try {
      const res = await api.claimChallenge(match.id, challengeId, token);
      setClaimMsg(`Claimed +${res.xpAwarded} XP.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["challenges", match.id, user.id] }),
        queryClient.invalidateQueries({ queryKey: ["profile", user.id] }),
      ]);
    } catch (err) {
      setClaimMsg(err instanceof ApiError ? err.message : "Could not claim reward.");
    }
  };

  const profile = profileQuery.data?.profile;

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Free Skill Arena · Zero Real-Money Betting"
        title="PredictX & Progression"
      />

      {profile && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
          {[
            { label: "Total Points", val: profile.stats.totalPoints, tone: "text-[#C5F45B]" },
            { label: "Accuracy", val: `${profile.stats.accuracyPct}%`, tone: "text-[#F5F7FA]" },
            { label: "Exact / Scored", val: `${profile.stats.exactPredictions}/${profile.stats.scoredPredictions}`, tone: "text-[#F5F7FA]" },
            { label: "Current / Best Streak", val: `${profile.currentStreak} / ${profile.bestStreak}`, tone: "text-[#FF7438]" },
          ].map((stat) => (
            <div key={stat.label} className="border border-[#2A323B] bg-[#171C22] p-3">
              <span className="text-[10px] tracking-wider text-[#929BA7] uppercase">
                {stat.label}
              </span>
              <div className={`mt-0.5 font-display text-2xl font-extrabold ${stat.tone}`}>
                {stat.val}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Active Prediction + History */}
        <div className="space-y-4 lg:col-span-5">
          <OverCapsule
            match={match}
            scorecard={scorecard}
            user={user}
            token={token}
            onRequireAuth={onRequireAuth}
            onOpenBall={onOpenBall}
          />

          {/* Prediction History */}
          <div className="border border-[#2A323B] bg-[#171C22] p-3">
            <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase">
              <span className="inline-flex items-center gap-1.5 text-[#F5F7FA]">
                <Target className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
                My Prediction History
              </span>
              {profile && (
                <span className="tabular-nums text-[#C5F45B]">
                  Streak {profile.currentStreak} (Best {profile.bestStreak})
                </span>
              )}
            </div>
            {!user ? (
              <p className="text-xs text-[#929BA7]">Sign in to track prediction history and streaks.</p>
            ) : (myPredsQuery.data?.predictions ?? []).length === 0 ? (
              <p className="text-xs text-[#929BA7]">No predictions submitted yet.</p>
            ) : (
              <div className="max-h-[260px] divide-y divide-[#2A323B] overflow-y-auto text-xs tabular-nums">
                {myPredsQuery.data!.predictions.map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-semibold text-[#F5F7FA]">
                        C{p.cycle} · Inn {p.innings} Ov {p.over}
                      </span>
                      <span className="ml-2 text-[#929BA7]">Pick {p.bucket}</span>
                      {p.actualRuns !== null && (
                        <span className="ml-2 text-[#65707D]">Actual {p.actualRuns}</span>
                      )}
                    </div>
                    <span
                      className={`font-display text-sm font-bold uppercase ${
                        p.points === 10
                          ? "text-[#C5F45B]"
                          : p.points === 3
                            ? "text-[#F5F7FA]"
                            : p.status === "VOID"
                              ? "text-[#65707D]"
                              : "text-[#FF7438]"
                      }`}
                    >
                      {p.status === "SCORED" ? `+${p.points} pts` : p.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Center: Season Pass XP + Challenges + Achievements */}
        <div className="space-y-4 lg:col-span-4">
          {profile ? (
            <XPProgressBar {...profile.levelInfo} />
          ) : (
            <div className="border border-[#2A323B] bg-[#171C22] p-3 text-xs text-[#929BA7]">
              Sign in to unlock Fan XP, Season Pass milestones, and server-verified achievements.
            </div>
          )}

          {/* Daily Challenges */}
          <div className="border border-[#2A323B] bg-[#171C22] p-3">
            <div className="mb-2 flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider uppercase">
              <Zap className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              Daily Challenges
            </div>
            <div className="space-y-2">
              {(challengesQuery.data?.challenges ?? []).map((c) => {
                const pct = Math.min(100, Math.round((c.progress / c.target) * 100));
                return (
                  <div key={c.id} className="border border-[#2A323B] bg-[#11151A] p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#F5F7FA]">{c.title}</span>
                      <span className="shrink-0 font-display text-sm text-[#C5F45B]">
                        +{c.xpReward} XP
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full bg-[#202730]">
                      <div className="h-full bg-[#C5F45B]" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="tabular-nums text-[10px] text-[#929BA7]">
                        {c.progress} / {c.target}
                      </span>
                      {c.claimed ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#C5F45B] uppercase">
                          <CheckCircle2 className="h-3 w-3" />
                          Claimed
                        </span>
                      ) : c.completed ? (
                        <button
                          type="button"
                          onClick={() => void handleClaim(c.id)}
                          className="border border-[#C5F45B] bg-[#C5F45B] px-2 py-0.5 text-[10px] font-bold text-[#090B0E] uppercase"
                        >
                          Claim XP
                        </button>
                      ) : (
                        <span className="text-[10px] text-[#65707D] uppercase">In progress</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {claimMsg && (
              <motion.p
                key={claimMsg}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.2 }}
                role="status"
                className="mt-2 border border-[#C5F45B]/50 bg-[#C5F45B]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#C5F45B]"
              >
                {claimMsg}
              </motion.p>
            )}
          </div>

          {/* Achievement Vault */}
          <div className="border border-[#2A323B] bg-[#171C22] p-3">
            <div className="mb-2 flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider uppercase">
              <Award className="h-3.5 w-3.5 text-[#FF7438]" aria-hidden="true" />
              Achievement Vault
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(profile?.achievements ?? []).map((a) => (
                <div
                  key={a.id}
                  className={`border p-2 text-[11px] ${
                    a.unlocked
                      ? "border-[#C5F45B]/70 bg-[#C5F45B]/10"
                      : "border-[#2A323B] bg-[#11151A]"
                  }`}
                >
                  <p
                    className={`font-display text-sm font-bold uppercase ${
                      a.unlocked ? "text-[#C5F45B]" : "text-[#929BA7]"
                    }`}
                  >
                    {a.title}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#929BA7]">{a.description}</p>
                  <p className="mt-1 tabular-nums text-[10px] text-[#65707D]">
                    {a.progress}/{a.target} {a.unlocked ? "· UNLOCKED" : ""}
                  </p>
                </div>
              ))}
              {!profile && (
                <p className="col-span-2 text-xs text-[#929BA7]">
                  Sign in to track 8 achievement badges.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right: Match / Global Standings */}
        <div className="space-y-3 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#929BA7] uppercase">
              <Trophy className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              Standings
            </span>
            <div className="flex gap-1" role="tablist" aria-label="Standings scope">
              {(["match", "global"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={boardTab === t}
                  onClick={() => setBoardTab(t)}
                  className={`border px-2 py-0.5 text-[10px] font-bold uppercase ${
                    boardTab === t
                      ? "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                      : "border-[#2A323B] bg-[#171C22] text-[#929BA7]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          {boardTab === "match" ? (
            <LeaderboardPanel
              entries={leaderboard}
              loading={leaderboardLoading}
              user={user}
            />
          ) : (
            <div className="divide-y divide-[#2A323B] border border-[#2A323B] bg-[#171C22] text-xs tabular-nums">
              {globalQuery.isLoading ? (
                <p className="p-4 text-center text-[#929BA7]">Loading global rankings...</p>
              ) : (globalQuery.data?.leaderboard ?? []).length === 0 ? (
                <p className="p-4 text-center text-[#929BA7]">No global rankings yet.</p>
              ) : (
                globalQuery.data!.leaderboard.slice(0, 15).map((g) => (
                  <div
                    key={g.userId}
                    className={`flex items-center justify-between px-3 py-2 ${
                      g.userId === user?.id ? "bg-[#C5F45B]/10" : ""
                    }`}
                  >
                    <span className="truncate text-[#F5F7FA]">
                      <strong className="mr-1.5 text-[#C5F45B]">#{g.rank}</strong>
                      {g.name}
                      <span className="ml-1 text-[10px] text-[#65707D]">L{g.level}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-[#F5F7FA]">
                      {g.totalPoints}p · {g.xp}xp
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
