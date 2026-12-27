import { useEffect, useState } from "react";
import type { Transition, Variants } from "framer-motion";

/**
 * Centralized KRIKBUZZ LIVE motion design system.
 * Transform & opacity only; honors reduced motion and pauses ambient CSS when tab is hidden.
 */
export const MOTION_DURATION = {
  buttonFeedback: 0.14, // 120–180 ms
  tabTransition: 0.21, // 180–250 ms
  modalTransition: 0.26, // 220–320 ms
  scoreChange: 0.42, // 350–500 ms
  fourEffect: 0.72, // 500–800 ms
  sixEffect: 1.05, // 700–1200 ms
  wicketReveal: 0.88, // 600–1000 ms
  overComplete: 1.15,
  inningsChange: 1.4,
  achievementReveal: 1.05, // 800–1200 ms
} as const;

export const MOTION_DURATION_MS = {
  fourBannerHold: 2100,
  sixBannerHold: 2400,
  wicketBannerHold: 2600,
  overBannerHold: 2200,
  inningsBannerHold: 2800,
  scoreHighlight: 480,
} as const;

export const BROADCAST_EASE = [0.22, 1, 0.36, 1] as const;
export const IMPACT_EASE = [0.16, 1, 0.3, 1] as const;
export const EXIT_EASE = [0.4, 0, 1, 1] as const;

export const SNAPPY_SPRING: Transition = {
  type: "spring",
  stiffness: 460,
  damping: 32,
  mass: 0.7,
};

export const SCORE_SPRING: Transition = {
  type: "spring",
  stiffness: 360,
  damping: 26,
  mass: 0.8,
};

export const BADGE_SPRING: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 22,
  mass: 0.65,
};

export const modalOverlayVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.18, ease: BROADCAST_EASE } },
  exit: { opacity: 0, transition: { duration: 0.15, ease: EXIT_EASE } },
};

export const modalPanelVariants: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 12 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.modalTransition, ease: BROADCAST_EASE },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: 8,
    transition: { duration: 0.18, ease: EXIT_EASE },
  },
};

export const drawerRightVariants: Variants = {
  hidden: { opacity: 0.7, x: "100%" },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: MOTION_DURATION.modalTransition, ease: BROADCAST_EASE },
  },
  exit: {
    opacity: 0.7,
    x: "100%",
    transition: { duration: 0.2, ease: EXIT_EASE },
  },
};

export const drawerBottomVariants: Variants = {
  hidden: { opacity: 0.7, y: "100%" },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.modalTransition, ease: BROADCAST_EASE },
  },
  exit: {
    opacity: 0.7,
    y: "100%",
    transition: { duration: 0.2, ease: EXIT_EASE },
  },
};

export const feedItemVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: BROADCAST_EASE },
  },
};

export const staggerContainerVariants: Variants = {
  hidden: { opacity: 1 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.045 },
  },
};

/**
 * Tracks document visibility so ambient CSS animations pause when tab is hidden.
 */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState<boolean>(() =>
    typeof document === "undefined" ? true : document.visibilityState === "visible"
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const sync = () => {
      const isVisible = document.visibilityState === "visible";
      setVisible(isVisible);
      document.documentElement.dataset.pageHidden = isVisible ? "false" : "true";
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      delete document.documentElement.dataset.pageHidden;
    };
  }, []);

  return visible;
}

/**
 * Compact mobile motion flag (< 768px) to scale down particle counts and travel distances.
 */
export function useIsMobileMotion(): boolean {
  const [mobile, setMobile] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (ev: MediaQueryListEvent) => setMobile(ev.matches);
    setMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return mobile;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  if (document.documentElement.dataset.motion === "reduced") return true;
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
