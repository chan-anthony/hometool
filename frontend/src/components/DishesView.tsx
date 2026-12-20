import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Moon,
  Plus,
  Sun,
  Trash2,
  Trophy,
  UserCheck,
  UserMinus,
  Utensils,
} from "lucide-react";
import { api } from "../api/client";
import type { DishLog, DishMealStatus, DishOverviewResponse, MealType, User } from "../types";

interface DishesViewProps {
  currentUser: User;
  users: User[];
  onRefreshUsers: () => Promise<void>;
}

function formatToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function DishesView({ currentUser, users, onRefreshUsers }: DishesViewProps) {
  const [overview, setOverview] = useState<DishOverviewResponse | null>(null);
  const [logs, setLogs] = useState<DishLog[]>([]);
  const [filterMeal, setFilterMeal] = useState<"all" | MealType>("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual log form
  const [logUserId, setLogUserId] = useState<number>(currentUser.id);
  const [logDate, setLogDate] = useState<string>(formatToday());
  const [logMeal, setLogMeal] = useState<MealType>("dinner");
  const [logNote, setLogNote] = useState<string>("");

  useEffect(() => {
    setLogUserId(currentUser.id);
  }, [currentUser.id]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, lg] = await Promise.all([
        api.getDishOverview(),
        api.getDishLogs(filterMeal === "all" ? undefined : filterMeal, 50),
      ]);
      setOverview(ov);
      setLogs(lg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dishwashing data");
    } finally {
      setLoading(false);
    }
  }, [filterMeal]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function quickLogToday(mealType: MealType) {
    setBusy(true);
    setError(null);
    try {
      const targetDate = overview?.today ?? formatToday();
      await api.logDishWash({
        user_id: currentUser.id,
        wash_date: targetDate,
        meal_type: mealType,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log wash");
    } finally {
      setBusy(false);
    }
  }

  async function handleManualLog(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.logDishWash({
        user_id: logUserId,
        wash_date: logDate,
        meal_type: logMeal,
        note: logNote.trim() || undefined,
      });
      setLogNote("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log dish wash");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteLog(logId: number) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteDishLog(logId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete log");
    } finally {
      setBusy(false);
    }
  }

  async function toggleMyRotation(mealType: MealType) {
    setBusy(true);
    setError(null);
    try {
      const payload =
        mealType === "lunch"
          ? { in_lunch_rotation: !currentUser.in_lunch_rotation }
          : { in_dinner_rotation: !currentUser.in_dinner_rotation };
      await api.updateUser(currentUser.id, payload);
      await onRefreshUsers();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update rotation status");
    } finally {
      setBusy(false);
    }
  }

  function renderMealCard(status: DishMealStatus) {
    const isLunch = status.meal_type === "lunch";
    const inRotation = isLunch ? currentUser.in_lunch_rotation : currentUser.in_dinner_rotation;
    const accentBg = isLunch ? "from-amber-500 to-orange-500" : "from-indigo-600 to-blue-600";
    const badgeBg = isLunch
      ? "bg-amber-100 text-amber-800"
      : "bg-indigo-100 text-indigo-800";

    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        {/* Header / Next Dishwasher Hero */}
        <div className={`bg-gradient-to-r ${accentBg} p-5 text-white`}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              {isLunch ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              <h2 className="text-lg font-bold capitalize">{status.meal_type} Dishes</h2>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => toggleMyRotation(status.meal_type)}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/20 hover:bg-white/30 px-3 py-1 text-xs font-semibold transition"
              title="Toggle your participation in this meal's rotation"
            >
              {inRotation ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  In Roll
                </>
              ) : (
                <>
                  <UserMinus className="w-3.5 h-3.5" />
                  Paused (Join)
                </>
              )}
            </button>
          </div>

          {status.next_dishwasher ? (
            <div className="flex items-center justify-between gap-3 bg-white/15 backdrop-blur-sm rounded-xl p-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-12 h-12 rounded-full text-white font-bold text-lg flex items-center justify-center border-2 border-white/70 shrink-0"
                  style={{ backgroundColor: status.next_dishwasher.user.avatar_color }}
                >
                  {status.next_dishwasher.user.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-white/80 font-semibold">
                    Next Dishwasher
                  </p>
                  <p className="text-xl font-extrabold truncate">
                    {status.next_dishwasher.user.name}
                  </p>
                  <p className="text-xs text-white/85">
                    Count: {status.next_dishwasher.effective_count}
                    {status.next_dishwasher.last_washed_date
                      ? ` · Last: ${status.next_dishwasher.last_washed_date}`
                      : " · Never washed"}
                  </p>
                </div>
              </div>
              <Trophy className="w-7 h-7 text-white/70 shrink-0" />
            </div>
          ) : (
            <div className="rounded-xl bg-white/15 p-3.5 text-sm text-white/90">
              No active members in {status.meal_type} rotation yet. Tap &ldquo;Paused (Join)&rdquo; to join!
            </div>
          )}

          {/* Quick 1-Tap Log Button */}
          <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              disabled={busy}
              onClick={() => quickLogToday(status.meal_type)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-slate-900 hover:bg-slate-100 px-3.5 py-2 text-xs font-bold shadow-sm disabled:opacity-50 transition"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              I Washed Today&apos;s {isLunch ? "Lunch" : "Dinner"}
            </button>

            {status.today_logged_by.length > 0 && (
              <span className="text-xs bg-black/20 rounded-full px-2.5 py-1">
                Today logged: {status.today_logged_by.map((u) => u.name).join(", ")}
              </span>
            )}
          </div>
        </div>

        {/* Leaderboard */}
        <div className="p-4 flex-1">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Rotation Standings (Lowest Count → Longest Idle)
            </h3>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${badgeBg}`}>
              {status.leaderboard.length} active
            </span>
          </div>

          {status.leaderboard.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">No participants yet.</p>
          ) : (
            <div className="space-y-2">
              {status.leaderboard.map((m) => (
                <div
                  key={m.user.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                    m.is_next
                      ? "border-blue-300 bg-blue-50/50"
                      : "border-slate-100 bg-slate-50/50"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-bold text-slate-400 w-5">#{m.rank}</span>
                    <span
                      className="w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: m.user.avatar_color }}
                    >
                      {m.user.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {m.user.name}
                        {m.is_next && (
                          <span className="ml-2 text-[10px] uppercase tracking-wide bg-blue-600 text-white px-1.5 py-0.5 rounded">
                            Next
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {m.last_washed_date
                          ? `Last ${status.meal_type}: ${m.last_washed_date} (${m.days_since_last_wash}d ago)`
                          : `Never washed ${status.meal_type}`}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-base font-bold text-slate-900">{m.effective_count}</p>
                    {m.count_offset > 0 ? (
                      <p className="text-[10px] text-slate-400">
                        {m.actual_count} + {m.count_offset} adj
                      </p>
                    ) : (
                      <p className="text-[10px] text-slate-400">washes</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Separate Lunch & Dinner Cards */}
      {overview ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {renderMealCard(overview.lunch)}
          {renderMealCard(overview.dinner)}
        </div>
      ) : (
        <div className="text-center py-10 text-sm text-slate-400">
          {loading ? "Loading dishwashing rotation..." : "No data available."}
        </div>
      )}

      {/* Manual Log Form & Recent History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleManualLog}
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Utensils className="w-4 h-4 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">Log a Dish Wash</h3>
          </div>
          <p className="text-xs text-slate-500">
            Mark any date as Lunch or Dinner for yourself or another family member.
          </p>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Who washed?</label>
            <select
              value={logUserId}
              onChange={(e) => setLogUserId(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
              <input
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Meal</label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => setLogMeal("lunch")}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                    logMeal === "lunch"
                      ? "bg-white text-amber-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Lunch
                </button>
                <button
                  type="button"
                  onClick={() => setLogMeal("dinner")}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                    logMeal === "dinner"
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Dinner
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Note (optional)
            </label>
            <input
              type="text"
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder="e.g. Big family dinner"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={busy || users.length === 0}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition"
          >
            <Plus className="w-4 h-4" />
            Save Dish Wash
          </button>
        </form>

        {/* Recent History */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <h3 className="text-base font-bold text-slate-900">Recent Dishwashing History</h3>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(["all", "lunch", "dinner"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterMeal(tab)}
                  className={`px-3 py-1 rounded-lg capitalize transition ${
                    filterMeal === tab
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {logs.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No dish wash logs yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: log.user.avatar_color }}
                    >
                      {log.user.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900">{log.user.name}</span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full capitalize ${
                            log.meal_type === "lunch"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-indigo-100 text-indigo-800"
                          }`}
                        >
                          {log.meal_type}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {log.wash_date}
                        {log.note ? ` · ${log.note}` : ""}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteLog(log.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                    title="Delete log"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
