import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Globe,
  Palette,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useI18n, type Language } from "../i18n";
import type { AppInfo, NotifyReminderSlot, User } from "../types";
import { ConfirmModal } from "./ConfirmModal";

interface SettingsViewProps {
  users: User[];
  debugMode: boolean;
  onRefreshUsers: () => Promise<void>;
}

const COLOR_SWATCHES = [
  "#2563eb", // Royal Blue
  "#16a34a", // Vivid Green
  "#eab308", // Bright Yellow
  "#f97316", // Vibrant Orange
  "#dc2626", // Bright Red
  "#ec4899", // Hot Pink
  "#9333ea", // Vivid Purple
  "#06b6d4", // Bright Cyan
  "#14b8a6", // Teal
  "#84cc16", // Lime Green
];

const PRESET_REMINDERS: NotifyReminderSlot[] = [
  { day_offset: -1, time: "20:00" },
  { day_offset: 0, time: "07:00" },
  { day_offset: 0, time: "12:00" },
  { day_offset: 0, time: "18:00" },
  { day_offset: 0, time: "21:00" },
];

const DEFAULT_REMINDERS: NotifyReminderSlot[] = [{ day_offset: 0, time: "07:00" }];

interface UserDraft {
  name: string;
  avatar_color: string;
  ntfy_topic: string;
  notify_reminders: NotifyReminderSlot[];
  in_lunch_rotation: boolean;
  in_dinner_rotation: boolean;
}

interface CustomReminderInput {
  day_offset: number;
  time: string;
}

function reminderKey(r: NotifyReminderSlot): string {
  return `${r.day_offset}|${r.time}`;
}

function sortReminders(list: NotifyReminderSlot[]): NotifyReminderSlot[] {
  const map = new Map<string, NotifyReminderSlot>();
  for (const r of list) {
    map.set(reminderKey(r), r);
  }
  return Array.from(map.values()).sort((a, b) =>
    a.day_offset !== b.day_offset ? a.day_offset - b.day_offset : a.time.localeCompare(b.time)
  );
}

function toggleReminder(
  list: NotifyReminderSlot[],
  target: NotifyReminderSlot
): NotifyReminderSlot[] {
  const key = reminderKey(target);
  const exists = list.some((r) => reminderKey(r) === key);
  const next = exists ? list.filter((r) => reminderKey(r) !== key) : [...list, target];
  return sortReminders(next);
}

function isDraftDirty(user: User, draft: UserDraft): boolean {
  const origReminders = sortReminders(
    Array.isArray(user.notify_reminders) ? user.notify_reminders : DEFAULT_REMINDERS
  );
  const origKey = origReminders.map(reminderKey).join(",");
  const draftKey = sortReminders(draft.notify_reminders).map(reminderKey).join(",");
  return (
    draft.name !== user.name ||
    draft.avatar_color !== user.avatar_color ||
    draft.ntfy_topic.trim() !== (user.ntfy_topic ?? "").trim() ||
    draft.in_lunch_rotation !== user.in_lunch_rotation ||
    draft.in_dinner_rotation !== user.in_dinner_rotation ||
    draftKey !== origKey
  );
}

