import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Search, X, User, Activity, Clock } from "lucide-react";
import { TEAM_A_PLAYERS, TEAM_B_PLAYERS, type BallRecord } from "@krikbuzz/shared";
import type { HistoryCycleItem } from "../api/client";
import { modalOverlayVariants, modalPanelVariants } from "../motion/motionTokens";
import type { AppRoute } from "./HomeView";

/**
 * Real client-side search across fictional squad players, persisted current-cycle
 * deliveries/commentary (#seq), and completed history cycles. Zero fake search.
 */
export function SearchCommandModal({
  open,
  balls,
  history,
  onClose,
  onSelectPlayer,
  onOpenSeq,
  onNavigate,
}: {
  open: boolean;
  balls: BallRecord[];
  history: HistoryCycleItem[];
  onClose: () => void;
  onSelectPlayer: (name: string) => void;
  onOpenSeq: (seq: number) => void;
  onNavigate: (route: AppRoute) => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const matchingPlayers = useMemo(() => {
    const all = [
      ...TEAM_A_PLAYERS.map((n) => ({ name: n, team: "APX" })),
      ...TEAM_B_PLAYERS.map((n) => ({ name: n, team: "MTT" })),
    ];
    if (!q) return all.slice(0, 6);
    return all.filter((p) => p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q));
  }, [q]);

  const matchingBalls = useMemo(() => {
    if (!q) return balls.slice(-4).reverse();
    return balls
      .filter(
        (b) =>
          `#${b.seq}`.includes(q) ||
          String(b.seq) === q ||
          b.batter.toLowerCase().includes(q) ||
          b.bowler.toLowerCase().includes(q) ||
          (b.commentary ?? "").toLowerCase().includes(q)
      )
      .slice(-6)
      .reverse();
  }, [q, balls]);

  const matchingCycles = useMemo(() => {
    if (!q) return history.slice(0, 3);
    return history
      .filter(
        (h) =>
          `cycle ${h.cycle}`.includes(q) ||
          h.resultText.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [q, history]);

  if (!open) return null;

  return (
    <motion.div
      variants={modalOverlayVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/80 px-3 pt-16"
      role="dialog"
      aria-modal="true"
      aria-label="Search players, deliveries, and cycles"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        variants={modalPanelVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="w-full max-w-xl border border-[#2A323B] bg-[#11151A]"
      >
        <div className="flex items-center gap-2 border-b border-[#2A323B] bg-[#171C22] px-3 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[#C5F45B]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search players, #seq, commentary, or cycle..."
            className="min-w-0 flex-1 bg-transparent text-sm text-[#F5F7FA] placeholder:text-[#65707D] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="border border-[#2A323B] p-1 text-[#929BA7] hover:text-[#F5F7FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] divide-y divide-[#2A323B] overflow-y-auto text-xs">
          {/* Players */}
          <div className="p-2">
            <p className="px-2 py-1 text-[10px] font-bold tracking-wider text-[#65707D] uppercase">
              Players ({matchingPlayers.length})
            </p>
            {matchingPlayers.length === 0 ? (
              <p className="px-2 py-1.5 text-[#65707D]">No matching players.</p>
            ) : (
              matchingPlayers.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectPlayer(p.name);
                  }}
                  className="flex w-full items-center justify-between px-2 py-2 text-left hover:bg-[#171C22]"
                >
                  <span className="inline-flex items-center gap-2 font-medium text-[#F5F7FA]">
                    <User className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
                    {p.name}
                  </span>
                  <span className="text-[10px] font-semibold text-[#929BA7]">{p.team}</span>
                </button>
              ))
            )}
          </div>

          {/* Deliveries */}
          <div className="p-2">
            <p className="px-2 py-1 text-[10px] font-bold tracking-wider text-[#65707D] uppercase">
              Live Deliveries ({matchingBalls.length})
            </p>
            {matchingBalls.length === 0 ? (
              <p className="px-2 py-1.5 text-[#65707D]">No matching deliveries.</p>
            ) : (
              matchingBalls.map((b) => (
                <button
                  key={b.seq}
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSeq(b.seq);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left hover:bg-[#171C22]"
                >
                  <span className="flex min-w-0 items-center gap-2 text-[#F5F7FA]">
                    <Activity className="h-3.5 w-3.5 shrink-0 text-[#FF7438]" aria-hidden="true" />
                    <span className="truncate">
                      {b.over}.{b.ballNumber} · {b.commentary ?? `${b.batter} vs ${b.bowler}`}
                    </span>
                  </span>
                  <span className="shrink-0 font-display text-xs tabular-nums text-[#C5F45B]">
                    #{b.seq}
                  </span>
                </button>
              ))
            )}
          </div>

          {/* History Cycles */}
          {matchingCycles.length > 0 && (
            <div className="p-2">
              <p className="px-2 py-1 text-[10px] font-bold tracking-wider text-[#65707D] uppercase">
                Completed Cycles ({matchingCycles.length})
              </p>
              {matchingCycles.map((h) => (
                <button
                  key={h.cycle}
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate("history");
                  }}
                  className="flex w-full items-center justify-between px-2 py-2 text-left hover:bg-[#171C22]"
                >
                  <span className="inline-flex items-center gap-2 text-[#F5F7FA]">
                    <Clock className="h-3.5 w-3.5 text-[#929BA7]" aria-hidden="true" />
                    Cycle {h.cycle} — {h.resultText}
                  </span>
                  <span className="text-[10px] text-[#65707D] uppercase">History</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
