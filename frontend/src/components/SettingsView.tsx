import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Bell, Check, Globe, Plus, Save, Send, Trash2, Users } from "lucide-react";
import { api } from "../api/client";
import { useI18n, type Language } from "../i18n";
import type { AppInfo, User } from "../types";

interface SettingsViewProps {
  users: User[];
  onRefreshUsers: () => Promise<void>;
}

const COLOR_SWATCHES = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#ef4444",
  "#84cc16",
];

interface UserDraft {
  name: string;
  avatar_color: string;
  ntfy_topic: string;
  notify_lead_hours: number;
  in_lunch_rotation: boolean;
  in_dinner_rotation: boolean;
}

export function SettingsView({ users, onRefreshUsers }: SettingsViewProps) {
  const { lang, setLang, t } = useI18n();
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [drafts, setDrafts] = useState<Record<number, UserDraft>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [testResults, setTestResults] = useState<Record<number, { ok: boolean; text: string }>>(
    {}
  );
  const [error, setError] = useState<string | null>(null);

  // New user form
  const [newName, setNewName] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const [newLeadHours, setNewLeadHours] = useState(12);
  const [newLunch, setNewLunch] = useState(true);
  const [newDinner, setNewDinner] = useState(true);
  const [adding, setAdding] = useState(false);

  const leadPresets = [
    { label: t.presetAtMidnight, hours: 0 },
    { label: t.presetHoursBefore(3), hours: 3 },
    { label: t.presetHoursBefore(6), hours: 6 },
    { label: t.presetHoursBefore(12), hours: 12 },
    { label: t.preset1Day, hours: 24 },
    { label: t.preset2Days, hours: 48 },
  ];

  useEffect(() => {
    void api.getInfo().then(setAppInfo).catch(() => {});
  }, []);

  useEffect(() => {
    const next: Record<number, UserDraft> = {};
    for (const u of users) {
      next[u.id] = {
        name: u.name,
        avatar_color: u.avatar_color,
        ntfy_topic: u.ntfy_topic ?? "",
        notify_lead_hours: u.notify_lead_hours,
        in_lunch_rotation: u.in_lunch_rotation,
        in_dinner_rotation: u.in_dinner_rotation,
      };
    }
    setDrafts(next);
  }, [users]);

  function updateDraft(userId: number, patch: Partial<UserDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [userId]: { ...prev[userId], ...patch },
    }));
  }

  async function handleSaveUser(userId: number) {
    const d = drafts[userId];
    if (!d) return;
    setSavingId(userId);
    setError(null);
    try {
      await api.updateUser(userId, {
        name: d.name,
        avatar_color: d.avatar_color,
        ntfy_topic: d.ntfy_topic.trim() || "",
        notify_lead_hours: Math.max(0, Math.min(336, Number(d.notify_lead_hours) || 0)),
        in_lunch_rotation: d.in_lunch_rotation,
        in_dinner_rotation: d.in_dinner_rotation,
      });
      await onRefreshUsers();
      setSavedId(userId);
      setTimeout(() => setSavedId((curr) => (curr === userId ? null : curr)), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.saveUserError);
    } finally {
      setSavingId(null);
    }
  }

  async function handleTestNotification(userId: number) {
    const d = drafts[userId];
    setError(null);
    setTestResults((prev) => ({ ...prev, [userId]: { ok: true, text: t.sending } }));
    try {
      if (d) {
        await api.updateUser(userId, {
          ntfy_topic: d.ntfy_topic.trim() || "",
        });
        await onRefreshUsers();
      }
      const res = await api.testNotification(userId);
      setTestResults((prev) => ({
        ...prev,
        [userId]: { ok: res.ok, text: `${res.detail} (${res.ntfy_url})` },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [userId]: {
          ok: false,
          text: err instanceof Error ? err.message : t.testPushError,
        },
      }));
    }
  }

  async function handleConfirmDeleteUser() {
    if (!pendingDeleteUser) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteUser(pendingDeleteUser.id);
      setPendingDeleteUser(null);
      await onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.deleteUserError);
    } finally {
      setDeleting(false);
    }
  }

  async function handleAddUser(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setAdding(true);
    setError(null);
    try {
      await api.createUser({
        name: newName.trim(),
        ntfy_topic: newTopic.trim() || null,
        notify_lead_hours: newLeadHours,
        in_lunch_rotation: newLunch,
        in_dinner_rotation: newDinner,
      });
      setNewName("");
      setNewTopic("");
      setNewLeadHours(12);
      setNewLunch(true);
      setNewDinner(true);
      await onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.createUserError);
    } finally {
      setAdding(false);
    }
  }

  const languageOptions: { value: Language; label: string }[] = [
    { value: "zh-Hant", label: t.langZhHant },
    { value: "en", label: t.langEn },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Language Setting */}
      <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <Globe className="w-4 h-4 text-blue-400" />
          <h2 className="text-sm font-bold text-slate-100">{t.languageTitle}</h2>
        </div>
        <p className="text-xs text-slate-400 mb-3">{t.languageDesc}</p>
        <div className="grid grid-cols-2 gap-2.5 max-w-md">
          {languageOptions.map((opt) => {
            const active = lang === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLang(opt.value)}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl border-2 text-sm font-bold transition active:scale-[0.98] flex items-center justify-center gap-2 ${
                  active
                    ? "bg-blue-600 border-blue-400 text-white"
                    : "bg-[#12161c] border-[#262d3a] text-slate-300 hover:border-[#374254]"
                }`}
              >
                {active && <Check className="w-4 h-4" />}
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* System / ntfy Info Banner */}
      <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-3">
          <Bell className="w-4 h-4 text-blue-400" />
          <h2 className="text-sm font-bold text-slate-100">{t.ntfyInfoTitle}</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-300">
          <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3">
            <span className="block text-slate-500 font-semibold uppercase mb-0.5">
              {t.ntfyServerUrl}
            </span>
            <code className="font-mono text-slate-200 break-all">
              {appInfo?.ntfy_base_url ?? t.loadingEllipsis}
            </code>
          </div>
          <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3">
            <span className="block text-slate-500 font-semibold uppercase mb-0.5">
              {t.serverTimezone}
            </span>
            <span className="font-semibold text-slate-200">{appInfo?.timezone ?? "..."}</span>
          </div>
          <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3">
            <span className="block text-slate-500 font-semibold uppercase mb-0.5">
              {t.washingDateAnchor}
            </span>
            <span className="font-semibold text-slate-200">{t.localMidnight}</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-950/60 border border-red-800/70 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Add Family Member */}
      <form
        onSubmit={handleAddUser}
        className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-400" />
          <h3 className="text-base font-bold text-slate-100">{t.addFamilyMemberTitle}</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              {t.nameLabel}
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t.namePlaceholder}
              required
              className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              {t.ntfyTopicLabel}
            </label>
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder={t.ntfyTopicPlaceholder}
              className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              {t.notifyLeadLabel}
            </label>
            <input
              type="number"
              min={0}
              max={336}
              value={newLeadHours}
              onChange={(e) => setNewLeadHours(Number(e.target.value))}
              className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 text-sm text-slate-200">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newLunch}
                onChange={(e) => setNewLunch(e.target.checked)}
                className="w-4 h-4 rounded border-[#2d3545] bg-[#11141a] accent-blue-600"
              />
              <span>{t.joinLunchDishes}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newDinner}
                onChange={(e) => setNewDinner(e.target.checked)}
                className="w-4 h-4 rounded border-[#2d3545] bg-[#11141a] accent-blue-600"
              />
              <span>{t.joinDinnerDishes}</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={adding || !newName.trim()}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-500 active:scale-[0.98] disabled:opacity-50 transition"
          >
            <Plus className="w-4 h-4" />
            {t.addMemberSubmit}
          </button>
        </div>
        <p className="text-xs text-slate-500">{t.newMemberOffsetHint}</p>
      </form>

      {/* Member Settings Cards */}
      <div className="space-y-4">
        {users.map((u) => {
          const d = drafts[u.id];
          if (!d) return null;
          const testRes = testResults[u.id];

          return (
            <div
              key={u.id}
              className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: d.avatar_color }}
                  >
                    {d.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateDraft(u.id, { avatar_color: c })}
                        className={`w-6 h-6 rounded-full transition ${
                          d.avatar_color === c
                            ? "ring-2 ring-offset-2 ring-offset-[#161a21] ring-slate-200"
                            : ""
                        }`}
                        style={{ backgroundColor: c }}
                        aria-label={`Select color ${c}`}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingId === u.id}
                    onClick={() => handleSaveUser(u.id)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 active:scale-[0.98] disabled:opacity-50 transition"
                  >
                    {savedId === u.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {t.saved}
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        {t.save}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteUser(u)}
                    className="p-2.5 rounded-xl border border-[#2b3344] text-slate-400 hover:text-red-400 hover:border-red-800/70 hover:bg-red-950/40 transition"
                    title={t.deleteMemberTitle}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">
                    {t.nameLabel}
                  </label>
                  <input
                    type="text"
                    value={d.name}
                    onChange={(e) => updateDraft(u.id, { name: e.target.value })}
                    className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">
                    {t.ntfyTopicShort}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={d.ntfy_topic}
                      onChange={(e) => updateDraft(u.id, { ntfy_topic: e.target.value })}
                      placeholder={t.ntfyTopicPlaceholder}
                      className="flex-1 min-w-0 rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => handleTestNotification(u.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#2d3545] bg-[#1b202a] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-[#242b38] shrink-0 transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {t.test}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">
                    {t.laundryReminderHours}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={336}
                    value={d.notify_lead_hours}
                    onChange={(e) =>
                      updateDraft(u.id, { notify_lead_hours: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100"
                  />
                </div>
              </div>

              {/* Presets + Dish rotation toggles */}
              <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-[#222834]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs text-slate-500 mr-1">{t.reminderPresets}</span>
                  {leadPresets.map((p) => (
                    <button
                      key={p.hours}
                      type="button"
                      onClick={() => updateDraft(u.id, { notify_lead_hours: p.hours })}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                        d.notify_lead_hours === p.hours
                          ? "border-blue-500 bg-blue-950/60 text-blue-300"
                          : "border-[#262d3a] bg-[#12161c] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-4 text-xs font-semibold text-slate-300">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.in_lunch_rotation}
                      onChange={(e) =>
                        updateDraft(u.id, { in_lunch_rotation: e.target.checked })
                      }
                      className="w-4 h-4 rounded accent-blue-600"
                    />
                    <span>{t.lunchDishes}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.in_dinner_rotation}
                      onChange={(e) =>
                        updateDraft(u.id, { in_dinner_rotation: e.target.checked })
                      }
                      className="w-4 h-4 rounded accent-blue-600"
                    />
                    <span>{t.dinnerDishes}</span>
                  </label>
                </div>
              </div>

              {testRes && (
                <div
                  className={`rounded-xl px-3 py-2 text-xs ${
                    testRes.ok
                      ? "bg-emerald-950/60 text-emerald-300 border border-emerald-700/60"
                      : "bg-red-950/60 text-red-300 border border-red-800/70"
                  }`}
                >
                  {testRes.text}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {/* Delete Confirmation Modal */}
      {pendingDeleteUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => !deleting && setPendingDeleteUser(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#181c24] border border-[#2d3546] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-950/80 border border-red-800/70 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-100">{t.deleteMemberTitle}</h3>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  {t.deleteMemberConfirm(pendingDeleteUser.name)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDeleteUser(null)}
                className="min-h-[46px] rounded-xl border border-[#2d3546] bg-[#12161c] hover:bg-[#1e2430] text-sm font-semibold text-slate-200 disabled:opacity-50 transition"
              >
                {t.cancelBtn}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteUser()}
                className="min-h-[46px] rounded-xl bg-red-600 hover:bg-red-500 text-sm font-bold text-white disabled:opacity-50 active:scale-[0.98] transition"
              >
                {deleting ? t.deletingBtn : t.confirmDeleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
