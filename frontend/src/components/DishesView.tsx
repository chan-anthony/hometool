import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Moon, Plus, Sun, Trash2, Trophy, Utensils } from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { DishLog, DishMealStatus, DishOverviewResponse, MealType, User } from "../types";

interface DishesViewProps {
  users: User[];
}

function formatToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function DishesView({ users }: DishesViewProps) {
  const { t } = useI18n();
  const [overview, setOverview] = useState<DishOverviewResponse | null>(null);
  const [logs, setLogs] = useState<DishLog[]>([]);
  const [filterMeal, setFilterMeal] = useState<"all" | MealType>("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual log form
  const [logUserId, setLogUserId] = useState<number>(users[0]?.id ?? 0);
  const [logDate, setLogDate] = useState<string>(formatToday());
  const [logMeal, setLogMeal] = useState<MealType>("dinner");
  const [logNote, setLogNote] = useState<string>("");

  useEffect(() => {
    if (users.length > 0 && !users.some((u) => u.id === logUserId)) {
      setLogUserId(users[0].id);
    }
  }, [users, logUserId]);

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
      setError(err instanceof Error ? err.message : t.loadDishesError);
    } finally {
      setLoading(false);
    }
  }, [filterMeal, t.loadDishesError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function quickLogToday(userId: number, mealType: MealType) {
    setBusy(true);
    setError(null);
    try {
      const targetDate = overview?.today ?? formatToday();
      await api.logDishWash({
        user_id: userId,
        wash_date: targetDate,
        meal_type: mealType,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.logDishError);
    } finally {
      setBusy(false);
    }
  }

  async function handleManualLog(e: FormEvent) {
    e.preventDefault();
    if (!logUserId) return;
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
      setError(err instanceof Error ? err.message : t.logDishError);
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
      setError(err instanceof Error ? err.message : t.deleteLogError);
    } finally {
      setBusy(false);
    }
  }

  function renderMealCard(status: DishMealStatus) {
    const isLunch = status.meal_type === "lunch";
    const mealName = isLunch ? t.lunch : t.dinner;
    const accentBg = isLunch
      ? "from-amber-700/90 to-orange-700/80"
      : "from-indigo-700/90 to-blue-700/80";
    const badgeBg = isLunch
      ? "bg-amber-950/80 text-amber-300 border border-amber-700/60"
      : "bg-indigo-950/80 text-indigo-300 border border-indigo-700/60";

    const todayLoggedIds = new Set(status.today_logged_by.map((u) => u.id));
    const userGridCols = users.length === 1 ? "grid-cols-1" : "grid-cols-2";

    return (
      <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] overflow-hidden flex flex-col">
        {/* Header / Next Dishwasher Hero */}
        <div className={`bg-gradient-to-r ${accentBg} p-4 sm:p-5 text-white`}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              {isLunch ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              <h2 className="text-lg font-bold">{isLunch ? t.lunchDishes : t.dinnerDishes}</h2>
            </div>
            {status.today_logged_by.length > 0 && (
              <span className="text-xs bg-black/30 rounded-full px-2.5 py-1 font-medium">
                {t.todayLogged} {status.today_logged_by.map((u) => u.name).join(", ")}
              </span>
            )}
          </div>

          {status.next_dishwasher ? (
            <div className="flex items-center justify-between gap-3 bg-black/20 backdrop-blur-sm rounded-xl p-3.5 border border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-12 h-12 rounded-full text-white font-bold text-lg flex items-center justify-center border-2 border-white/60 shrink-0"
                  style={{ backgroundColor: status.next_dishwasher.user.avatar_color }}
                >
                  {status.next_dishwasher.user.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-white/75 font-semibold">
                    {t.nextDishwasher}
                  </p>
                  <p className="text-xl font-extrabold truncate">
                    {status.next_dishwasher.user.name}
                  </p>
                  <p className="text-xs text-white/85">
                    {t.countLabel(status.next_dishwasher.effective_count)}
                    {status.next_dishwasher.last_washed_date
                      ? ` · ${t.lastLabel(status.next_dishwasher.last_washed_date)}`
                      : ` · ${t.neverWashed}`}
                  </p>
                </div>
              </div>
              <Trophy className="w-7 h-7 text-white/70 shrink-0" />
            </div>
          ) : (
            <div className="rounded-xl bg-black/20 p-3.5 text-sm text-white/90">
              {t.noActiveMembers(mealName)}
            </div>
          )}

          {/* Big 1-Tap User Buttons for Today's Meal */}
          {users.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-semibold text-white/85 mb-2">
                {t.quickTapWhoWashed(mealName)}
              </p>
              <div className={`grid ${userGridCols} gap-2`}>
                {users.map((u) => {
                  const loggedToday = todayLoggedIds.has(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={busy}
                      onClick={() => quickLogToday(u.id, status.meal_type)}
                      className={`min-h-[54px] px-3 py-2.5 rounded-xl text-left flex items-center gap-2.5 active:scale-[0.97] disabled:opacity-50 transition border ${
                        loggedToday
                          ? "bg-emerald-950/70 border-emerald-400/70 text-white"
                          : "bg-black/30 hover:bg-black/45 border-white/20 text-white"
                      }`}
                    >
                      <span
                        className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 ring-2 ring-white/30"
                        style={{ backgroundColor: u.avatar_color }}
                      >
                        {u.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate leading-tight">{u.name}</p>
                        <p className="text-[11px] text-white/75 truncate">{t.tapToLog}</p>
                      </div>
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          loggedToday ? "text-emerald-300" : "text-white/50"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Leaderboard */}
        <div className="p-4 flex-1">
          <div className="flex items-center justify-between mb-2.5 gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {t.rotationStandings}
            </h3>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${badgeBg}`}>
              {t.activeCount(status.leaderboard.length)}
            </span>
          </div>

          {status.leaderboard.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">{t.noParticipants}</p>
          ) : (
            <div className="space-y-2">
              {status.leaderboard.map((m) => (
                <div
                  key={m.user.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                    m.is_next
                      ? "border-blue-500/50 bg-blue-950/30"
                      : "border-[#252c38] bg-[#12161c]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-bold text-slate-500 w-5">#{m.rank}</span>
                    <span
                      className="w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: m.user.avatar_color }}
                    >
                      {m.user.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-100 truncate">
                        {m.user.name}
                        {m.is_next && (
                          <span className="ml-2 text-[10px] uppercase tracking-wide bg-blue-600 text-white px-1.5 py-0.5 rounded">
                            {t.nextBadge}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-400">
                        {m.last_washed_date
                          ? t.lastMealWash(mealName, m.last_washed_date, m.days_since_last_wash)
                          : t.neverWashedMeal(mealName)}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-base font-bold text-slate-100 tabular-nums">
                      {m.effective_count}
                    </p>
                    {m.count_offset > 0 ? (
                      <p className="text-[10px] text-slate-500">
                        {t.adjLabel(m.actual_count, m.count_offset)}
                      </p>
                    ) : (
                      <p className="text-[10px] text-slate-500">{t.washesUnit}</p>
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
    <div className="space-y-4 sm:space-y-6">
      {error && (
        <div className="rounded-xl bg-red-950/60 border border-red-800/70 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Separate Lunch & Dinner Cards */}
      {overview ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {renderMealCard(overview.lunch)}
          {renderMealCard(overview.dinner)}
        </div>
      ) : (
        <div className="text-center py-10 text-sm text-slate-500">
          {loading ? t.loadingDishes : t.noDataAvailable}
        </div>
      )}

      {/* Manual Log Form & Recent History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <form
          onSubmit={handleManualLog}
          className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Utensils className="w-4 h-4 text-blue-400" />
            <h3 className="text-base font-bold text-slate-100">{t.logDishWashTitle}</h3>
          </div>
          <p className="text-xs text-slate-400">{t.logDishWashDesc}</p>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              {t.whoWashed}
            </label>
            <select
              value={logUserId}
              onChange={(e) => setLogUserId(Number(e.target.value))}
              className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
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
              <label className="block text-xs font-semibold text-slate-400 mb-1">
                {t.dateLabel}
              </label>
              <input
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                required
                className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">
                {t.mealLabel}
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#11141a] border border-[#2d3545]">
                <button
                  type="button"
                  onClick={() => setLogMeal("lunch")}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    logMeal === "lunch"
                      ? "bg-amber-600/90 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.lunch}
                </button>
                <button
                  type="button"
                  onClick={() => setLogMeal("dinner")}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    logMeal === "dinner"
                      ? "bg-indigo-600/90 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.dinner}
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              {t.noteOptional}
            </label>
            <input
              type="text"
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder={t.notePlaceholder}
              className="w-full rounded-xl border border-[#2d3545] bg-[#11141a] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={busy || users.length === 0}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-500 active:scale-[0.98] disabled:opacity-50 transition"
          >
            <Plus className="w-4 h-4" />
            {t.saveDishWash}
          </button>
        </form>

        {/* Recent History */}
        <div className="lg:col-span-2 bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <h3 className="text-base font-bold text-slate-100">{t.recentDishHistory}</h3>
            <div className="inline-flex rounded-xl bg-[#11141a] border border-[#262d3a] p-1 text-xs font-semibold">
              {(["all", "lunch", "dinner"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterMeal(tab)}
                  className={`px-3 py-1.5 rounded-lg transition ${
                    filterMeal === tab
                      ? "bg-[#232936] text-slate-100 shadow-sm"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                >
                  {tab === "all" ? t.all : tab === "lunch" ? t.lunch : t.dinner}
                </button>
              ))}
            </div>
          </div>

          {logs.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">{t.noDishLogs}</p>
          ) : (
            <div className="divide-y divide-[#222834] max-h-96 overflow-y-auto">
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
                        <span className="font-semibold text-slate-100">{log.user.name}</span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            log.meal_type === "lunch"
                              ? "bg-amber-950/80 text-amber-300 border border-amber-700/60"
                              : "bg-indigo-950/80 text-indigo-300 border border-indigo-700/60"
                          }`}
                        >
                          {log.meal_type === "lunch" ? t.lunch : t.dinner}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        {log.wash_date}
                        {log.note ? ` · ${log.note}` : ""}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteLog(log.id)}
                    className="p-2 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-950/50 transition"
                    title={t.deleteLogTitle}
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