export function SettingsView({ users, debugMode, onRefreshUsers }: SettingsViewProps) {
  const { lang, setLang, t } = useI18n();
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [drafts, setDrafts] = useState<Record<number, UserDraft>>({});
  const [customInputs, setCustomInputs] = useState<Record<number, CustomReminderInput>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingRestorePayload, setPendingRestorePayload] = useState<{
    data: Record<string, unknown>;
    users: number;
    laundry: number;
    dishes: number;
  } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [testResults, setTestResults] = useState<Record<number, { ok: boolean; text: string }>>(
    {}
  );
  const [error, setError] = useState<string | null>(null);
  const [expandedUserId, setExpandedUserId] = useState<number | null>(null);
  const [colorPickerUserId, setColorPickerUserId] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState<boolean>(users.length === 0);

  // New user form (defaults to 07:00 on washing day)
  const [newName, setNewName] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const [newReminders, setNewReminders] = useState<NotifyReminderSlot[]>(DEFAULT_REMINDERS);
  const [newCustom, setNewCustom] = useState<CustomReminderInput>({
    day_offset: 0,
    time: "19:00",
  });
  const [newLunch, setNewLunch] = useState(true);
  const [newDinner, setNewDinner] = useState(true);
  const [adding, setAdding] = useState(false);

  function formatDayOffset(offset: number): string {
    if (offset === 0) return t.reminderDaySame;
    if (offset === -1) return t.reminderDayBefore1;
    return t.reminderDayBeforeN(Math.abs(offset));
  }

  function formatReminderLabel(r: NotifyReminderSlot): string {
    return `${formatDayOffset(r.day_offset)} ${r.time}`;
  }

  useEffect(() => {
    void api.getInfo().then(setAppInfo).catch(() => {});
  }, []);

  useEffect(() => {
    const next: Record<number, UserDraft> = {};
    for (const u of users) {
      const list = Array.isArray(u.notify_reminders) ? u.notify_reminders : DEFAULT_REMINDERS;
      next[u.id] = {
        name: u.name,
        avatar_color: u.avatar_color,
        ntfy_topic: u.ntfy_topic ?? "",
        notify_reminders: sortReminders(list),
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
        notify_reminders: d.notify_reminders,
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
        notify_reminders: newReminders,
        in_lunch_rotation: newLunch,
        in_dinner_rotation: newDinner,
      });
      setNewName("");
      setNewTopic("");
      setNewReminders(DEFAULT_REMINDERS);
      setNewCustom({ day_offset: 0, time: "19:00" });
      setNewLunch(true);
      setNewDinner(true);
      setShowAddForm(false);
      await onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.createUserError);
    } finally {
      setAdding(false);
    }
  }

  async function handleDownloadBackup() {
    setBackupBusy(true);
    setBackupStatus(null);
    try {
      const data = await api.exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const a = document.createElement("a");
      a.href = url;
      a.download = `home-tools-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupStatus({ ok: true, text: t.backupExportSuccess });
    } catch (err) {
      setBackupStatus({
        ok: false,
        text: err instanceof Error ? err.message : t.backupError,
      });
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleSelectRestoreFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBackupStatus(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !Array.isArray(parsed.users) ||
        !Array.isArray(parsed.laundry_requests) ||
        !Array.isArray(parsed.dish_logs)
      ) {
        setBackupStatus({ ok: false, text: t.backupInvalidFile });
        return;
      }
      setPendingRestorePayload({
        data: parsed,
        users: parsed.users.length,
        laundry: parsed.laundry_requests.length,
        dishes: parsed.dish_logs.length,
      });
    } catch {
      setBackupStatus({ ok: false, text: t.backupInvalidFile });
    }
  }

  async function handleConfirmRestore() {
    if (!pendingRestorePayload) return;
    setBackupBusy(true);
    setBackupStatus(null);
    try {
      const res = await api.restoreBackup(pendingRestorePayload.data);
      setPendingRestorePayload(null);
      await onRefreshUsers();
      setBackupStatus({
        ok: true,
        text: t.backupRestoreSuccess(
          res.counts.users ?? 0,
          res.counts.laundry_requests ?? 0,
          res.counts.dish_logs ?? 0
        ),
      });
    } catch (err) {
      setBackupStatus({
        ok: false,
        text: err instanceof Error ? err.message : t.backupError,
      });
    } finally {
      setBackupBusy(false);
    }
  }

  function renderReminderPicker(
    selected: NotifyReminderSlot[],
    onChange: (next: NotifyReminderSlot[]) => void,
    customInput: CustomReminderInput,
    onCustomChange: (next: CustomReminderInput) => void
  ) {
    const presetKeys = new Set(PRESET_REMINDERS.map(reminderKey));
    const customSelected = selected.filter((r) => !presetKeys.has(reminderKey(r)));

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="text-xs font-semibold text-slate-400">{t.laundryReminderHours}</label>
          <span className="text-xs font-semibold text-blue-400">
            {t.reminderCountSummary(selected.length)}
          </span>
        </div>

        {/* 1-Tap Preset Chips (Before Day + On Washing Day + Follow-ups) */}
        <div className="flex flex-wrap gap-2">
          {PRESET_REMINDERS.map((preset) => {
            const key = reminderKey(preset);
            const active = selected.some((r) => reminderKey(r) === key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChange(toggleReminder(selected, preset))}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition active:scale-95 inline-flex items-center gap-1.5 ${
                  active
                    ? "border-blue-400 bg-blue-600 text-white shadow-sm"
                    : "border-[#262d3a] bg-[#12161c] text-slate-400 hover:text-slate-200 hover:border-[#364154]"
                }`}
              >
                {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                {formatReminderLabel(preset)}
              </button>
            );
          })}

          {/* Any Custom Reminders Added */}
          {customSelected.map((r) => {
            const key = reminderKey(r);
            return (
              <button
                key={`custom-${key}`}
                type="button"
                onClick={() => onChange(toggleReminder(selected, r))}
                className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border border-blue-400 bg-blue-600 text-white transition active:scale-95 inline-flex items-center gap-1.5"
              >
                {formatReminderLabel(r)}
                <X className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>

        {/* Custom Day + Time Adder */}
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={customInput.day_offset}
            onChange={(e) =>
              onCustomChange({ ...customInput, day_offset: Number(e.target.value) })
            }
            className="min-h-[38px] rounded-xl border border-[#2d3545] bg-[#11141a] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value={0}>{t.reminderDaySame}</option>
            <option value={-1}>{t.reminderDayBefore1}</option>
            <option value={-2}>{t.reminderDayBeforeN(2)}</option>
          </select>

          <input
            type="time"
            value={customInput.time}
            onChange={(e) => onCustomChange({ ...customInput, time: e.target.value })}
            className="min-h-[38px] rounded-xl border border-[#2d3545] bg-[#11141a] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <button
            type="button"
            disabled={!customInput.time}
            onClick={() => {
              if (!customInput.time) return;
              onChange(
                sortReminders([
                  ...selected,
                  { day_offset: customInput.day_offset, time: customInput.time },
                ])
              );
            }}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#2d3545] bg-[#1b202a] hover:bg-[#242b38] text-xs font-semibold text-slate-200 disabled:opacity-40 transition"
          >
            + {t.addCustomHourBtn}
          </button>
        </div>

        <p className="text-[11px] text-slate-500">{t.reminderFollowupHint}</p>
      </div>
    );
  }

  const languageOptions: { value: Language; label: string }[] = [
    { value: "zh-Hant", label: t.langZhHant },
    { value: "en", label: t.langEn },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {error && (
        <div className="rounded-xl bg-red-950/60 border border-red-800/70 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Family Members Section (Primary) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-400" />
            <h2 className="text-base font-bold text-slate-100">{t.familyMembersTitle}</h2>
            <span className="px-2 py-0.5 rounded-full bg-[#1d222c] border border-[#2b3344] text-xs font-semibold text-slate-400">
              {users.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition active:scale-[0.98] ${
              showAddForm
                ? "border border-[#2d3545] bg-[#1a202a] text-slate-300 hover:bg-[#232b38]"
                : "bg-blue-600 text-white hover:bg-blue-500"
            }`}
          >
            {showAddForm ? (
              <>
                <X className="w-4 h-4" />
                {t.cancelBtn}
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                {t.addMemberSubmit}
              </>
            )}
          </button>
        </div>

        {/* Collapsible Add Family Member Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddUser}
            className="bg-[#161a21] rounded-2xl border border-blue-500/40 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-bold text-slate-100">{t.addFamilyMemberTitle}</h3>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            </div>

            {renderReminderPicker(newReminders, setNewReminders, newCustom, setNewCustom)}

            <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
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
        )}

        {/* Collapsible Member Settings Cards */}
        <div className="space-y-2.5">
          {users.map((u) => {
            const d = drafts[u.id];
            if (!d) return null;
            const testRes = testResults[u.id];
            const customVal = customInputs[u.id] ?? { day_offset: 0, time: "19:00" };
            const isExpanded = expandedUserId === u.id;
            const dirty = isDraftDirty(u, d);
            const showColors = colorPickerUserId === u.id;

            return (
              <div
                key={u.id}
                className={`bg-[#161a21] rounded-2xl border transition ${
                  dirty
                    ? "border-amber-500/60"
                    : isExpanded
                      ? "border-[#364154]"
                      : "border-[#262d3a]"
                }`}
              >
                {/* Compact Summary Header (Tap to Expand / Collapse) */}
                <button
                  type="button"
                  onClick={() => {
                    setExpandedUserId((prev) => (prev === u.id ? null : u.id));
                    if (isExpanded) setColorPickerUserId(null);
                  }}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[#1a202a]/60 rounded-2xl transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-full text-white text-sm font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: d.avatar_color }}
                    >
                      {d.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm sm:text-base font-bold text-slate-100 truncate">
                          {d.name}
                        </span>
                        {dirty && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-950/90 border border-amber-600/70 text-[10px] font-bold text-amber-300">
                            {t.unsavedBadge}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11px] text-slate-400">
                        <span>{t.reminderCountSummary(d.notify_reminders.length)}</span>
                        {(d.in_lunch_rotation || d.in_dinner_rotation) && (
                          <>
                            <span className="text-slate-600">·</span>
                            <span>
                              {[
                                d.in_lunch_rotation ? t.lunchShort : null,
                                d.in_dinner_rotation ? t.dinnerShort : null,
                              ]
                                .filter(Boolean)
                                .join(" / ")}
                            </span>
                          </>
                        )}
                        {d.ntfy_topic.trim() && (
                          <>
                            <span className="text-slate-600">·</span>
                            <span className="text-emerald-400 inline-flex items-center gap-0.5">
                              <Bell className="w-3 h-3" />
                              {t.ntfyConfigured}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-slate-400 shrink-0">
                    {isExpanded ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </div>
                </button>

                {/* Expanded Member Editor */}
                {isExpanded && (
                  <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-2 border-t border-[#222834] space-y-4">
                    {/* Avatar Color Picker Toggle */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setColorPickerUserId((prev) => (prev === u.id ? null : u.id))
                          }
                          className="inline-flex items-center gap-2 rounded-xl border border-[#2d3545] bg-[#12161c] hover:bg-[#1b212c] px-3 py-1.5 text-xs font-semibold text-slate-200 transition"
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0"
                            style={{ backgroundColor: d.avatar_color }}
                          />
                          <Palette className="w-3.5 h-3.5 text-slate-400" />
                          <span>{t.changeColorBtn}</span>
                        </button>
                      </div>

                      {showColors && (
                        <div className="flex items-center gap-2.5 flex-wrap rounded-xl bg-[#12161c] border border-[#252c38] p-3">
                          {COLOR_SWATCHES.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => updateDraft(u.id, { avatar_color: c })}
                              className={`w-7 h-7 rounded-full transition ${
                                d.avatar_color === c
                                  ? "ring-2 ring-offset-2 ring-offset-[#12161c] ring-slate-200 scale-110"
                                  : "hover:scale-105"
                              }`}
                              style={{ backgroundColor: c }}
                              aria-label={`Select color ${c}`}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                    </div>

                    {/* Before / On Washing Day Reminder Picker */}
                    {renderReminderPicker(
                      d.notify_reminders,
                      (next) => updateDraft(u.id, { notify_reminders: next }),
                      customVal,
                      (val) => setCustomInputs((prev) => ({ ...prev, [u.id]: val }))
                    )}

                    {/* Dish rotation toggles */}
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

                    {/* Footer: Delete on left, Save on right */}
                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#222834]">
                      <button
                        type="button"
                        onClick={() => setPendingDeleteUser(u)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#2b3344] text-xs font-semibold text-slate-400 hover:text-red-400 hover:border-red-800/70 hover:bg-red-950/40 transition"
                        title={t.deleteMemberTitle}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t.deleteMemberTitle}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingId === u.id}
                        onClick={() => handleSaveUser(u.id)}
                        className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold active:scale-[0.98] disabled:opacity-50 transition ${
                          savedId === u.id
                            ? "bg-emerald-600 text-white"
                            : dirty
                              ? "bg-blue-600 hover:bg-blue-500 text-white ring-2 ring-blue-400/40"
                              : "bg-[#1d2330] hover:bg-[#252d3d] text-slate-300 border border-[#2d3545]"
                        }`}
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
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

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

      {/* System / ntfy Info Banner (at bottom, shown when global Debug Mode is enabled) */}
      {debugMode && (
        <div className="bg-[#161a21] rounded-2xl border border-amber-700/50 p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-3">
            <Bell className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-bold text-amber-300">{t.ntfyInfoTitle}</h2>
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
      )}

      {/* Backup & Restore (shown when global Debug Mode is enabled) */}
      {debugMode && (
        <div className="bg-[#161a21] rounded-2xl border border-amber-700/50 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-bold text-amber-300">{t.backupTitle}</h2>
          </div>
          <p className="text-xs text-slate-400">{t.backupDesc}</p>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => void handleDownloadBackup()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-bold text-white active:scale-[0.98] disabled:opacity-50 transition"
            >
              <Download className="w-4 h-4" />
              {backupBusy ? t.downloadingBackupBtn : t.downloadBackupBtn}
            </button>

            <input
              ref={restoreInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleSelectRestoreFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => restoreInputRef.current?.click()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-amber-600/70 bg-amber-950/40 hover:bg-amber-950/70 px-4 py-2 text-xs font-bold text-amber-200 active:scale-[0.98] disabled:opacity-50 transition"
            >
              <Upload className="w-4 h-4" />
              {t.restoreBackupBtn}
            </button>
          </div>

          {backupStatus && (
            <div
              className={`rounded-xl px-3 py-2 text-xs ${
                backupStatus.ok
                  ? "bg-emerald-950/60 text-emerald-300 border border-emerald-700/60"
                  : "bg-red-950/60 text-red-300 border border-red-800/70"
              }`}
            >
              {backupStatus.text}
            </div>
          )}
        </div>
      )}

      {/* Restore Backup Confirmation Modal */}
      {pendingRestorePayload && (
        <ConfirmModal
          title={t.restoreModalTitle}
          message={t.restoreModalConfirm(
            pendingRestorePayload.users,
            pendingRestorePayload.laundry,
            pendingRestorePayload.dishes
          )}
          cancelLabel={t.cancelBtn}
          confirmLabel={backupBusy ? t.restoringBackupBtn : t.confirmRestoreBtn}
          busy={backupBusy}
          tone="warning"
          onCancel={() => setPendingRestorePayload(null)}
          onConfirm={() => void handleConfirmRestore()}
        />
      )}

      {/* Delete Confirmation Modal */}
      {pendingDeleteUser && (
        <ConfirmModal
          title={t.deleteMemberTitle}
          message={t.deleteMemberConfirm(pendingDeleteUser.name)}
          cancelLabel={t.cancelBtn}
          confirmLabel={deleting ? t.deletingBtn : t.confirmDeleteBtn}
          busy={deleting}
          tone="danger"
          onCancel={() => setPendingDeleteUser(null)}
          onConfirm={() => void handleConfirmDeleteUser()}
        />
      )}
    </div>
  );
}
