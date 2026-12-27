import { WifiOff, Shield } from "lucide-react";

const AVATAR_TONES: Record<string, string> = {
  striker: "border-[#C5F45B]/80 bg-[#C5F45B]/15 text-[#C5F45B]",
  keeper: "border-[#FF7438]/80 bg-[#FF7438]/15 text-[#FF7438]",
  pacer: "border-[#FF7438]/80 bg-[#202730] text-[#FF7438]",
  spinner: "border-[#C5F45B]/70 bg-[#202730] text-[#C5F45B]",
  captain: "border-[#F5F7FA]/60 bg-[#202730] text-[#F5F7FA]",
  analyst: "border-[#C5F45B]/60 bg-[#10141A] text-[#C5F45B]",
};

function initialsFromName(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "KB";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function KrikbuzzMark({ size = "md" }: { size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-7 w-7" : "h-8 w-8";
  return (
    <svg
      viewBox="0 0 36 36"
      className={`${dim} shrink-0`}
      aria-hidden="true"
    >
      <path d="M5 4h9L10.5 19 22 4h10L17.5 21 29 32H18.5L10 23.2 8.2 32H0L5 4Z" fill="#C5F45B" transform="translate(2 0) scale(0.95)" />
      <polygon points="27,4 35,4 31,12" fill="#FF7438" />
    </svg>
  );
}

export function FanAvatar({
  name,
  avatarKey = "striker",
  size = "sm",
  shape = "circle",
}: {
  name: string;
  avatarKey?: string;
  size?: "sm" | "md" | "lg";
  shape?: "circle" | "square";
}) {
  const tone = AVATAR_TONES[avatarKey] ?? AVATAR_TONES.striker;
  const dims =
    size === "lg"
      ? "h-12 w-12 text-base"
      : size === "md"
        ? "h-9 w-9 text-xs"
        : "h-7 w-7 text-[10px]";
  const radius = shape === "circle" ? "rounded-full" : "rounded-md";
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border font-display font-bold tracking-wide uppercase ${radius} ${dims} ${tone}`}
      aria-hidden="true"
    >
      {initialsFromName(name)}
    </span>
  );
}

/**
 * Original geometric SVG team marks for fictional teams (no real team logos).
 */
export function TeamLogo({
  short,
  accent = "lime",
  size = "md",
}: {
  short: string;
  accent?: "lime" | "orange";
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const isLime = accent === "lime";
  const stroke = isLime ? "#C5F45B" : "#FF7438";
  const fill = isLime ? "rgba(197,244,91,0.14)" : "rgba(255,116,56,0.16)";
  const box =
    size === "xl"
      ? "h-16 w-16 sm:h-20 sm:w-20"
      : size === "lg"
        ? "h-12 w-12"
        : size === "sm"
          ? "h-6 w-6"
          : "h-9 w-9";

  const isApex = short.toUpperCase().startsWith("A");

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${box}`}
      aria-hidden="true"
      title={short}
    >
      {isApex ? (
        <svg viewBox="0 0 48 48" className="h-full w-full drop-shadow-sm">
          <polygon
            points="24,3 44,12 40,34 24,45 8,34 4,12"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
          />
          <path
            d="M24 10L34 34H28.5L24 23L19.5 34H14L24 10Z"
            fill={stroke}
          />
          <rect x="20.5" y="29" width="7" height="3" fill="#080A0D" />
        </svg>
      ) : (
        <svg viewBox="0 0 48 48" className="h-full w-full drop-shadow-sm">
          <polygon
            points="24,3 44,14 44,34 24,45 4,34 4,14"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
          />
          <path
            d="M12 34L17 13H22L24 23L26 13H31L36 34H30.5L27.8 21L25.8 31H22.2L20.2 21L17.5 34H12Z"
            fill={stroke}
          />
        </svg>
      )}
    </span>
  );
}

export function RoleBadge({ role }: { role: "fan" | "admin" }) {
  if (role !== "admin") return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#FF7438] bg-[#FF7438]/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#FF7438] uppercase">
      <Shield className="h-2.5 w-2.5" aria-hidden="true" />
      ADMIN
    </span>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  right,
}: {
  eyebrow: string;
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#29333E] pb-2.5">
      <div>
        <p className="text-[10px] font-bold tracking-[0.18em] text-[#C5F45B] uppercase">
          {eyebrow}
        </p>
        <h2 className="mt-0.5 font-heading text-xl font-bold tracking-tight text-[#F5F7FA] sm:text-2xl">
          {title}
        </h2>
      </div>
      {right}
    </div>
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
    <div className="rounded-lg border border-[#29333E] bg-[#10141A] p-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold">
        <span className="font-heading text-[#C5F45B] uppercase">
          Level {level} · Season Pass
        </span>
        <span className="tabular-nums text-[#929BA7]">
          {currentLevelXp} / {nextLevelXp} XP
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#1D252E]">
        <div
          className="h-full rounded-full bg-[#C5F45B] transition-all duration-300"
          style={{ width: `${Math.max(2, Math.min(100, progressPct))}%` }}
        />
      </div>
    </div>
  );
}

export function OfflineVaultBanner({ updatedAt }: { updatedAt: string | null }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FF7438] bg-[#FF7438]/15 px-3 py-2 text-xs text-[#F5F7FA] md:px-5"
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        <WifiOff className="h-3.5 w-3.5 text-[#FF7438]" aria-hidden="true" />
        Offline Score Vault — showing last synced scorecard.
      </span>
      <span className="tabular-nums text-[11px] text-[#929BA7]">
        {updatedAt
          ? `Last updated ${new Date(updatedAt).toLocaleTimeString()}`
          : "No synced timestamp"}
      </span>
    </div>
  );
}

export function PanelSkeleton({ height = "h-40" }: { height?: string }) {
  return (
    <div
      className={`${height} animate-pulse rounded-xl border border-[#29333E] bg-[#151B22]`}
      aria-hidden="true"
    />
  );
}
