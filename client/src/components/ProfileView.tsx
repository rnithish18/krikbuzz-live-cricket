import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, LogIn, Save } from "lucide-react";
import type { PublicUser } from "@krikbuzz/shared";
import { api, ApiError, type UserPrefs } from "../api/client";
import { FanAvatar, RoleBadge, SectionHeader, XPProgressBar } from "./DesignPrimitives";

const AVATAR_KEYS = ["striker", "keeper", "pacer", "spinner", "captain", "analyst"] as const;
const TEAMS = ["Apex Strikers", "Metro Titans"] as const;

export function ProfileView({
  mode,
  user,
  token,
  onRequireAuth,
  onPrefsApplied,
}: {
  mode: "profile" | "settings";
  user: PublicUser | null;
  token: string | null;
  onRequireAuth: () => void;
  onPrefsApplied: (prefs: UserPrefs) => void;
}) {
  const queryClient = useQueryClient();
  const profileQuery = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: () => api.getProfile(token!),
    enabled: Boolean(user && token),
  });

  const p = profileQuery.data?.profile;
  const [name, setName] = useState("");
  const [team, setTeam] = useState<string>("");
  const [avatarKey, setAvatarKey] = useState<string>("striker");
  const [prefs, setPrefs] = useState<UserPrefs>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!p) return;
    setName(p.name);
    setTeam(p.favouriteTeam ?? "");
    setAvatarKey(p.avatarKey ?? "striker");
    setPrefs(p.prefs ?? {});
  }, [p]);

  if (!user || !token) {
    return (
      <div className="border border-[#2A323B] bg-[#171C22] p-6 text-center">
        <p className="font-heading text-base font-bold text-[#F5F7FA]">
          Sign in to customize your profile and settings
        </p>
        <p className="mt-1 text-xs text-[#929BA7]">
          Your avatar, favourite team, Fan XP, achievements, and display preferences persist in PostgreSQL.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-4 inline-flex items-center gap-1.5 border border-[#C5F45B] bg-[#C5F45B] px-4 py-2 text-xs font-bold text-[#090B0E] uppercase"
        >
          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          Sign In
        </button>
      </div>
    );
  }

  const saveAll = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await api.updateProfile(
        {
          name: name.trim() || undefined,
          favouriteTeam: team || null,
          avatarKey,
          prefs,
        },
        token
      );
      onPrefsApplied(prefs);
      setMsg("Saved to database.");
      await queryClient.invalidateQueries({ queryKey: ["profile", user.id] });
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const requestNotifications = async () => {
    if (!("Notification" in window)) {
      setMsg("Browser notifications are not supported on this device.");
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      setMsg(`Notification permission: ${perm}.`);
      return;
    }
    try {
      const cfg = await api.getPushPublicKey();
      if (!cfg.enabled || !cfg.publicKey || !("serviceWorker" in navigator)) {
        setMsg("Browser alerts enabled (in-tab). Server Web Push awaits VAPID keys on the server.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const padding = "=".repeat((4 - (cfg.publicKey.length % 4)) % 4);
      const b64 = (cfg.publicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
      const rawKey = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: rawKey,
      });
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await api.subscribePush(
          {
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
            notifyWickets: prefs.notifyWickets !== false,
            notifyInnings: prefs.notifyInnings !== false,
            notifyMatch: prefs.notifyPredictions !== false,
          },
          token
        );
        setMsg("Subscribed to server Web Push alerts (works with tab closed).");
      }
    } catch (err) {
      setMsg(err instanceof Error ? `Push setup note: ${err.message}` : "Browser alerts granted.");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow={mode === "profile" ? "Fan Identity" : "Preferences"}
        title={mode === "profile" ? "Profile" : "Settings"}
      />

      {p && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="border border-[#2A323B] bg-[#171C22] p-4">
              <div className="flex items-center gap-3">
                <FanAvatar name={p.name} avatarKey={avatarKey} size="lg" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-heading text-lg font-bold text-[#F5F7FA]">{p.name}</h3>
                    <RoleBadge role={p.role} />
                  </div>
                  <p className="truncate text-xs text-[#929BA7]">{p.email}</p>
                  <p className="mt-0.5 text-[11px] text-[#C5F45B]">
                    {p.favouriteTeam ?? "No favourite team chosen"}
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <XPProgressBar {...p.levelInfo} />
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="border border-[#2A323B] bg-[#11151A] p-2">
                  <span className="text-[10px] text-[#65707D] uppercase">Points</span>
                  <div className="font-display text-2xl font-bold text-[#C5F45B]">{p.stats.totalPoints}</div>
                </div>
                <div className="border border-[#2A323B] bg-[#11151A] p-2">
                  <span className="text-[10px] text-[#65707D] uppercase">Accuracy</span>
                  <div className="font-display text-2xl font-bold text-[#F5F7FA]">{p.stats.accuracyPct}%</div>
                </div>
                <div className="border border-[#2A323B] bg-[#11151A] p-2">
                  <span className="text-[10px] text-[#65707D] uppercase">Best Streak</span>
                  <div className="font-display text-2xl font-bold text-[#FF7438]">{p.bestStreak}</div>
                </div>
              </div>
            </div>

            {p.recentXp.length > 0 && (
              <div className="border border-[#2A323B] bg-[#171C22] p-3">
                <p className="mb-2 text-[11px] font-bold text-[#929BA7] uppercase">Recent XP Activity</p>
                <div className="divide-y divide-[#2A323B] text-xs">
                  {p.recentXp.slice(0, 8).map((x) => (
                    <div key={x.id} className="flex justify-between py-1.5">
                      <span className="text-[#929BA7]">{x.reason}</span>
                      <span className="font-semibold tabular-nums text-[#C5F45B]">+{x.amount} XP</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4 lg:col-span-7">
            <div className="space-y-4 border border-[#2A323B] bg-[#171C22] p-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-[#929BA7] uppercase">Display Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={80}
                    className="w-full border border-[#2A323B] bg-[#090B0E] px-2.5 py-2 text-[#F5F7FA]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-[#929BA7] uppercase">Favourite Team</span>
                  <select
                    value={team}
                    onChange={(e) => setTeam(e.target.value)}
                    className="w-full border border-[#2A323B] bg-[#090B0E] px-2.5 py-2 text-[#F5F7FA]"
                  >
                    <option value="">None</option>
                    {TEAMS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <span className="mb-1.5 block text-[10px] font-semibold text-[#929BA7] uppercase">Avatar Badge</span>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {AVATAR_KEYS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setAvatarKey(k)}
                      className={`flex flex-col items-center gap-1 border p-2 text-[10px] uppercase ${
                        avatarKey === k
                          ? "border-[#C5F45B] bg-[#C5F45B]/10 text-[#C5F45B]"
                          : "border-[#2A323B] bg-[#11151A] text-[#929BA7]"
                      }`}
                    >
                      <FanAvatar name={name || "KB"} avatarKey={k} size="sm" />
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#2A323B] pt-3 sm:grid-cols-2">
                <label className="flex items-center justify-between border border-[#2A323B] bg-[#11151A] px-3 py-2">
                  <span>Font Scale</span>
                  <select
                    value={prefs.fontScale ?? "normal"}
                    onChange={(e) => setPrefs((prev) => ({ ...prev, fontScale: e.target.value as "normal" | "large" }))}
                    className="bg-[#090B0E] px-2 py-0.5 text-[#F5F7FA]"
                  >
                    <option value="normal">Normal</option>
                    <option value="large">Large</option>
                  </select>
                </label>
                <label className="flex items-center justify-between border border-[#2A323B] bg-[#11151A] px-3 py-2">
                  <span>Reduced Motion</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs.reducedMotion)}
                    onChange={(e) => setPrefs((prev) => ({ ...prev, reducedMotion: e.target.checked }))}
                    className="accent-[#C5F45B]"
                  />
                </label>
                <label className="flex items-center justify-between border border-[#2A323B] bg-[#11151A] px-3 py-2">
                  <span>Event Animations</span>
                  <input
                    type="checkbox"
                    checked={prefs.animations !== false}
                    onChange={(e) => setPrefs((prev) => ({ ...prev, animations: e.target.checked }))}
                    className="accent-[#C5F45B]"
                  />
                </label>
                <label className="flex items-center justify-between border border-[#2A323B] bg-[#11151A] px-3 py-2">
                  <span>Wicket Alerts</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs.notifyWickets)}
                    onChange={(e) => setPrefs((prev) => ({ ...prev, notifyWickets: e.target.checked }))}
                    className="accent-[#C5F45B]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void requestNotifications()}
                  className="inline-flex items-center gap-1.5 border border-[#2A323B] bg-[#11151A] px-3 py-2 text-[11px] font-semibold text-[#F5F7FA] uppercase hover:border-[#C5F45B]"
                >
                  <Bell className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
                  Enable Browser Alerts
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveAll()}
                  className="inline-flex items-center gap-1.5 border border-[#C5F45B] bg-[#C5F45B] px-4 py-2 text-[11px] font-bold text-[#090B0E] uppercase disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>

              {msg && <p className="text-[11px] text-[#C5F45B]">{msg}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
