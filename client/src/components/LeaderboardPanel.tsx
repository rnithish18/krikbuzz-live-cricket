import { motion } from "framer-motion";
import { Trophy } from "lucide-react";
import type { PublicUser } from "@krikbuzz/shared";
import type { LeaderboardEntry } from "../api/client";
import { BROADCAST_EASE } from "../motion/motionTokens";
import { RollingNumber } from "./MotionPrimitives";

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  loading: boolean;
  user: PublicUser | null;
}

export function LeaderboardPanel({
  entries,
  loading,
  user,
}: LeaderboardPanelProps) {
  const myEntry = user ? entries.find((e) => e.userId === user.id) ?? null : null;

  return (
    <div className="border border-[#272E37] bg-[#171C22]">
      <div className="flex items-center justify-between border-b border-[#272E37] bg-[#11151A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
          <Trophy className="h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
          Prediction Ranks
        </span>
        <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
          10 Exact · 3 Adj
        </span>
      </div>

      {loading ? (
        <div className="space-y-2 p-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-10 animate-pulse bg-[#11151A]" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="p-6 text-center text-xs text-[#929BA7]">
          No scored predictions yet. Pick the next over bucket in the Over Capsule.
        </p>
      ) : (
        <div className="divide-y divide-[#272E37]">
          {entries.map((entry) => {
            const isTop3 = entry.rank <= 3;
            const isMe = user?.id === entry.userId;
            return (
              <motion.div
                key={entry.userId}
                layout
                transition={{ duration: 0.24, ease: BROADCAST_EASE }}
                className={`flex items-center gap-3 px-3 py-2.5 text-xs ${
                  isMe
                    ? "bg-[#C5F45B]/10"
                    : entry.rank === 1
                      ? "bg-[#11151A]"
                      : ""
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center border font-display text-base font-bold tabular-nums ${
                    entry.rank === 1
                      ? "border-[#C5F45B] bg-[#C5F45B] text-[#090B0E]"
                      : entry.rank === 2
                        ? "border-[#F5F7FA] bg-[#11151A] text-[#F5F7FA]"
                        : entry.rank === 3
                          ? "border-[#FF7438] bg-[#11151A] text-[#FF7438]"
                          : "border-[#272E37] bg-[#11151A] text-[#929BA7]"
                  }`}
                >
                  {entry.rank}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`truncate font-semibold ${
                        isTop3 ? "text-[#F5F7FA]" : "text-[#F5F7FA]/90"
                      }`}
                    >
                      {entry.name}
                    </span>
                    {isMe && (
                      <span className="border border-[#C5F45B]/50 px-1 text-[9px] font-bold text-[#C5F45B] uppercase">
                        YOU
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] tabular-nums text-[#929BA7]">
                    {entry.exactCount} exact · {entry.adjacentCount} adj ·{" "}
                    {entry.accuracyPct}% acc
                  </p>
                </div>

                <div className="text-right tabular-nums">
                  <span className="font-display text-xl font-bold text-[#C5F45B]">
                    <RollingNumber value={entry.totalPoints} durationMs={380} />
                  </span>
                  <span className="block text-[9px] tracking-wider text-[#929BA7] uppercase">
                    pts
                  </span>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {user && (
        <div className="flex items-center justify-between border-t border-[#272E37] bg-[#11151A] px-3 py-2 text-xs tabular-nums">
          <span className="text-[#929BA7]">My Rank</span>
          <span className="font-semibold text-[#F5F7FA]">
            {myEntry
              ? `#${myEntry.rank} · ${myEntry.totalPoints} pts (${myEntry.accuracyPct}%)`
              : "Unranked — score a prediction"}
          </span>
        </div>
      )}
    </div>
  );
}
