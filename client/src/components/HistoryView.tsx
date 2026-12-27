import { useState } from "react";
import { Clock, Search, ChevronDown, ChevronUp } from "lucide-react";
import type { HistoryCycleItem } from "../api/client";
import { SectionHeader } from "./DesignPrimitives";

export function HistoryView({
  history,
  loading,
}: {
  history: HistoryCycleItem[];
  loading: boolean;
}) {
  const [query, setQuery] = useState("");
  const [openCycle, setOpenCycle] = useState<number | null>(history[0]?.cycle ?? null);

  const filtered = history.filter((h) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      `cycle ${h.cycle}`.includes(q) ||
      h.resultText.toLowerCase().includes(q) ||
      (h.topBatter?.name.toLowerCase().includes(q) ?? false) ||
      (h.topBowler?.name.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <div className="space-y-4">
      <SectionHeader
        eyebrow="Database Archive · Simulated Series"
        title="Match History"
        right={
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[#65707D]" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cycle, player, result..."
              className="w-full border border-[#2A323B] bg-[#11151A] py-1.5 pr-3 pl-8 text-xs text-[#F5F7FA] placeholder:text-[#65707D]"
            />
          </div>
        }
      />

      {loading ? (
        <p className="border border-[#2A323B] bg-[#171C22] p-5 text-xs text-[#929BA7]">
          Loading persisted cycle archive...
        </p>
      ) : filtered.length === 0 ? (
        <p className="border border-[#2A323B] bg-[#171C22] p-5 text-xs text-[#929BA7]">
          No completed cycles match this filter yet.
        </p>
      ) : (
        <div className="space-y-3">
          {filtered.map((h) => {
            const expanded = openCycle === h.cycle;
            return (
              <div key={h.cycle} className="border border-[#2A323B] bg-[#171C22]">
                <button
                  type="button"
                  onClick={() => setOpenCycle(expanded ? null : h.cycle)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 p-3.5 text-left hover:bg-[#202730]"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase">
                      <span className="border border-[#2A323B] bg-[#11151A] px-1.5 py-0.5 text-[#C5F45B]">
                        Cycle {h.cycle}
                      </span>
                      <span className="text-[#929BA7]">Simulated</span>
                      <span className="inline-flex items-center gap-1 tabular-nums text-[#65707D]">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {h.ballsCount} balls
                      </span>
                    </div>
                    <p className="mt-1 font-heading text-sm font-bold text-[#F5F7FA]">
                      {h.resultText}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 tabular-nums">
                    <div className="text-right text-xs">
                      {h.innings.map((inn) => (
                        <div key={inn.innings}>
                          <span className="text-[#929BA7]">{inn.team}: </span>
                          <strong className="text-[#F5F7FA]">
                            {inn.runs}/{inn.wickets} ({inn.oversDisplay})
                          </strong>
                        </div>
                      ))}
                    </div>
                    {expanded ? <ChevronUp className="h-4 w-4 text-[#929BA7]" /> : <ChevronDown className="h-4 w-4 text-[#929BA7]" />}
                  </div>
                </button>

                {expanded && (
                  <div className="space-y-3 border-t border-[#2A323B] bg-[#11151A] p-3.5 text-xs">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {h.topBatter && (
                        <div className="border border-[#2A323B] bg-[#171C22] p-2.5">
                          <span className="text-[10px] text-[#65707D] uppercase">Top Batter</span>
                          <p className="mt-0.5 font-semibold text-[#C5F45B]">
                            {h.topBatter.name} — {h.topBatter.runs} ({h.topBatter.balls})
                          </p>
                        </div>
                      )}
                      {h.topBowler && (
                        <div className="border border-[#2A323B] bg-[#171C22] p-2.5">
                          <span className="text-[10px] text-[#65707D] uppercase">Top Bowler</span>
                          <p className="mt-0.5 font-semibold text-[#FF7438]">
                            {h.topBowler.name} — {h.topBowler.wickets}-{h.topBowler.runsConceded} ({h.topBowler.oversDisplay})
                          </p>
                        </div>
                      )}
                    </div>

                    {h.summaries.length > 0 && (
                      <div className="space-y-2">
                        {h.summaries.map((s) => (
                          <div key={s.innings} className="border border-[#2A323B] bg-[#171C22] p-2.5">
                            <p className="mb-1 text-[10px] font-bold text-[#929BA7] uppercase">
                              Innings {s.innings} Summary · {s.source}
                            </p>
                            <ul className="space-y-1 text-[11px] text-[#F5F7FA]">
                              {s.highlights.map((hl) => (
                                <li key={hl.id}>
                                  <strong className="text-[#C5F45B]">{hl.label}:</strong> {hl.text}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
