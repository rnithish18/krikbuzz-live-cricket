import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Shield,
  Cpu,
  Play,
  Square,
  StepForward,
  Flag,
  Users,
  Plus,
} from "lucide-react";
import type { PublicUser } from "@krikbuzz/shared";
import { api, ApiError } from "../api/client";
import { SectionHeader } from "./DesignPrimitives";

export function AdminView({
  matchId,
  user,
  token,
}: {
  matchId: string;
  user: PublicUser | null;
  token: string | null;
}) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [pollQ, setPollQ] = useState("");
  const [pollOpts, setPollOpts] = useState("Apex Strikers, Metro Titans");

  const isAdmin = user?.role === "admin" && Boolean(token);

  const overviewQuery = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => api.adminOverview(token!),
    enabled: isAdmin,
    refetchInterval: 10_000,
  });
  const reportsQuery = useQuery({
    queryKey: ["admin-reports"],
    queryFn: () => api.adminReports(token!),
    enabled: isAdmin,
  });
  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => api.adminUsers(token!),
    enabled: isAdmin,
  });

  if (!isAdmin) {
    return (
      <div className="border border-[#FF7438] bg-[#171C22] p-6 text-center">
        <Shield className="mx-auto mb-2 h-6 w-6 text-[#FF7438]" />
        <p className="font-heading text-base font-bold text-[#F5F7FA]">
          Administrator Access Required
        </p>
        <p className="mt-1 text-xs text-[#929BA7]">
          All admin endpoints verify your role server-side from PostgreSQL.
        </p>
      </div>
    );
  }

  const runSim = async (action: "step" | "start" | "stop") => {
    setNotice(null);
    try {
      const res = await api.simulate(matchId, action, token!);
      setNotice(`Simulator action "${action}" -> ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Simulator call failed.");
    }
  };

  const resolveReport = async (id: string, action: "dismiss" | "resolve" | "delete_message") => {
    setNotice(null);
    try {
      await api.adminResolveReport(id, action, token!);
      setNotice(`Report action "${action}" completed.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-reports"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      ]);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Action failed.");
    }
  };

  const addPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = pollOpts
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pollQ.trim() || options.length < 2) {
      setNotice("Enter a question and at least 2 comma-separated options.");
      return;
    }
    try {
      await api.createPoll(matchId, pollQ.trim(), options.slice(0, 5), token!);
      setPollQ("");
      setNotice("Live poll created.");
      await queryClient.invalidateQueries({ queryKey: ["polls", matchId] });
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Could not create poll.");
    }
  };

  const ov = overviewQuery.data;

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Server-Verified RBAC"
        title="Admin Operations Console"
        right={
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void runSim("step")}
              className="inline-flex items-center gap-1 border border-[#C5F45B] bg-[#C5F45B] px-2.5 py-1 text-[11px] font-bold text-[#090B0E] uppercase"
            >
              <StepForward className="h-3.5 w-3.5" />
              Step Ball
            </button>
            <button
              type="button"
              onClick={() => void runSim("start")}
              className="inline-flex items-center gap-1 border border-[#2A323B] bg-[#171C22] px-2.5 py-1 text-[11px] font-bold text-[#C5F45B] uppercase hover:border-[#C5F45B]"
            >
              <Play className="h-3.5 w-3.5" />
              Start
            </button>
            <button
              type="button"
              onClick={() => void runSim("stop")}
              className="inline-flex items-center gap-1 border border-[#FF7438] bg-[#171C22] px-2.5 py-1 text-[11px] font-bold text-[#FF7438] uppercase"
            >
              <Square className="h-3.5 w-3.5" />
              Stop
            </button>
          </div>
        }
      />

      {notice && (
        <p role="status" className="border border-[#C5F45B]/50 bg-[#C5F45B]/10 px-3 py-2 text-xs text-[#C5F45B]">
          {notice}
        </p>
      )}

      {/* System Metrics */}
      {ov && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7 tabular-nums">
          {[
            { label: "Live Fans", val: ov.system.connectedFansDemo, tone: "text-[#C5F45B]" },
            { label: "Total Balls", val: ov.counts.balls, tone: "text-[#F5F7FA]" },
            { label: "Users", val: ov.counts.users, tone: "text-[#F5F7FA]" },
            { label: "Predictions", val: ov.counts.predictions, tone: "text-[#F5F7FA]" },
            { label: "Chat Msgs", val: ov.counts.chatMessages, tone: "text-[#F5F7FA]" },
            { label: "Push Subs", val: ov.counts.pushSubscriptions ?? 0, tone: ov.system.vapidPushConfigured ? "text-[#C5F45B]" : "text-[#929BA7]" },
            { label: "Open Reports", val: ov.counts.openReports, tone: ov.counts.openReports > 0 ? "text-[#FF7438]" : "text-[#C5F45B]" },
          ].map((m) => (
            <div key={m.label} className="border border-[#2A323B] bg-[#171C22] p-3">
              <span className="text-[10px] text-[#929BA7] uppercase">{m.label}</span>
              <div className={`mt-1 font-display text-3xl leading-none font-extrabold ${m.tone}`}>
                {m.val}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AI Provider Status Panel (ZERO keys exposed!) */}
      {ov && (
        <div className="border border-[#2A323B] bg-[#171C22] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-heading text-sm font-bold text-[#F5F7FA] uppercase">
              <Cpu className="h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
              AI Provider Status (Keys Never Exposed)
            </span>
            <span className="text-[11px] text-[#929BA7]">
              Primary: <strong className="text-[#C5F45B] uppercase">{ov.ai.primaryProvider}</strong> · Fallback:{" "}
              <strong className="text-[#F5F7FA] uppercase">{ov.ai.fallbackProvider}</strong> · Bus:{" "}
              <strong className="text-[#F5F7FA] uppercase">{ov.system.busMode ?? "n/a"}</strong> · Uptime:{" "}
              <strong className="tabular-nums text-[#F5F7FA]">{ov.system.uptimeSec}s</strong> · Web Push VAPID:{" "}
              <strong className={ov.system.vapidPushConfigured ? "text-[#C5F45B]" : "text-[#FF7438]"}>
                {ov.system.vapidPushConfigured ? "Configured" : "Not configured"}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(["gemini", "groq"] as const).map((key) => {
              const p = ov.ai.providers[key];
              const badgeCls =
                p.availability === "healthy"
                  ? "border-[#C5F45B] bg-[#C5F45B]/10 text-[#C5F45B]"
                  : p.availability === "unconfigured"
                    ? "border-[#2A323B] bg-[#11151A] text-[#65707D]"
                    : "border-[#FF7438] bg-[#FF7438]/15 text-[#FF7438]";
              return (
                <div key={key} className="border border-[#2A323B] bg-[#11151A] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-sm font-bold text-[#F5F7FA] uppercase">{p.provider}</span>
                    <span className={`border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}>
                      {p.availability}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-[#929BA7]">Model: {p.model}</p>
                  <div className="mt-2 grid grid-cols-4 gap-2 tabular-nums text-[11px]">
                    <div><span className="block text-[9px] text-[#65707D]">CALLS</span>{p.calls}</div>
                    <div><span className="block text-[9px] text-[#65707D]">OK</span><span className="text-[#C5F45B]">{p.successes}</span></div>
                    <div><span className="block text-[9px] text-[#65707D]">ERR</span><span className="text-[#FF7438]">{p.errors}</span></div>
                    <div><span className="block text-[9px] text-[#65707D]">429</span>{p.rateLimited429}</div>
                  </div>
                  <p className="mt-2 text-[10px] text-[#65707D]">
                    Configured: {p.configured ? "Yes" : "No"} · Last OK:{" "}
                    {p.lastSuccessAt ? new Date(p.lastSuccessAt).toLocaleString() : "Never"}
                  </p>
                  {p.recentErrors.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-[#2A323B] pt-2 text-[10px] text-[#FF7438]">
                      {p.recentErrors.slice(-3).map((e, i) => (
                        <p key={i} className="truncate">
                          {new Date(e.at).toLocaleTimeString()} — {e.message}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Reported Chat Queue */}
        <div className="border border-[#2A323B] bg-[#171C22] p-3.5 lg:col-span-7">
          <p className="mb-2.5 flex items-center gap-1.5 font-heading text-xs font-bold uppercase">
            <Flag className="h-3.5 w-3.5 text-[#FF7438]" aria-hidden="true" />
            Reported Messages
          </p>
          {(reportsQuery.data?.reports ?? []).length === 0 ? (
            <p className="text-xs text-[#929BA7]">No chat reports submitted.</p>
          ) : (
            <div className="divide-y divide-[#2A323B] text-xs">
              {reportsQuery.data!.reports.map((r) => (
                <div key={r.id} className="space-y-1.5 py-2.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[#F5F7FA]">{r.message.user.name}: &ldquo;{r.message.text}&rdquo;</span>
                    <span className="shrink-0 text-[10px] uppercase text-[#FF7438]">{r.status}</span>
                  </div>
                  <p className="text-[11px] text-[#929BA7]">Reported by {r.reporter.name} — {r.reason}</p>
                  {r.status === "OPEN" && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void resolveReport(r.id, "dismiss")}
                        className="border border-[#2A323B] bg-[#11151A] px-2 py-0.5 text-[10px] uppercase"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolveReport(r.id, "resolve")}
                        className="border border-[#C5F45B]/60 px-2 py-0.5 text-[10px] text-[#C5F45B] uppercase"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolveReport(r.id, "delete_message")}
                        className="border border-[#FF7438] px-2 py-0.5 text-[10px] text-[#FF7438] uppercase"
                      >
                        Delete Msg
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Create Live Poll */}
        <form onSubmit={addPoll} className="space-y-2.5 border border-[#2A323B] bg-[#171C22] p-3.5 text-xs lg:col-span-5">
          <p className="flex items-center gap-1.5 font-heading text-xs font-bold uppercase">
            <Plus className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
            Create Live Fan Poll
          </p>
          <input
            value={pollQ}
            onChange={(e) => setPollQ(e.target.value)}
            placeholder="Poll question..."
            className="w-full border border-[#2A323B] bg-[#090B0E] px-2.5 py-2 text-[#F5F7FA]"
          />
          <input
            value={pollOpts}
            onChange={(e) => setPollOpts(e.target.value)}
            placeholder="Option 1, Option 2, Option 3"
            className="w-full border border-[#2A323B] bg-[#090B0E] px-2.5 py-2 text-[#F5F7FA]"
          />
          <button
            type="submit"
            className="border border-[#C5F45B] bg-[#C5F45B] px-3 py-1.5 text-[11px] font-bold text-[#090B0E] uppercase"
          >
            Publish Poll
          </button>
        </form>
      </div>

      {/* User Directory (no password hashes!) */}
      <div className="border border-[#2A323B] bg-[#171C22] p-3.5">
        <p className="mb-2 flex items-center gap-1.5 font-heading text-xs font-bold uppercase">
          <Users className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Users ({usersQuery.data?.users.length ?? 0})
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#2A323B] text-[10px] text-[#65707D] uppercase">
              <tr>
                <th className="py-1.5 pr-3">Name</th>
                <th className="py-1.5 pr-3">Email</th>
                <th className="py-1.5 pr-3">Role</th>
                <th className="py-1.5 pr-3">XP</th>
                <th className="py-1.5 pr-3">Preds</th>
                <th className="py-1.5">Chat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A323B]">
              {(usersQuery.data?.users ?? []).map((u) => (
                <tr key={u.id}>
                  <td className="py-1.5 pr-3 font-medium text-[#F5F7FA]">{u.name}</td>
                  <td className="py-1.5 pr-3 text-[#929BA7]">{u.email}</td>
                  <td className="py-1.5 pr-3 uppercase text-[#C5F45B]">{u.role}</td>
                  <td className="py-1.5 pr-3">{u.xp}</td>
                  <td className="py-1.5 pr-3">{u._count.predictions}</td>
                  <td className="py-1.5">{u._count.chatMessages}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
