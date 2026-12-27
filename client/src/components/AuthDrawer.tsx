import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, LogIn, UserPlus } from "lucide-react";
import type { PublicUser } from "@krikbuzz/shared";
import { api, ApiError } from "../api/client";
import { drawerRightVariants, modalOverlayVariants } from "../motion/motionTokens";

interface AuthDrawerProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: PublicUser) => void;
}

export function AuthDrawer({
  open,
  onClose,
  onAuthenticated,
}: AuthDrawerProps) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    // Reset to login mode and clear stale errors only when the drawer transitions open.
    setMode("login");
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res =
        mode === "signup"
          ? await api.signup(email, password, name)
          : await api.login(email, password);
      onAuthenticated(res.token, res.user);
      setPassword("");
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Authentication failed. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
    {open && (
    <motion.div
      key="auth-drawer-overlay"
      variants={modalOverlayVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "login" ? "Sign in" : "Create fan account"}
    >
      <motion.div
        variants={drawerRightVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        className="flex h-full w-full max-w-sm flex-col border-l border-[#272E37] bg-[#11151A]"
      >
        <div className="flex items-center justify-between border-b border-[#272E37] px-4 py-3">
          <h2 className="font-display text-xl font-bold tracking-wide text-[#F5F7FA] uppercase">
            {mode === "login" ? "Fan Sign In" : "Create Fan Account"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close auth drawer"
            className="border border-[#272E37] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-[#272E37]">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold tracking-wider uppercase ${
              mode === "login"
                ? "border-b-2 border-[#C5F45B] bg-[#171C22] text-[#C5F45B]"
                : "text-[#929BA7] hover:text-[#F5F7FA]"
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold tracking-wider uppercase ${
              mode === "signup"
                ? "border-b-2 border-[#C5F45B] bg-[#171C22] text-[#C5F45B]"
                : "text-[#929BA7] hover:text-[#F5F7FA]"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          {mode === "signup" && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1 block text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase"
              >
                Display Name
              </label>
              <input
                id="auth-name"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full border border-[#272E37] bg-[#090B0E] px-3 py-2 text-sm text-[#F5F7FA]"
                placeholder="Cricket Fan"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase"
            >
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-[#272E37] bg-[#090B0E] px-3 py-2 text-sm text-[#F5F7FA]"
              placeholder="fan@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === "signup" ? 8 : 1}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-[#272E37] bg-[#090B0E] px-3 py-2 text-sm text-[#F5F7FA]"
              placeholder={mode === "signup" ? "At least 8 characters" : "Password"}
            />
          </div>

          {error && (
            <p role="alert" className="border border-[#FF7438] bg-[#FF7438]/15 px-2.5 py-1.5 text-xs text-[#FF7438]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full border border-[#C5F45B] bg-[#C5F45B] py-2.5 text-xs font-bold tracking-wider text-[#090B0E] uppercase disabled:opacity-50"
          >
            {busy
              ? "Please wait..."
              : mode === "login"
                ? "Sign In"
                : "Create Account"}
          </button>

          <p className="text-[11px] text-[#929BA7]">
            Public signups always receive the fan role. Matches, balls, ranks, and Ask work without signing in.
          </p>
        </form>
      </motion.div>
    </motion.div>
    )}
    </AnimatePresence>
  );
}
