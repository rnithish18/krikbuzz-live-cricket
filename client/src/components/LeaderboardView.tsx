import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trophy, Globe, Users } from "lucide-react";
import type { PublicUser } from "@krikbuzz/shared";
import { api, type LeaderboardEntry } from "../api/client";
import { FanAvatar, SectionHeader } from "./DesignPrimitives";
import { LeaderboardPanel } from "./LeaderboardPanel";

export function LeaderboardView({
  matchEntries,
  matchLoading,
  user,
  token,
}: {
  matchEntries: LeaderboardEntry[];
  matchLoading: boolean;
  user: PublicUser | null;
  token: string | null;
}) {
  const [tab, setTab] = useState<"match" | "global" | "friends">("match");

  const globalQuery = useQuery({
    queryKey: ["leaderboard-global"],
    queryFn: api.getGlobalLeaderboard,
    enabled: tab === "global",
  });
  const groupsQuery = useQuery({
    queryKey: ["groups", user?.id],
    queryFn: () => api.getGroups(token!),
    enabled: tab === "friends" && Boolean(user && token),
  });

  return (
    <div className="space-y-4">
      <SectionHeader
        eyebrow="Standings"
        title="Leaderboards"
        right={
          <div className="flex gap-1">
            {(
              [
                { id: "match", label: "Match", icon: Trophy },
                { id: "global", label: "Global", icon: Globe },
                { id: "friends", label: "Friends", icon: Users },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1 border px-2.5 py-1.5 text-[11px] font-bold tracking-wider uppercase ${
                  tab === id
                    ? "border-[#C5F45B] bg-[#C5F45B] text-[#090B0E]"
                    : "border-[#2A323B] bg-[#171C22] text-[#929BA7] hover:text-[#F5F7FA]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        }
      />

      {tab === "match" && (
        <LeaderboardPanel entries={matchEntries} loading={matchLoading} user={user} />
      )}

      {tab === "global" && (
        <div className="border border-[#2A323B] bg-[#171C22]">
          {globalQuery.isLoading ? (
            <p className="p-4 text-xs text-[#929BA7]">Loading global rankings...</p>
          ) : (globalQuery.data?.leaderboard ?? []).length === 0 ? (
            <p className="p-4 text-xs text-[#929BA7]">No ranked users yet.</p>
          ) : (
            <div className="divide-y divide-[#2A323B]">
              {globalQuery.data!.leaderboard.map((u) => (
                <div key={u.userId} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`w-7 font-display text-xl font-extrabold tabular-nums ${
                        u.rank === 1 ? "text-[#C5F45B]" : u.rank <= 3 ? "text-[#FF7438]" : "text-[#929BA7]"
                      }`}
                    >
                      #{u.rank}
                    </span>
                    <FanAvatar name={u.name} avatarKey={u.avatarKey} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#F5F7FA]">
                        {u.name}
                        {u.userId === user?.id && <span className="ml-1 text-[10px] text-[#C5F45B]">YOU</span>}
                      </p>
                      <p className="tabular-nums text-[10px] text-[#929BA7]">
                        Lvl {u.level} · {u.xp} XP · {u.accuracyPct}% exact · Best streak {u.bestStreak}
                      </p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-display text-xl font-bold text-[#C5F45B]">{u.totalPoints}</p>
                    <p className="text-[10px] text-[#65707D] uppercase">PTS</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "friends" && (
        <div className="space-y-3">
          {!user ? (
            <p className="border border-[#2A323B] bg-[#171C22] p-4 text-xs text-[#929BA7]">
              Sign in and create or join a Friends Battle group inside FanZone.
            </p>
          ) : (groupsQuery.data?.groups ?? []).length === 0 ? (
            <p className="border border-[#2A323B] bg-[#171C22] p-4 text-xs text-[#929BA7]">
              You have not joined any Friends Battle groups yet. Create one in FanZone.
            </p>
          ) : (
            groupsQuery.data!.groups.map((g) => (
              <div key={g.id} className="border border-[#2A323B] bg-[#171C22]">
                <div className="flex items-center justify-between border-b border-[#2A323B] bg-[#11151A] px-3.5 py-2">
                  <span className="font-heading text-sm font-bold text-[#F5F7FA]">{g.name}</span>
                  <span className="font-mono text-[11px] text-[#C5F45B]">Invite: {g.inviteCode}</span>
                </div>
                <div className="divide-y divide-[#2A323B]">
                  {g.standings.map((s) => (
                    <div key={s.userId} className="flex items-center justify-between px-3.5 py-2 text-xs tabular-nums">
                      <span className="text-[#F5F7FA]">
                        <strong>#{s.rank}</strong> {s.name}
                      </span>
                      <span className="font-display text-lg font-bold text-[#C5F45B]">
                        {s.totalPoints} pts
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
