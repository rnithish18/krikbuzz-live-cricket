import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Award, Zap, X } from "lucide-react";
import {
  BROADCAST_EASE,
  IMPACT_EASE,
  MOTION_DURATION,
  prefersReducedMotion,
  useIsMobileMotion,
} from "../motion/motionTokens";

/**
 * Smooth numeric count/roll transition using requestAnimationFrame.
 * Never animates on initial mount so page load never triggers fake score changes.
 */
export function RollingNumber({
  value,
  decimals = 0,
  className = "",
  prefix = "",
  suffix = "",
  durationMs = 420,
}: {
  value: number;
  decimals?: number;
  className?: string;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
}) {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const from = prevRef.current;
    const to = value;
    prevRef.current = to;

    if (from === to) return;
    if (prefersReducedMotion()) {
      setDisplay(to);
      return;
    }

    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      // Ease-out cubic for snappy sports board deceleration.
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (to - from) * eased;
      setDisplay(t >= 1 ? to : next);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value, durationMs]);

  const formatted =
    decimals > 0 ? display.toFixed(decimals) : Math.round(display).toString();

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * Lightweight radial particle burst (transform + opacity only, capped count).
 */
export function ParticleBurst({
  id,
  color = "#C5F45B",
  desktopCount = 10,
  mobileCount = 5,
  spreadPx = 68,
}: {
  id: number | string;
  color?: string;
  desktopCount?: number;
  mobileCount?: number;
  spreadPx?: number;
}) {
  const isMobile = useIsMobileMotion();
  const count = isMobile ? mobileCount : desktopCount;
  const dist = isMobile ? Math.round(spreadPx * 0.65) : spreadPx;

  return (
    <span
      key={id}
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
    >
      {Array.from({ length: count }, (_, idx) => {
        const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
        const radius = idx % 2 === 0 ? dist : dist * 0.72;
        const px = Math.round(Math.cos(angle) * radius);
        const py = Math.round(Math.sin(angle) * radius);
        return (
          <span
            key={idx}
            className="kb-particle absolute block h-1.5 w-1.5 rounded-full"
            style={
              {
                backgroundColor: idx % 3 === 0 ? "#F5F7FA" : color,
                "--px": `${px}px`,
                "--py": `${py}px`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </span>
  );
}

/**
 * Animated 3-dot broadcast indicator (typing / CricketIQ thinking).
 */
export function TypingDots({ colorClass = "bg-[#C5F45B]" }: { colorClass?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 align-middle" aria-hidden="true">
      <span className={`kb-typing-dot h-1 w-1 rounded-full ${colorClass}`} />
      <span className={`kb-typing-dot kb-typing-dot-2 h-1 w-1 rounded-full ${colorClass}`} />
      <span className={`kb-typing-dot kb-typing-dot-3 h-1 w-1 rounded-full ${colorClass}`} />
    </span>
  );
}

/**
 * Celebration reveal for verified achievement unlocks or challenge XP claims.
 */
export function AchievementBurstOverlay({
  celebration,
  onClose,
}: {
  celebration: {
    id: number;
    kind: "achievement" | "xp";
    title: string;
    subtitle: string;
    xp?: number;
  } | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!celebration) return;
    const t = window.setTimeout(onClose, 3800);
    return () => window.clearTimeout(t);
  }, [celebration, onClose]);

  return (
    <AnimatePresence>
      {celebration && (
        <motion.div
          key={celebration.id}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 20, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 14, scale: 0.96 }}
          transition={{ duration: MOTION_DURATION.modalTransition, ease: IMPACT_EASE }}
          className="fixed right-4 bottom-16 z-50 w-[min(92vw,340px)] overflow-hidden rounded-xl border border-[#C5F45B]/80 bg-[#10141A] p-3.5 shadow-2xl lg:bottom-14"
        >
          <span
            aria-hidden="true"
            className="kb-six-flash pointer-events-none absolute inset-0 bg-[#C5F45B]/20"
          />
          <ParticleBurst id={`ach-${celebration.id}`} color="#C5F45B" desktopCount={8} mobileCount={4} spreadPx={54} />

          <div className="relative flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]">
              {celebration.kind === "achievement" ? (
                <Award className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Zap className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold tracking-widest text-[#C5F45B] uppercase">
                {celebration.kind === "achievement" ? "Achievement Unlocked" : "Reward Claimed"}
              </p>
              <p className="mt-0.5 truncate font-heading text-sm font-bold text-[#F5F7FA]">
                {celebration.title}
              </p>
              <p className="mt-0.5 text-[11px] text-[#929BA7]">{celebration.subtitle}</p>
              {celebration.xp !== undefined && celebration.xp > 0 && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.08, duration: 0.25, ease: BROADCAST_EASE }}
                  className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#C5F45B] px-2 py-0.5 font-display text-xs font-extrabold text-[#080A0D]"
                >
                  +{celebration.xp} XP
                </motion.span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Dismiss celebration"
              className="rounded p-0.5 text-[#929BA7] hover:text-[#F5F7FA]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
