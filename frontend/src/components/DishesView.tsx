import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bug,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Moon,
  RotateCcw,
  Sun,
  Utensils,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { DishLog, DishMealStatus, DishOverviewResponse, MealType, User } from "../types";

interface DishesViewProps {
  users: User[];
  serverToday: string;
  debugMode: boolean;
}

interface ToastState {
  message: string;
  undoLogId?: number;
  undoMeta?: { date: string; meal: string };
}

function formatYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function parseYMD(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function getMonthBounds(year: number, monthIndex: number): { start: string; end: string } {
  const start = new Date(year, monthIndex, 1);
  const end = new Date(year, monthIndex + 1, 0);
  return { start: formatYMD(start), end: formatYMD(end) };
}

export function DishesView({ users, serverToday, debugMode }: DishesViewProps) {
  const { t, weekdays, locale } = useI18n();
  const [overview, setOverview] = useState<DishOverviewResponse | null>(null);
  const todayStr = overview?.today ?? serverToday;
  const initialToday = parseYMD(serverToday);

  const [monthLogs, setMonthLogs] = useState<DishLog[]>([]);
  const [viewYear, setViewYear] = useState(initialToday.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialToday.getMonth());
  const [selectedDate, setSelectedDate] = useState(serverToday);

  const [showOtherByMeal, setShowOtherByMeal] = useState<Record<MealType, boolean>>({
    lunch: false,
    dinner: false,
  });
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [pendingDeletePastLog, setPendingDeletePastLog] = useState<{
    log: DishLog;
    mealName: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showToast = useCallback((next: ToastState) => {
    setToast(next);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 6000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadData = useCallback(async () => {
    const { start, end } = getMonthBounds(viewYear, viewMonth);
    setLoading(true);
    setError(null);
    try {
      const [ov, logsRes] = await Promise.all([
        api.getDishOverview(),
        api.getDishLogs(undefined, 200, start, end),
      ]);
      setOverview(ov);
      setMonthLogs(logsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadDishesError);
    } finally {
      setLoading(false);
    }
  }, [viewYear, viewMonth, t.loadDishesError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const logsByDate = useMemo(() => {
    const map = new Map<string, { lunch?: DishLog; dinner?: DishLog }>();
    for (const log of monthLogs) {
      const entry = map.get(log.wash_date) ?? {};
      if (log.meal_type === "lunch" && !entry.lunch) {
        entry.lunch = log;
      } else if (log.meal_type === "dinner" && !entry.dinner) {
        entry.dinner = log;
      }
      map.set(log.wash_date, entry);
    }
    return map;
  }, [monthLogs]);

  const lunchUsers = useMemo(() => users.filter((u) => u.in_lunch_rotation), [users]);
  const dinnerUsers = useMemo(() => users.filter((u) => u.in_dinner_rotation), [users]);

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString(locale, {
    month: "long",
    year: "numeric",
  });

  function prevMonth() {
    const nextY = viewMonth === 0 ? viewYear - 1 : viewYear;
    const nextM = viewMonth === 0 ? 11 : viewMonth - 1;
    setViewYear(nextY);
    setViewMonth(nextM);
  }

  function nextMonth() {
    const nextY = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextM = viewMonth === 11 ? 0 : viewMonth + 1;
    setViewYear(nextY);
    setViewMonth(nextM);
  }

  function goToday() {
    const parsed = parseYMD(todayStr);
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
    setSelectedDate(todayStr);
  }

  async function handleLogForDate(
    user: { id: number; name: string },
    targetDate: string,
    mealType: MealType,
    existingLog?: DishLog | null
  ) {
    const mealName = mealType === "lunch" ? t.lunch : t.dinner;
    if (existingLog && existingLog.user.id === user.id && targetDate < todayStr) {
      setPendingDeletePastLog({ log: existingLog, mealName });
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (existingLog && existingLog.user.id === user.id) {
        await api.deleteDishLog(existingLog.id);
        await loadData();
        showToast({ message: t.dishToastUndone(targetDate, mealName) });
      } else {
        const created = await api.logDishWash({
          user_id: user.id,
          wash_date: targetDate,
          meal_type: mealType,
        });
        setShowOtherByMeal((prev) => ({ ...prev, [mealType]: false }));
        await loadData();
        showToast({
          message: t.dishToastLogged(user.name, targetDate, mealName),
          undoLogId: created.id,
          undoMeta: { date: targetDate, meal: mealName },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.logDishError);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeletePastLog() {
    if (!pendingDeletePastLog) return;
    const { log, mealName } = pendingDeletePastLog;
    setBusy(true);
    setError(null);
    try {
      await api.deleteDishLog(log.id);
      setPendingDeletePastLog(null);
      await loadData();
      showToast({ message: t.dishToastUndone(log.wash_date, mealName) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.deleteLogError);
    } finally {
      setBusy(false);
    }
  }

  async function handleUndoLog(logId: number, dateStr: string, mealName: string) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteDishLog(logId);
      await loadData();
      showToast({ message: t.dishToastUndone(dateStr, mealName) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.deleteLogError);
    } finally {
      setBusy(false);
    }
  }

  function renderMealCard(status: DishMealStatus) {
    const isLunch = status.meal_type === "lunch";
    const mealName = isLunch ? t.lunch : t.dinner;
    const mealUsers = isLunch ? lunchUsers : dinnerUsers;
    const targetDate = overview?.today ?? todayStr;

    const headerBg = isLunch
      ? "from-[#22201a] to-[#171b22] border-amber-700/30"
      : "from-[#181e2c] to-[#171b22] border-indigo-700/30";
    const iconColor = isLunch ? "text-amber-300" : "text-indigo-300";
    const heroBoxStyle = isLunch
      ? "bg-amber-950/25 border-amber-700/35"
      : "bg-indigo-950/30 border-indigo-700/35";
    const heroLabelColor = isLunch ? "text-amber-300/90" : "text-indigo-300/90";

    const todayLog = status.today_log;
    const primaryUserId = todayLog?.user.id ?? status.next_dishwasher?.user.id ?? null;
    const otherUsers = primaryUserId
      ? mealUsers.filter((u) => u.id !== primaryUserId)
      : mealUsers;
    const showOthers = showOtherByMeal[status.meal_type];

    return (
      <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] overflow-hidden flex flex-col">
        {/* Calm Dark Header + Hero + Primary 1-Tap Action */}
        <div className={`bg-gradient-to-br ${headerBg} border-b p-4 sm:p-5 space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {isLunch ? (
                <Sun className={`w-5 h-5 ${iconColor}`} />
              ) : (
                <Moon className={`w-5 h-5 ${iconColor}`} />
              )}
              <h2 className="text-lg font-bold text-slate-100">
                {isLunch ? t.lunchDishes : t.dinnerDishes}
              </h2>
            </div>
            {todayLog && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-700/60 rounded-full px-2.5 py-0.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t.washedTodayTitle}
              </span>
            )}
          </div>

          {todayLog ? (
            <div className="rounded-xl bg-emerald-950/40 border border-emerald-700/60 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-12 h-12 rounded-full text-white font-bold text-lg flex items-center justify-center ring-2 ring-emerald-400/50 shrink-0"
                    style={{ backgroundColor: todayLog.user.avatar_color }}
                  >
                    {todayLog.user.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-emerald-400">{t.washedTodayTitle}</p>
                    <p className="text-xl font-extrabold text-white truncate">
                      {todayLog.user.name}
                    </p>
                  </div>
                </div>
                <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUndoLog(todayLog.id, targetDate, mealName)}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-700/70 bg-amber-950/50 px-4 py-2.5 text-sm font-bold text-amber-300 hover:bg-amber-950/80 active:scale-[0.98] disabled:opacity-50 transition"
              >
                <RotateCcw className="w-4 h-4" />
                {t.undoDishToday}
              </button>
            </div>
          ) : status.next_dishwasher ? (
            <div className={`rounded-xl border p-3.5 space-y-3 ${heroBoxStyle}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-12 h-12 rounded-full text-white font-bold text-lg flex items-center justify-center ring-2 ring-white/20 shrink-0"
                    style={{ backgroundColor: status.next_dishwasher.user.avatar_color }}
                  >
                    {status.next_dishwasher.user.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold ${heroLabelColor}`}>{t.nextDishwasher}</p>
                    <p className="text-xl font-extrabold text-white truncate">
                      {status.next_dishwasher.user.name}
                    </p>
                  </div>
                </div>
                <Utensils className={`w-6 h-6 shrink-0 opacity-70 ${iconColor}`} />
              </div>

              {/* Primary 1-Tap Confirm Button Inside Hero Card */}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void handleLogForDate(
                    status.next_dishwasher!.user,
                    targetDate,
                    status.meal_type,
                    todayLog
                  )
                }
                className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-[#121a19] hover:bg-emerald-950/70 border-2 border-emerald-600/70 text-emerald-200 font-bold text-base active:scale-[0.98] disabled:opacity-50 transition flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                {t.markDishWinnerBtn(status.next_dishwasher.user.name)}
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3.5 text-sm text-slate-400">
              {t.noActiveMembers(mealName)}
            </div>
          )}
        </div>

        {/* Collapsible "Someone else washed?" Toggle */}
        {otherUsers.length > 0 && (
          <div className="p-3.5 sm:p-4">
            <button
              type="button"
              onClick={() =>
                setShowOtherByMeal((prev) => ({
                  ...prev,
                  [status.meal_type]: !prev[status.meal_type],
                }))
              }
              className="w-full py-2 px-3 rounded-xl border border-[#262d3a] bg-[#12161c] hover:bg-[#1a202a] text-xs font-semibold text-slate-400 flex items-center justify-between transition"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                {t.someoneElseWashed}
              </span>
              {showOthers ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {showOthers && (
              <div
                className={`grid ${
                  otherUsers.length === 1 ? "grid-cols-1" : "grid-cols-2"
                } gap-2 mt-2.5`}
              >
                {otherUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleLogForDate(u, targetDate, status.meal_type, todayLog)
                    }
                    className="min-h-[48px] px-3 py-2 rounded-xl bg-[#12161c] hover:bg-emerald-950/50 border border-emerald-700/60 text-slate-100 active:scale-[0.97] disabled:opacity-50 transition flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: u.avatar_color }}
                      />
                      <span className="text-sm font-bold truncate">{u.name}</span>
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  const selectedDayLogs = logsByDate.get(selectedDate);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Confirmation Toast */}
      {toast && (
        <div className="rounded-2xl bg-emerald-950/90 border border-emerald-600/60 px-4 py-3 flex items-center justify-between gap-3 text-sm text-emerald-100 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-medium truncate">{toast.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {toast.undoLogId !== undefined && toast.undoMeta && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void handleUndoLog(toast.undoLogId!, toast.undoMeta!.date, toast.undoMeta!.meal)
                }
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-400/50 px-2.5 py-1 text-xs font-bold text-amber-200 hover:bg-amber-500/30 active:scale-95 transition"
              >
                <RotateCcw className="w-3 h-3" />
                {t.undoShort}
              </button>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 text-emerald-300/70 hover:text-emerald-100"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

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

      {/* Phone-Friendly Monthly Dishwashing Calendar (with inline edit per date) */}
      <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] px-2 py-3.5 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap px-1 sm:px-0">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-blue-400" />
            <h3 className="text-base sm:text-lg font-bold text-slate-100">
              {t.dishCalendarTitle} · {monthLabel}
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={prevMonth}
              className="p-2.5 sm:p-2 rounded-xl border border-[#2b3344] bg-[#1a1f28] hover:bg-[#232a36] active:scale-95 text-slate-300 transition"
              aria-label={t.prevMonth}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="px-3.5 py-2 sm:py-1.5 rounded-xl border border-[#2b3344] bg-[#1a1f28] hover:bg-[#232a36] active:scale-95 text-xs font-semibold text-slate-200 transition"
            >
              {t.today}
            </button>
            <button
              type="button"
              onClick={nextMonth}
              className="p-2.5 sm:p-2 rounded-xl border border-[#2b3344] bg-[#1a1f28] hover:bg-[#232a36] active:scale-95 text-slate-300 transition"
              aria-label={t.nextMonth}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Compact Legend */}
        <div className="flex items-center gap-4 text-[11px] text-slate-400 px-1 sm:px-0">
          <span className="inline-flex items-center gap-1.5">
            <Sun className="w-3.5 h-3.5 text-amber-300" />
            {t.lunchShort} = {t.lunch}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Moon className="w-3.5 h-3.5 text-indigo-300" />
            {t.dinnerShort} = {t.dinner}
          </span>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1.5">
          {weekdays.map((wd) => (
            <div
              key={wd}
              className="text-center text-xs font-semibold text-slate-500 uppercase py-1"
            >
              {wd}
            </div>
          ))}
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1.5">
          {Array.from({ length: firstWeekday }).map((_, i) => (
            <div
              key={`empty-${i}`}
              className="min-h-[68px] sm:min-h-[92px] rounded-lg sm:rounded-xl bg-[#12151b]/60"
            />
          ))}
          {Array.from({ length: daysInMonth }).map((_, idx) => {
            const dayNum = idx + 1;
            const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(
              dayNum
            ).padStart(2, "0")}`;
            const dayLogs = logsByDate.get(dateStr);
            const isSelected = dateStr === selectedDate;
            const isToday = dateStr === todayStr;

            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => setSelectedDate(dateStr)}
                className={`min-h-[68px] sm:min-h-[92px] p-1 sm:p-2 rounded-lg sm:rounded-xl border text-left flex flex-col justify-between gap-1 transition active:scale-[0.97] ${
                  isSelected
                    ? "border-slate-200 ring-2 ring-slate-200/25 bg-[#1b2230]"
                    : "border-[#252c38] hover:border-[#364154] bg-[#13171d]"
                }`}
              >
                <span
                  className={`text-[11px] sm:text-xs font-bold w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center ${
                    isToday ? "bg-slate-100 text-slate-950" : "text-slate-300"
                  }`}
                >
                  {dayNum}
                </span>

                {(dayLogs?.lunch || dayLogs?.dinner) && (
                  <div className="w-full space-y-0.5">
                    {dayLogs.lunch && (
                      <div
                        className="w-full rounded px-1 py-0.5 border-l-[3px] bg-amber-950/50 text-[9px] sm:text-[10.5px] leading-[1.15] font-semibold text-amber-100 break-all sm:break-words"
                        style={{ borderLeftColor: dayLogs.lunch.user.avatar_color }}
                      >
                        <span className="text-amber-300 mr-0.5">{t.lunchShort}</span>
                        {dayLogs.lunch.user.name}
                      </div>
                    )}
                    {dayLogs.dinner && (
                      <div
                        className="w-full rounded px-1 py-0.5 border-l-[3px] bg-indigo-950/60 text-[9px] sm:text-[10.5px] leading-[1.15] font-semibold text-indigo-100 break-all sm:break-words"
                        style={{ borderLeftColor: dayLogs.dinner.user.avatar_color }}
                      >
                        <span className="text-indigo-300 mr-0.5">{t.dinnerShort}</span>
                        {dayLogs.dinner.user.name}
                      </div>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Date Inline Editor (1-Tap Add / Switch / Deselect for Lunch & Dinner) */}
        <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3.5 mx-1 sm:mx-0 space-y-3">
          <p className="text-xs font-bold text-slate-200 tabular-nums">{selectedDate}</p>

          {/* Lunch row */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Sun className="w-3.5 h-3.5" />
              <span>{t.lunch}</span>
            </div>
            {lunchUsers.length === 0 ? (
              <p className="text-xs text-slate-500">{t.noParticipants}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {lunchUsers.map((u) => {
                  const active = selectedDayLogs?.lunch?.user.id === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleLogForDate(u, selectedDate, "lunch", selectedDayLogs?.lunch)
                      }
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition active:scale-95 inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        active
                          ? "bg-emerald-950/80 border-emerald-500 text-emerald-100"
                          : "bg-[#161a21] border-[#262d3a] text-slate-300 hover:border-[#364154]"
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: u.avatar_color }}
                      />
                      <span>{u.name}</span>
                      {active && <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dinner row */}
          <div className="space-y-1.5 pt-2 border-t border-[#1e2430]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
              <Moon className="w-3.5 h-3.5" />
              <span>{t.dinner}</span>
            </div>
            {dinnerUsers.length === 0 ? (
              <p className="text-xs text-slate-500">{t.noParticipants}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {dinnerUsers.map((u) => {
                  const active = selectedDayLogs?.dinner?.user.id === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleLogForDate(u, selectedDate, "dinner", selectedDayLogs?.dinner)
                      }
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition active:scale-95 inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        active
                          ? "bg-emerald-950/80 border-emerald-500 text-emerald-100"
                          : "bg-[#161a21] border-[#262d3a] text-slate-300 hover:border-[#364154]"
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: u.avatar_color }}
                      />
                      <span>{u.name}</span>
                      {active && <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dish Calculation Debug Section (shown when global Debug Mode is ON) */}
      {debugMode && overview && (
        <div className="bg-[#161a21] rounded-2xl border border-amber-700/50 overflow-hidden">
          <div className="px-4 py-3 flex items-center gap-2 border-b border-[#222834]">
            <Bug className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-bold text-amber-300">{t.dishDebugTitle}</span>
          </div>

          <div className="p-4 space-y-4 text-xs">
            <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3.5 space-y-1.5 text-slate-400">
              <p className="font-semibold text-slate-200 mb-1">{t.dishDebugRulesTitle}</p>
              <p>{t.dishDebugRule1}</p>
              <p>{t.dishDebugRule2}</p>
              <p>{t.dishDebugRule3}</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {([overview.lunch, overview.dinner] as const).map((mealStatus) => {
                const isLunch = mealStatus.meal_type === "lunch";
                const board = mealStatus.leaderboard;
                const first = board[0] ?? null;
                const second = board[1] ?? null;

                let reasonText = "";
                if (first) {
                  const isCountTie =
                    second !== null && second.effective_count === first.effective_count;
                  if (!isCountTie) {
                    reasonText = t.dishDebugReasonLowest(first.user.name, first.effective_count);
                  } else if (first.last_washed_date === null) {
                    reasonText = t.dishDebugReasonTieNever(first.user.name, first.effective_count);
                  } else {
                    reasonText = t.dishDebugReasonTieOldest(
                      first.user.name,
                      first.effective_count,
                      first.last_washed_date
                    );
                  }
                }

                return (
                  <div
                    key={mealStatus.meal_type}
                    className="rounded-xl bg-[#12161c] border border-[#252c38] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-slate-100">
                        {isLunch ? t.lunchDishes : t.dinnerDishes}
                      </span>
                      {reasonText && (
                        <span className="text-[11px] text-amber-300 font-medium">{reasonText}</span>
                      )}
                    </div>

                    {board.length === 0 ? (
                      <p className="text-slate-500">{t.noParticipants}</p>
                    ) : (
                      <div className="space-y-1.5">
                        {board.map((m) => (
                          <div
                            key={m.user.id}
                            className={`rounded-lg border p-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 ${
                              m.is_next
                                ? "border-blue-500/40 bg-blue-950/25"
                                : "border-[#222834] bg-[#161a21]"
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-400 w-5">
                                #{m.rank}
                              </span>
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: m.user.avatar_color }}
                              />
                              <span className="font-bold text-slate-100">{m.user.name}</span>
                              {m.is_next && (
                                <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-semibold">
                                  {t.dishDebugSelectedBadge}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-400 pl-7 sm:pl-0">
                              <span>
                                {t.dishDebugEffective}:{" "}
                                <strong className="text-slate-100">{m.effective_count}</strong> (
                                {t.dishDebugBreakdown(m.actual_count, m.count_offset)})
                              </span>
                              <span>
                                {t.dishDebugLastWash}:{" "}
                                <strong className="text-slate-200">
                                  {m.last_washed_date
                                    ? `${m.last_washed_date}${
                                        m.days_since_last_wash !== null
                                          ? ` (${t.debugDaysUnit(m.days_since_last_wash)})`
                                          : ""
                                      }`
                                    : t.debugNeverInfinity}
                                </strong>
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* Past Record Delete Warning Modal */}
      {pendingDeletePastLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => !busy && setPendingDeletePastLog(null)}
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
                <h3 className="text-base font-bold text-slate-100">{t.deletePastDishTitle}</h3>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  {t.deletePastDishConfirm(
                    pendingDeletePastLog.log.wash_date,
                    pendingDeletePastLog.mealName,
                    pendingDeletePastLog.log.user.name
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingDeletePastLog(null)}
                className="min-h-[46px] rounded-xl border border-[#2d3546] bg-[#12161c] hover:bg-[#1e2430] text-sm font-semibold text-slate-200 disabled:opacity-50 transition"
              >
                {t.cancelBtn}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmDeletePastLog()}
                className="min-h-[46px] rounded-xl bg-red-600 hover:bg-red-500 text-sm font-bold text-white disabled:opacity-50 active:scale-[0.98] transition"
              >
                {busy ? t.deletingBtn : t.confirmDeleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
