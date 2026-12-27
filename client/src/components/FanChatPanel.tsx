import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Send, ShieldAlert, Users, Clock } from "lucide-react";
import type { PublicUser } from "@krikbuzz/shared";
import { api, ApiError, type ChatMessageItem } from "../api/client";
import { BROADCAST_EASE } from "../motion/motionTokens";
import { RollingNumber } from "./MotionPrimitives";

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessageItem[];
  fanCount: number;
  user: PublicUser | null;
  token: string | null;
  onRequireAuth: () => void;
  onMessageSent: (msg: ChatMessageItem) => void;
}

export function FanChatPanel({
  matchId,
  messages,
  fanCount,
  user,
  token,
  onRequireAuth,
  onMessageSent,
}: FanChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ kind: "mod" | "rl" | "err"; text: string } | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = window.setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldownSec]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    if (cooldownSec > 0) return;

    setSending(true);
    try {
      const res = await api.sendChat(matchId, trimmed, token);
      onMessageSent(res.message);
      setText("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        const retryMs = Number(err.data?.retryAfterMs ?? 5000);
        const sec = Math.max(1, Math.ceil(retryMs / 1000));
        setCooldownSec(sec);
        setError({
          kind: "rl",
          text: `Rate limit reached (max 5 messages / 10 s). Wait ${sec}s.`,
        });
      } else if (err instanceof ApiError && err.status === 422) {
        setError({
          kind: "mod",
          text: "Message blocked by moderation and was not posted.",
        });
      } else {
        setError({
          kind: "err",
          text: err instanceof Error ? err.message : "Could not send message.",
        });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-[460px] flex-col border border-[#272E37] bg-[#171C22] lg:h-[520px]">
      <div className="flex items-center justify-between border-b border-[#272E37] bg-[#11151A] px-3 py-2">
        <span className="font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
          Fan Zone
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-[#929BA7]">
          <span className="kb-live-dot h-1.5 w-1.5 rounded-full bg-[#C5F45B]" aria-hidden="true" />
          <Users className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          <RollingNumber value={fanCount} durationMs={320} /> live
        </span>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2.5">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-[#929BA7]">
            No messages yet. Start the match conversation.
          </div>
        ) : (
          messages.map((m) => {
            const mine = user?.id === m.userId;
            return (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: BROADCAST_EASE }}
                className={`border px-2.5 py-1.5 text-xs transition-colors hover:border-[#3d4b5c] ${
                  mine
                    ? "border-[#C5F45B]/40 bg-[#C5F45B]/5"
                    : "border-[#272E37] bg-[#11151A]"
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px]">
                  <span className="truncate font-semibold text-[#C5F45B]">
                    {m.userName}
                    {mine ? " (you)" : ""}
                  </span>
                  <span className="shrink-0 tabular-nums text-[#929BA7]">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <p className="break-words text-[#F5F7FA]">{m.text}</p>
              </motion.div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div
          role="alert"
          className={`flex items-start gap-2 border-t px-3 py-2 text-xs ${
            error.kind === "mod"
              ? "border-[#FF7438] bg-[#FF7438]/15 text-[#FF7438]"
              : "border-[#272E37] bg-[#11151A] text-[#FF7438]"
          }`}
        >
          {error.kind === "rl" ? (
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {error.kind === "rl" && cooldownSec > 0
              ? `Rate limit reached (max 5 / 10 s). Retry in ${cooldownSec}s.`
              : error.text}
          </span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#272E37] bg-[#11151A] p-2"
      >
        <label htmlFor="fan-chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          maxLength={400}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            user ? "Write a message (5 / 10s limit)..." : "Sign in to join fan chat..."
          }
          className="min-w-0 flex-1 border border-[#272E37] bg-[#090B0E] px-2.5 py-2 text-xs text-[#F5F7FA] placeholder:text-[#929BA7]"
        />
        <button
          type="submit"
          disabled={sending || cooldownSec > 0}
          aria-label="Send chat message"
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 border border-[#C5F45B] bg-[#C5F45B] px-3 text-xs font-bold tracking-wider text-[#090B0E] uppercase disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          Send
        </button>
      </form>
    </div>
  );
}
