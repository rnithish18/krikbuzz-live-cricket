import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  MessageSquare,
  Flame,
  Flag,
  Pin,
  Reply,
  VolumeX,
  Users,
  Plus,
  LogIn,
  BarChart2,
  Copy,
  Check,
} from "lucide-react";
import { REACTION_CODES, type PublicUser, type ReactionCode } from "@krikbuzz/shared";
import { api, ApiError, type ChatMessageItem, type PollItem } from "../api/client";
import type { TypingUser } from "../hooks/useLiveMatch";
import { BROADCAST_EASE, SNAPPY_SPRING } from "../motion/motionTokens";
import { FanAvatar, SectionHeader, XPProgressBar } from "./DesignPrimitives";
import { RollingNumber, TypingDots } from "./MotionPrimitives";

export function FanZoneView({
  matchId,
  messages,
  fanCount,
  reactions,
  polls,
  typingUsers = [],
  onTyping,
  user,
  token,
  onRequireAuth,
  onMessageSent,
  onReactionUpdated,
  onPollVoted,
}: {
  matchId: string;
  messages: ChatMessageItem[];
  fanCount: number;
  reactions: Record<string, number>;
  polls: PollItem[];
  typingUsers?: TypingUser[];
  onTyping?: (userName: string, isTyping: boolean, userId?: string) => void;
  user: PublicUser | null;
  token: string | null;
  onRequireAuth: () => void;
  onMessageSent: (msg: ChatMessageItem) => void;
  onReactionUpdated: (counts: Record<string, number>) => void;
  onPollVoted: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessageItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [reactBusy, setReactBusy] = useState(false);
  const [poppedReaction, setPoppedReaction] = useState<{ code: ReactionCode; seq: number } | null>(null);
  const reactSeqRef = useRef<number>(0);

  const [newGroupName, setNewGroupName] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [groupNotice, setGroupNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: () => api.getProfile(token!),
    enabled: Boolean(user && token),
  });
  const activeTypers = typingUsers.filter((t) => t.userId !== user?.id);

  const groupsQuery = useQuery({
    queryKey: ["groups", user?.id],
    queryFn: () => api.getGroups(token!),
    enabled: Boolean(user && token),
  });

  const pinned = messages.filter((m) => m.isPinned);
  const visible = messages.filter((m) => !mutedIds.has(m.userId));
  const msgById = new Map(messages.map((m) => [m.id, m]));

  const sendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const res = await api.sendChat(matchId, trimmed, token, replyTo?.id ?? null);
      setText("");
      setReplyTo(null);
      onTyping?.(user.name, false, user.id);
      onMessageSent(res.message);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const sec = Math.max(1, Math.ceil(Number(err.data?.retryAfterMs ?? 5000) / 1000));
          setNotice({ kind: "err", text: `Rate limit reached (max 5 / 10 s). Retry in ${sec}s.` });
        } else if (err.status === 422) {
          setNotice({ kind: "err", text: "Message blocked by moderation. Never saved or broadcast." });
        } else {
          setNotice({ kind: "err", text: err.message });
        }
      } else {
        setNotice({ kind: "err", text: "Failed to send message." });
      }
    } finally {
      setBusy(false);
    }
  };

  const triggerReaction = async (code: ReactionCode) => {
    if (reactBusy) return;
    setReactBusy(true);
    try {
      const res = await api.sendReaction(matchId, code, token);
      onReactionUpdated(res.counts);
      const seq = ++reactSeqRef.current;
      setPoppedReaction({ code, seq });
      window.setTimeout(() => {
        setPoppedReaction((prev) => (prev?.seq === seq ? null : prev));
      }, 650);
    } catch (err) {
      if (err instanceof ApiError) {
        setNotice({ kind: "err", text: err.message });
      }
    } finally {
      setReactBusy(false);
    }
  };

  const handleVote = async (pollId: string, optionIndex: number) => {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    try {
      await api.votePoll(matchId, pollId, optionIndex, token);
      setNotice({ kind: "ok", text: "Vote recorded (+15 XP)." });
      onPollVoted();
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof ApiError ? err.message : "Could not vote." });
    }
  };

  const handleReport = async (messageId: string) => {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    try {
      await api.reportChat(matchId, messageId, "Reported from FanZone", token);
      setNotice({ kind: "ok", text: "Message reported for admin review." });
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof ApiError ? err.message : "Report failed." });
    }
  };

  const handlePin = async (messageId: string) => {
    if (!token || user?.role !== "admin") return;
    try {
      await api.pinChat(matchId, messageId, token);
    } catch {}
  };

  const handleCreateGroup = async () => {
    if (!user || !token) return onRequireAuth();
    if (!newGroupName.trim()) return;
    try {
      const res = await api.createGroup(newGroupName.trim(), matchId, token);
      setNewGroupName("");
      setGroupNotice(`Group "${res.group.name}" created. Invite code: ${res.group.inviteCode}`);
      await queryClient.invalidateQueries({ queryKey: ["groups", user.id] });
    } catch (err) {
      setGroupNotice(err instanceof ApiError ? err.message : "Could not create group.");
    }
  };

  const handleJoinGroup = async () => {
    if (!user || !token) return onRequireAuth();
    if (!inviteInput.trim()) return;
    try {
      const res = await api.joinGroup(inviteInput.trim(), token);
      setInviteInput("");
      setGroupNotice(`Joined group "${res.group.name}".`);
      await queryClient.invalidateQueries({ queryKey: ["groups", user.id] });
    } catch (err) {
      setGroupNotice(err instanceof ApiError ? err.message : "Invalid invite code.");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Social Stadium"
        title="FanZone"
        right={
          <span className="inline-flex items-center gap-1.5 border border-[#2A323B] bg-[#171C22] px-2.5 py-1 text-xs font-semibold tabular-nums text-[#C5F45B]">
            <span className="kb-live-dot h-1.5 w-1.5 rounded-full bg-[#C5F45B]" aria-hidden="true" />
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <RollingNumber value={fanCount} durationMs={320} /> live
          </span>
        }
      />

      {/* Fan Identity Card (logged-in user) */}
      {profileQuery.data?.profile && (
        <div className="grid grid-cols-1 items-center gap-3 border border-[#2A323B] bg-[#171C22] p-3 sm:grid-cols-12">
          <div className="flex items-center gap-2.5 sm:col-span-5">
            <FanAvatar
              name={profileQuery.data.profile.name}
              avatarKey={profileQuery.data.profile.avatarKey}
              size="md"
            />
            <div className="min-w-0">
              <p className="truncate font-heading text-sm font-bold text-[#F5F7FA]">
                {profileQuery.data.profile.name}
              </p>
              <p className="text-[10px] tabular-nums text-[#929BA7] uppercase">
                {profileQuery.data.profile.favouriteTeam ?? "Neutral Fan"} ·{" "}
                <span className="text-[#C5F45B]">
                  {profileQuery.data.profile.stats.accuracyPct}% Acc
                </span>{" "}
                · Streak {profileQuery.data.profile.currentStreak}
              </p>
            </div>
          </div>
          <div className="sm:col-span-7">
            <XPProgressBar {...profileQuery.data.profile.levelInfo} />
          </div>
        </div>
      )}

      {/* Live Reaction Bar */}
      <div className="border border-[#2A323B] bg-[#171C22] p-3">
        <div className="mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase">
          <span className="inline-flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-[#FF7438]" aria-hidden="true" />
            Live Stadium Reactions (15m window)
          </span>
          <span className="text-[10px] text-[#65707D]">Rate-limited</span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
          {REACTION_CODES.map((code) => {
            const isPopped = poppedReaction?.code === code;
            return (
              <motion.button
                key={code}
                type="button"
                disabled={reactBusy}
                whileTap={{ scale: 0.9 }}
                whileHover={{ y: -1 }}
                animate={isPopped ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                transition={SNAPPY_SPRING}
                onClick={() => void triggerReaction(code)}
                className={`relative flex flex-col items-center justify-center border bg-[#11151A] px-1.5 py-2 text-[10px] font-bold tracking-wider uppercase transition-colors hover:border-[#C5F45B] hover:text-[#C5F45B] disabled:opacity-60 ${
                  isPopped
                    ? "border-[#C5F45B] text-[#C5F45B]"
                    : "border-[#2A323B] text-[#F5F7FA]"
                }`}
              >
                <AnimatePresence>
                  {isPopped && (
                    <motion.span
                      key={poppedReaction.seq}
                      initial={{ opacity: 1, y: 0, scale: 0.85 }}
                      animate={{ opacity: 0, y: -18, scale: 1.05 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.55, ease: BROADCAST_EASE }}
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-1 right-1 font-display text-xs font-extrabold text-[#C5F45B]"
                    >
                      +1
                    </motion.span>
                  )}
                </AnimatePresence>
                <span>{code}</span>
                <span className="mt-0.5 font-display text-sm tabular-nums text-[#C5F45B]">
                  <RollingNumber value={reactions[code] ?? 0} durationMs={300} />
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Live Chat Stream */}
        <div className="flex h-[540px] flex-col border border-[#2A323B] bg-[#171C22] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
            <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider uppercase">
              <MessageSquare className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              Live Stadium Chat
            </span>
            {mutedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setMutedIds(new Set())}
                className="text-[10px] font-semibold text-[#C5F45B] uppercase hover:underline"
              >
                Unmute ({mutedIds.size})
              </button>
            )}
          </div>

          {pinned.length > 0 && (
            <div className="border-b border-[#C5F45B]/40 bg-[#C5F45B]/10 px-3 py-1.5 text-[11px] text-[#F5F7FA]">
              <span className="mr-1.5 inline-flex items-center gap-1 font-bold text-[#C5F45B] uppercase">
                <Pin className="h-3 w-3" aria-hidden="true" />
                Pinned
              </span>
              <strong>{pinned[pinned.length - 1]!.userName}:</strong> {pinned[pinned.length - 1]!.text}
            </div>
          )}

          <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
            {visible.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#929BA7]">
                No messages yet. Say hello to the stadium.
              </p>
            ) : (
              visible.map((msg) => {
                const parent = msg.replyToId ? msgById.get(msg.replyToId) : null;
                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, ease: BROADCAST_EASE }}
                    className={`border px-2.5 py-2 text-xs transition-colors hover:border-[#3d4b5c] ${
                      msg.userId === user?.id
                        ? "border-[#C5F45B]/40 bg-[#11151A]"
                        : "border-[#2A323B] bg-[#090B0E]"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FanAvatar name={msg.userName} size="sm" />
                        <span className="font-semibold text-[#F5F7FA]">
                          {msg.userName}
                          {msg.userId === user?.id && (
                            <span className="ml-1 text-[10px] text-[#C5F45B]">(you)</span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] tabular-nums text-[#65707D]">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReplyTo(msg)}
                          aria-label="Reply to message"
                          className="p-0.5 text-[#65707D] hover:text-[#C5F45B]"
                        >
                          <Reply className="h-3 w-3" />
                        </button>
                        {user && msg.userId !== user.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleReport(msg.id)}
                              aria-label="Report message"
                              className="p-0.5 text-[#65707D] hover:text-[#FF7438]"
                            >
                              <Flag className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMutedIds((prev) => new Set([...prev, msg.userId]))
                              }
                              aria-label="Mute user locally"
                              className="p-0.5 text-[#65707D] hover:text-[#F5F7FA]"
                            >
                              <VolumeX className="h-3 w-3" />
                            </button>
                          </>
                        )}
                        {user?.role === "admin" && (
                          <button
                            type="button"
                            onClick={() => void handlePin(msg.id)}
                            aria-label="Pin message"
                            className={`p-0.5 ${
                              msg.isPinned ? "text-[#C5F45B]" : "text-[#65707D] hover:text-[#C5F45B]"
                            }`}
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    {parent && (
                      <p className="mb-1 border-l-2 border-[#2A323B] pl-2 text-[11px] text-[#65707D]">
                        Replying to {parent.userName}: {parent.text}
                      </p>
                    )}
                    <p className="break-words text-[#F5F7FA]">{msg.text}</p>
                  </motion.div>
                );
              })
            )}
          </div>

          {notice && (
            <p
              role="alert"
              className={`border-t px-3 py-1.5 text-[11px] ${
                notice.kind === "ok"
                  ? "border-[#C5F45B]/40 bg-[#C5F45B]/10 text-[#C5F45B]"
                  : "border-[#FF7438]/50 bg-[#FF7438]/15 text-[#FF7438]"
              }`}
            >
              {notice.text}
            </p>
          )}

          {replyTo && (
            <div className="flex items-center justify-between border-t border-[#2A323B] bg-[#202730] px-3 py-1 text-[11px] text-[#929BA7]">
              <span className="truncate">Replying to {replyTo.userName}: {replyTo.text}</span>
              <button type="button" onClick={() => setReplyTo(null)} className="ml-2 text-[#F5F7FA]">
                Cancel
              </button>
            </div>
          )}

          <AnimatePresence>
            {activeTypers.length > 0 && (
              <motion.p
                key="typing-bar"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.16 }}
                aria-live="polite"
                className="flex items-center gap-1.5 border-t border-[#2A323B] bg-[#11151A] px-3 py-1 text-[10px] font-medium text-[#C5F45B]"
              >
                <TypingDots colorClass="bg-[#C5F45B]" />
                <span>
                  {activeTypers.map((t) => t.userName).join(", ")}{" "}
                  {activeTypers.length === 1 ? "is" : "are"} typing
                </span>
              </motion.p>
            )}
          </AnimatePresence>

          {user && token ? (
            <form onSubmit={sendChat} className="flex items-center gap-2 border-t border-[#2A323B] bg-[#11151A] p-2">
              <label htmlFor="fanzone-chat-input" className="sr-only">
                Chat message
              </label>
              <input
                id="fanzone-chat-input"
                type="text"
                maxLength={280}
                value={text}
                onChange={(e) => {
                  const val = e.target.value;
                  setText(val);
                  onTyping?.(user.name, val.trim().length > 0, user.id);
                }}
                onBlur={() => onTyping?.(user.name, false, user.id)}
                placeholder="Talk cricket (EN/TA/HI moderated, 5 / 10 s)..."
                className="min-w-0 flex-1 border border-[#2A323B] bg-[#090B0E] px-2.5 py-2 text-xs text-[#F5F7FA] placeholder:text-[#65707D]"
              />
              <button
                type="submit"
                disabled={busy}
                className="border border-[#C5F45B] bg-[#C5F45B] px-3 py-2 text-xs font-bold text-[#090B0E] uppercase disabled:opacity-50"
              >
                Send
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between border-t border-[#2A323B] bg-[#11151A] px-3 py-2.5 text-xs text-[#929BA7]">
              <span>Sign in to chat, vote in polls, and create groups.</span>
              <button
                type="button"
                onClick={onRequireAuth}
                className="inline-flex items-center gap-1 border border-[#C5F45B] px-2.5 py-1 text-[11px] font-bold text-[#C5F45B] uppercase"
              >
                <LogIn className="h-3 w-3" aria-hidden="true" />
                Sign In
              </button>
            </div>
          )}
        </div>

        {/* Right rail: Live Polls + Friends Battle */}
        <div className="space-y-4 lg:col-span-5">
          {/* Live Polls */}
          <div className="border border-[#2A323B] bg-[#171C22] p-3.5">
            <div className="mb-3 flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider uppercase">
              <BarChart2 className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              Live Fan Polls (+15 XP per poll)
            </div>
            {polls.length === 0 ? (
              <p className="text-xs text-[#929BA7]">No active polls right now.</p>
            ) : (
              <div className="space-y-4">
                {polls.map((poll) => (
                  <div key={poll.id} className="space-y-2 border-t border-[#2A323B] pt-3 first:border-t-0 first:pt-0">
                    <p className="text-xs font-semibold text-[#F5F7FA]">{poll.question}</p>
                    <div className="space-y-1.5">
                      {poll.options.map((opt, idx) => {
                        const count = poll.voteCounts[idx] ?? 0;
                        const pct = poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
                        const picked = poll.myVote === idx;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={poll.myVote !== null}
                            onClick={() => void handleVote(poll.id, idx)}
                            className={`relative block w-full overflow-hidden border px-2.5 py-2 text-left text-xs ${
                              picked
                                ? "border-[#C5F45B] bg-[#11151A]"
                                : "border-[#2A323B] bg-[#11151A] hover:border-[#C5F45B]/60"
                            } disabled:cursor-default`}
                          >
                            <motion.span
                              aria-hidden="true"
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: poll.myVote !== null ? pct / 100 : 0 }}
                              transition={{ duration: 0.36, ease: BROADCAST_EASE }}
                              className={`absolute inset-0 origin-left ${picked ? "bg-[#C5F45B]/20" : "bg-[#202730]"}`}
                            />
                            <span className="relative flex items-center justify-between gap-2">
                              <span className="font-medium text-[#F5F7FA]">{opt}</span>
                              {poll.myVote !== null && (
                                <span className="tabular-nums text-[11px] text-[#C5F45B]">
                                  {pct}% ({count})
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] tabular-nums text-[#65707D]">
                      {poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Friends Battle Private Groups */}
          <div className="border border-[#2A323B] bg-[#171C22] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider uppercase">
              <Users className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              Friends Battle Groups
            </div>
            <p className="mb-3 text-[11px] text-[#929BA7]">
              Create or join a private group using real PredictX scores. No money or betting.
            </p>

            <div className="space-y-2">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="New group name"
                  className="min-w-0 flex-1 border border-[#2A323B] bg-[#090B0E] px-2 py-1.5 text-xs text-[#F5F7FA]"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateGroup()}
                  className="inline-flex items-center gap-1 border border-[#C5F45B] bg-[#C5F45B] px-2.5 py-1.5 text-[11px] font-bold text-[#090B0E] uppercase"
                >
                  <Plus className="h-3 w-3" />
                  Create
                </button>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="Invite code (e.g. A1B2C3)"
                  className="min-w-0 flex-1 border border-[#2A323B] bg-[#090B0E] px-2 py-1.5 text-xs uppercase text-[#F5F7FA]"
                />
                <button
                  type="button"
                  onClick={() => void handleJoinGroup()}
                  className="border border-[#2A323B] bg-[#11151A] px-2.5 py-1.5 text-[11px] font-bold text-[#F5F7FA] uppercase hover:border-[#C5F45B]"
                >
                  Join
                </button>
              </div>
            </div>

            {groupNotice && (
              <p className="mt-2 text-[11px] text-[#C5F45B]">{groupNotice}</p>
            )}

            {user && (groupsQuery.data?.groups ?? []).length > 0 && (
              <div className="mt-3 space-y-2">
                {groupsQuery.data!.groups.map((g) => (
                  <div key={g.id} className="border border-[#2A323B] bg-[#11151A] p-2.5 text-xs">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-bold text-[#F5F7FA]">{g.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(g.inviteCode).catch(() => {});
                          setCopiedCode(g.inviteCode);
                          window.setTimeout(() => setCopiedCode(null), 1800);
                        }}
                        className="inline-flex items-center gap-1 border border-[#2A323B] bg-[#171C22] px-1.5 py-0.5 font-mono text-[10px] text-[#C5F45B] hover:border-[#C5F45B]"
                      >
                        {copiedCode === g.inviteCode ? (
                          <Check className="h-2.5 w-2.5" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" />
                        )}
                        {g.inviteCode}
                      </button>
                    </div>
                    <div className="space-y-1">
                      {g.standings.slice(0, 5).map((s) => (
                        <div key={s.userId} className="flex justify-between tabular-nums text-[11px]">
                          <span className="text-[#929BA7]">#{s.rank} {s.name}</span>
                          <span className="font-semibold text-[#F5F7FA]">{s.totalPoints} pts</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
