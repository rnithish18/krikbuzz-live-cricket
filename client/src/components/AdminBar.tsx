import { useState } from "react";
import { Play, Square, StepForward, Shield } from "lucide-react";
import { api } from "../api/client";

interface AdminBarProps {
  matchId: string;
  token: string;
}

export function AdminBar({ matchId, token }: AdminBarProps) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: "step" | "start" | "stop") => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.simulate(matchId, action, token);
      setMsg(`Simulator: ${res.status}`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border border-[#FF7438]/60 bg-[#171C22] p-3">
      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#FF7438] uppercase">
        <span className="inline-flex items-center gap-1.5">
          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
          Admin Simulate Control
        </span>
        {msg && <span className="text-[#F5F7FA] normal-case">{msg}</span>}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => run("step")}
          className="inline-flex items-center justify-center gap-1 border border-[#272E37] bg-[#11151A] py-1.5 text-[11px] font-semibold text-[#F5F7FA] hover:border-[#C5F45B]"
        >
          <StepForward className="h-3.5 w-3.5" />
          +1 Ball
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run("start")}
          className="inline-flex items-center justify-center gap-1 border border-[#272E37] bg-[#11151A] py-1.5 text-[11px] font-semibold text-[#C5F45B] hover:border-[#C5F45B]"
        >
          <Play className="h-3.5 w-3.5" />
          Start
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run("stop")}
          className="inline-flex items-center justify-center gap-1 border border-[#272E37] bg-[#11151A] py-1.5 text-[11px] font-semibold text-[#FF7438] hover:border-[#FF7438]"
        >
          <Square className="h-3.5 w-3.5" />
          Stop
        </button>
      </div>
    </div>
  );
}
