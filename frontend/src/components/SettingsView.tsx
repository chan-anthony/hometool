import { useEffect, useState, type FormEvent } from "react";
import { Bell, Check, Plus, Save, Send, Trash2, Users } from "lucide-react";
import { api } from "../api/client";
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

const LEAD_PRESETS = [
  { label: "At 00:00", hours: 0 },
  { label: "3h before", hours: 3 },
  { label: "6h before", hours: 6 },
  { label: "12h before", hours: 12 },
  { label: "1 day (24h)", hours: 24 },
  { label: "2 days (48h)", hours: 48 },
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
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [drafts, setDrafts] = useState<Record<number, UserDraft>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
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
      setError(err instanceof Error ? err.message : "Failed to save user");
    } finally {
      setSavingId(null);
    }
  }

  async function handleTestNotification(userId: number) {
    const d = drafts[userId];
    setError(null);
    setTestResults((prev) => ({ ...prev, [userId]: { ok: true, text: "Sending..." } }));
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
          text: err instanceof Error ? err.message : "Failed to send test push",
        },
      }));
    }
  }

  async function handleDeleteUser(user: User) {
    if (!window.confirm(`Delete "${user.name}" and all their laundry & dish logs?`)) {
      return;
    }
    setError(null);
    try {
      await api.deleteUser(user.id);
      await onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete user");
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
      setError(err instanceof Error ? err.message : "Failed to create member");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* System / ntfy Info Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-2">
          <Bell className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold text-slate-900">ntfy Push &amp; Schedule Info</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600">
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <span className="block text-slate-400 font-semibold uppercase mb-0.5">
              ntfy Server URL
            </span>
            <code className="font-mono text-slate-800 break-all">
              {appInfo?.ntfy_base_url ?? "Loading..."}
            </code>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <span className="block text-slate-400 font-semibold uppercase mb-0.5">
              Server Timezone
            </span>
            <span className="font-semibold text-slate-800">{appInfo?.timezone ?? "..."}</span>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
            <span className="block text-slate-400 font-semibold uppercase mb-0.5">
              Washing Date Anchor
            </span>
            <span className="font-semibold text-slate-800">00:00 Local Time</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Add Family Member */}
      <form
        onSubmit={handleAddUser}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-600" />
          <h3 className="text-base font-bold text-slate-900">Add Family Member</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Name</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Alice"
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              ntfy Topic (subscribe in ntfy app)
            </label>
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="e.g. home-laundry-alice"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Notify Hours Before 00:00
            </label>
            <input
              type="number"
              min={0}
              max={336}
              value={newLeadHours}
              onChange={(e) => setNewLeadHours(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 text-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newLunch}
                onChange={(e) => setNewLunch(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Join Lunch Dishes</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newDinner}
                onChange={(e) => setNewDinner(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Join Dinner Dishes</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={adding || !newName.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition"
          >
            <Plus className="w-4 h-4" />
            Add Member
          </button>
        </div>
        <p className="text-xs text-slate-400">
          New members joining an existing dish rotation automatically start at the current group
          minimum count so they aren&apos;t stuck washing consecutively.
        </p>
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
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full text-white font-bold flex items-center justify-center"
                    style={{ backgroundColor: d.avatar_color }}
                  >
                    {d.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateDraft(u.id, { avatar_color: c })}
                        className={`w-5 h-5 rounded-full transition ${
                          d.avatar_color === c ? "ring-2 ring-offset-2 ring-slate-800" : ""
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
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition"
                  >
                    {savedId === u.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Saved
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        Save
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteUser(u)}
                    className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition"
                    title="Delete member"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Name</label>
                  <input
                    type="text"
                    value={d.name}
                    onChange={(e) => updateDraft(u.id, { name: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    ntfy Topic
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={d.ntfy_topic}
                      onChange={(e) => updateDraft(u.id, { ntfy_topic: e.target.value })}
                      placeholder="e.g. home-laundry-name"
                      className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => handleTestNotification(u.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                      title="Save topic first, then send a test push"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Test
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Laundry Reminder (hours before 00:00)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={336}
                    value={d.notify_lead_hours}
                    onChange={(e) =>
                      updateDraft(u.id, { notify_lead_hours: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Presets + Dish rotation toggles */}
              <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs text-slate-400 mr-1">Reminder presets:</span>
                  {LEAD_PRESETS.map((p) => (
                    <button
                      key={p.hours}
                      type="button"
                      onClick={() => updateDraft(u.id, { notify_lead_hours: p.hours })}
                      className={`px-2 py-1 rounded-lg text-xs font-medium border transition ${
                        d.notify_lead_hours === p.hours
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-4 text-xs font-semibold text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.in_lunch_rotation}
                      onChange={(e) =>
                        updateDraft(u.id, { in_lunch_rotation: e.target.checked })
                      }
                    />
                    <span>Lunch Dishes</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.in_dinner_rotation}
                      onChange={(e) =>
                        updateDraft(u.id, { in_dinner_rotation: e.target.checked })
                      }
                    />
                    <span>Dinner Dishes</span>
                  </label>
                </div>
              </div>

              {testRes && (
                <div
                  className={`rounded-xl px-3 py-2 text-xs ${
                    testRes.ok
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : "bg-red-50 text-red-700 border border-red-200"
                  }`}
                >
                  {testRes.text}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
