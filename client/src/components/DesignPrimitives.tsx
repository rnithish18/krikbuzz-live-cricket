import { Shield, Zap, WifiOff } from "lucide-react";

export function TeamLogo({
  short,
  accent = "lime",
  size = "md",
}: {
  short: string;
  accent?: "lime" | "orange" | "neutral";
  size?: "sm" | "md" | "lg";
}) {
  const palette =
    accent === "lime"
      ? "border-[#C5F45B]/70 bg-[#C5F45B]/10 text-[#C5F45B]"
      : accent === "orange"
        ? "border-[#FF7438]/70 bg-[#FF7438]/10 text-[#FF7438]"
        : "border-[#2A323B] bg-[#202730] text-[#F5F7FA]";
  const dim =
    size === "lg"
      ? "h-12 w-12 text-lg"
      : size === "sm"
        ? "h-7 w-7 text-[11px]"
        : "h-9 w-9 text-sm";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border font-display font-extrabold tracking-wider uppercase ${palette} ${dim}`}
      aria-hidden="true"
    >
      {short.slice(0, 3)}
    </span>
  );
}

const AVATAR_STYLES: Record<string, { bg: string; fg: string; tag: string }> = {
  striker: { bg: "bg-[#C5F45B]/15 border-[#C5F45B]/60", fg: "text-[#C5F45B]", tag: "ST" },
  keeper: { bg: "bg-[#FF7438]/15 border-[#FF7438]/60", fg: "text-[#FF7438]", tag: "WK" },
  pacer: { bg: "bg-[#202730] border-[#929BA7]/60", fg: "text-[#F5F7FA]", tag: "PC" },
  spinner: { bg: "bg-[#C5F45B]/10 border-[#2A323B]", fg: "text-[#C5F45B]", tag: "SP" },
  captain: { bg: "bg-[#FF7438]/20 border-[#FF7438]", fg: "text-[#FF7438]", tag: "CP" },
  analyst: { bg: "bg-[#202730] border-[#C5F45B]/50", fg: "text-[#F5F7FA]", tag: "IQ" },
};

export function FanAvatar({
  name,
  avatarKey = "striker",
  size = "sm",
}: {
  name: string;
  avatarKey?: string;
  size?: "sm" | "md" | "lg";
}) {
  const st = AVATAR_STYLES[avatarKey] ?? AVATAR_STYLES.striker!;
  const initials = name
    .split(/\s+/)
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase() || st.tag;
  const dim =
    size === "lg"
      ? "h-12 w-12 text-base"
      : size === "md"
        ? "h-9 w-9 text-xs"
        : "h-7 w-7 text-[10px]";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border font-heading font-bold uppercase ${st.bg} ${st.fg} ${dim}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function XPProgressBar({
  level,
  currentLevelXp,
  nextLevelXp,
  progressPct,
}: {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
}) {
  return (
    <div className="border border-[#2A323B] bg-[#11151A] p-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase">
        <span className="inline-flex items-center gap-1.5 text-[#C5F45B]">
          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
          Level {level}
        </span>
        <span className="tabular-nums text-[#929BA7]">
          {currentLevelXp} / {nextLevelXp} XP
        </span>
      </div>
      <div className="h-2 w-full bg-[#202730]">
        <div
          className="h-full bg-[#C5F45B] transition-all duration-300"
          style={{ width: `${Math.max(4, progressPct)}%` }}
        />
      </div>
    </div>
  );
}

export function OfflineVaultBanner({ updatedAt }: { updatedAt: string | null }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-[#FF7438] bg-[#FF7438]/15 px-3 py-1.5 text-xs font-medium text-[#FF7438]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Offline, last updated at{" "}
        {updatedAt ? new Date(updatedAt).toLocaleTimeString() : "unavailable"} — cached score vault active.
      </span>
    </div>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  right,
}: {
  eyebrow?: string;
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#2A323B] pb-2">
      <div>
        {eyebrow && (
          <p className="text-[10px] font-semibold tracking-[0.14em] text-[#C5F45B] uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="font-heading text-lg font-bold text-[#F5F7FA] sm:text-xl">
          {title}
        </h2>
      </div>
      {right}
    </div>
  );
}

export function RoleBadge({ role }: { role: "fan" | "admin" }) {
  if (role !== "admin") return null;
  return (
    <span className="inline-flex items-center gap-1 border border-[#FF7438]/70 bg-[#FF7438]/10 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-[#FF7438] uppercase">
      <Shield className="h-2.5 w-2.5" aria-hidden="true" />
      ADMIN
    </span>
  );
}
