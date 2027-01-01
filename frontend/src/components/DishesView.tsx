import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bug,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Moon,
  RotateCcw,
  Sun,
  Utensils,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { DishLog, DishOverviewResponse, MealType, User } from "../types";
import { addDaysYMD, buildRollingWindow, parseYMD } from "../utils/date";
import { AutoFitText } from "./AutoFitText";
import { ConfirmModal } from "./ConfirmModal";

interface DishesViewProps {
  users: User[];
  serverToday: string;
  debugMode: boolean;
  onOpenSettings: () => void;
}

interface ToastState {
  message: string;
  undoLogId?: number;
  undoMeta?: { date: string; meal: string };
}

export function DishesView({
  users,
  serverToday,
  debugMode,
  onOpenSettings,
}: DishesViewProps) {
  const { t, weekdays, locale } = useI18n();
  const [overview, setOverview] = useState<DishOverviewResponse | null>(null);
  const todayStr = overview?.today ?? serverToday;

  const [windowAnchorDate, setWindowAnchorDate] = useState(serverToday);
  const [selectedDate, setSelectedDate] = useState(serverToday);
  const [windowLogs, setWindowLogs] = useState<DishLog[]>([]);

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

  const { windowStart, windowEnd, windowDates, rangeLabel } = useMemo(
    () => buildRollingWindow(windowAnchorDate, 21, locale),
    [windowAnchorDate, locale]
  );

  const loadOverview = useCallback(async () => {
    try {
      const ov = await api.getDishOverview();
      setOverview(ov);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadDishesError);
    }
  }, [t.loadDishesError]);

  const loadWindowLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const logsRes = await api.getDishLogs(undefined, 200, windowStart, windowEnd);
      setWindowLogs(logsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadDishesError);
    } finally {
      setLoading(false);
    }
  }, [windowStart, windowEnd, t.loadDishesError]);

  const loadData = useCallback(async () => {
    await Promise.all([loadOverview(), loadWindowLogs()]);
  }, [loadOverview, loadWindowLogs]);

  const prevTodayRef = useRef(todayStr);

  useEffect(() => {
    const prevToday = prevTodayRef.current;
    if (todayStr !== prevToday) {
      prevTodayRef.current = todayStr;
      setSelectedDate((curr) => (curr === prevToday ? todayStr : curr));
      setWindowAnchorDate((curr) => (curr === prevToday ? todayStr : curr));
    }
  }, [todayStr]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadWindowLogs();
  }, [loadWindowLogs]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void loadData();
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadData]);

  const logsByDate = useMemo(() => {
    const map = new Map<string, { lunch?: DishLog; dinner?: DishLog }>();
    for (const log of windowLogs) {
      const entry = map.get(log.wash_date) ?? {};
      if (log.meal_type === "lunch" && !entry.lunch) {
        entry.lunch = log;
      } else if (log.meal_type === "dinner" && !entry.dinner) {
        entry.dinner = log;
      }
      map.set(log.wash_date, entry);
    }
    return map;
  }, [windowLogs]);

  const lunchUsers = useMemo(() => users.filter((u) => u.in_lunch_rotation), [users]);
  const dinnerUsers = useMemo(() => users.filter((u) => u.in_dinner_rotation), [users]);

  const calendarWeekdays = useMemo(
    () => [...weekdays.slice(1), weekdays[0]],
    [weekdays]
  );

  function selectDateAndSyncWindow(ymd: string) {
    setSelectedDate(ymd);
    if (ymd < windowStart || ymd > windowEnd) {
      setWindowAnchorDate(ymd);
    }
  }

  function prevWindow() {
    setWindowAnchorDate((prev) => addDaysYMD(prev, -7));
  }

  function nextWindow() {
    setWindowAnchorDate((prev) => addDaysYMD(prev, 7));
  }

  function goToday() {
    setWindowAnchorDate(todayStr);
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

  const selectedDayLogs = logsByDate.get(selectedDate);
  const isSelectedToday = selectedDate === todayStr;

  const lunchNext = overview?.lunch.next_dishwasher ?? null;
  const dinnerNext = overview?.dinner.next_dishwasher ?? null;

  const lunchGap = useMemo(() => {
    const board = overview?.lunch.leaderboard ?? [];
    if (board.length <= 1) return { hasGap: false, behindByUser: new Map<number, number>() };
    const counts = board.map((m) => m.effective_count);
    const maxCount = Math.max(...counts);
    const minCount = Math.min(...counts);
    const behindByUser = new Map<number, number>();
    for (const m of board) {
      behindByUser.set(m.user.id, maxCount - m.effective_count);
    }
    return { hasGap: maxCount > minCount, behindByUser };
  }, [overview?.lunch.leaderboard]);

  const dinnerGap = useMemo(() => {
    const board = overview?.dinner.leaderboard ?? [];
    if (board.length <= 1) return { hasGap: false, behindByUser: new Map<number, number>() };
    const counts = board.map((m) => m.effective_count);
    const maxCount = Math.max(...counts);
    const minCount = Math.min(...counts);
    const behindByUser = new Map<number, number>();
    for (const m of board) {
      behindByUser.set(m.user.id, maxCount - m.effective_count);
    }
    return { hasGap: maxCount > minCount, behindByUser };
  }, [overview?.dinner.leaderboard]);

  const lunchRowStyle = {
    gridTemplateColumns: `repeat(${Math.max(lunchUsers.length, 1)}, minmax(0, 1fr))`,
  };
  const dinnerRowStyle = {
    gridTemplateColumns: `repeat(${Math.max(dinnerUsers.length, 1)}, minmax(0, 1fr))`,
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Action Confirmation Toast (Floating Overlay Layer) */}
      {toast && (
        <div className="fixed top-3 sm:top-[72px] inset-x-0 z-40 px-3 sm:px-4 pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto rounded-2xl bg-emerald-950/95 backdrop-blur border border-emerald-500/60 px-4 py-3 flex items-center justify-between gap-3 text-sm text-emerald-100 shadow-2xl">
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
                    void handleUndoLog(
                      toast.undoLogId!,
                      toast.undoMeta!.date,
                      toast.undoMeta!.meal
                    )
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
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-950/60 border border-red-800/70 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-5">
        {/* Selected Day Actions (Bottom on mobile, Right column on desktop) */}
        <div className="order-2 lg:order-2 space-y-3">
          <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5 space-y-4">
            {/* Compact Selected Date Header */}
            <div className="flex items-center justify-between gap-2">
              <p className="text-base sm:text-lg font-extrabold text-slate-100 tracking-tight truncate">
                {selectedDate}{" "}
                <span className="text-sm font-semibold text-slate-400">
                  ({weekdays[parseYMD(selectedDate).getDay()]})
                </span>
              </p>
              {!isSelectedToday ? (
                <button
                  type="button"
                  onClick={goToday}
                  className="px-2.5 py-1 rounded-lg bg-blue-950/60 hover:bg-blue-900/60 border border-blue-500/40 text-xs font-semibold text-blue-300 active:scale-95 transition shrink-0"
                >
                  {t.today}
                </button>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-amber-950/40 border border-amber-500/30 text-xs font-semibold text-amber-300 shrink-0">
                  {t.today}
                </span>
              )}
            </div>

            {users.length === 0 ? (
              <div className="rounded-xl bg-[#12161c] border border-[#262d3a] p-4 text-center space-y-3">
                <p className="text-sm text-slate-400">{t.noUsersHint}</p>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  {t.goToSettings}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Lunch Section: warm amber theme */}
                <div className="rounded-xl bg-amber-950/45 border border-amber-500/45 border-l-4 border-l-amber-400 p-2.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs font-extrabold text-amber-200">
                      <Sun className="w-3.5 h-3.5 text-amber-300" />
                      {t.lunchDishes}
                    </span>
                    {isSelectedToday && !selectedDayLogs?.lunch && lunchNext && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-[11px] font-bold text-amber-200 truncate">
                        <Utensils className="w-3 h-3 text-amber-300 shrink-0" />
                        {t.dishNextTurn(lunchNext.user.name)}
                      </span>
                    )}
                  </div>

                  {lunchUsers.length === 0 ? (
                    <p className="text-xs text-slate-400 px-1 py-1">
                      {t.noActiveMembers(t.lunch)}
                    </p>
                  ) : (
                    <div className="grid gap-1.5" style={lunchRowStyle}>
                      {lunchUsers.map((u) => {
                        const isWashed = selectedDayLogs?.lunch?.user.id === u.id;
                        const isWaitingForNext =
                          isSelectedToday && !selectedDayLogs?.lunch && Boolean(lunchNext);
                        const isNextUp = isWaitingForNext && lunchNext?.user.id === u.id;
                        const isDimmed = isWaitingForNext && !isNextUp;
                        const behind = lunchGap.behindByUser.get(u.id) ?? 0;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleLogForDate(
                                u,
                                selectedDate,
                                "lunch",
                                selectedDayLogs?.lunch
                              )
                            }
                            style={
                              isWashed
                                ? undefined
                                : { borderBottomColor: u.avatar_color }
                            }
                            className={`relative min-h-[48px] px-1 py-2 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 active:scale-[0.97] disabled:opacity-50 transition min-w-0 ${
                              isWashed
                                ? "bg-emerald-500 border-emerald-200 text-white shadow-md shadow-emerald-950/70"
                                : isNextUp
                                  ? "bg-amber-400/35 hover:bg-amber-400/45 border-amber-300 border-b-[3px] ring-2 ring-amber-400/70 text-white shadow-md shadow-amber-950/70"
                                  : isDimmed
                                    ? "opacity-45 hover:opacity-85 bg-[#1a1611] hover:bg-[#261f16] border-amber-500/20 border-b-[3px] text-amber-100/70"
                                    : "bg-[#261f16] hover:bg-[#33291c] border-amber-500/40 border-b-[3px] text-amber-50"
                            }`}
                          >
                            {isWashed && (
                              <CheckCircle2 className="absolute top-1 right-1 w-3 h-3 text-white" />
                            )}
                            {isNextUp && (
                              <Utensils className="absolute top-1 right-1 w-3 h-3 text-amber-300" />
                            )}
                            <AutoFitText
                              text={u.name}
                              maxPx={15}
                              minPx={8}
                              className="font-bold leading-tight text-center"
                            />
                            {lunchGap.hasGap && (
                              <span
                                className={`text-[10px] leading-none font-bold tabular-nums ${
                                  isWashed
                                    ? "text-emerald-50/90"
                                    : behind > 0
                                      ? "text-amber-300"
                                      : "text-amber-200/45"
                                }`}
                              >
                                {behind > 0 ? t.dishCatchUp(behind) : t.dishCaughtUp}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Dinner Section: cool indigo theme */}
                <div className="rounded-xl bg-indigo-950/50 border border-indigo-500/45 border-l-4 border-l-indigo-400 p-2.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/50 text-xs font-extrabold text-indigo-200">
                      <Moon className="w-3.5 h-3.5 text-indigo-300" />
                      {t.dinnerDishes}
                    </span>
                    {isSelectedToday && !selectedDayLogs?.dinner && dinnerNext && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-400/15 border border-indigo-400/40 text-[11px] font-bold text-indigo-200 truncate">
                        <Utensils className="w-3 h-3 text-indigo-300 shrink-0" />
                        {t.dishNextTurn(dinnerNext.user.name)}
                      </span>
                    )}
                  </div>

                  {dinnerUsers.length === 0 ? (
                    <p className="text-xs text-slate-400 px-1 py-1">
                      {t.noActiveMembers(t.dinner)}
                    </p>
                  ) : (
                    <div className="grid gap-1.5" style={dinnerRowStyle}>
                      {dinnerUsers.map((u) => {
                        const isWashed = selectedDayLogs?.dinner?.user.id === u.id;
                        const isWaitingForNext =
                          isSelectedToday && !selectedDayLogs?.dinner && Boolean(dinnerNext);
                        const isNextUp = isWaitingForNext && dinnerNext?.user.id === u.id;
                        const isDimmed = isWaitingForNext && !isNextUp;
                        const behind = dinnerGap.behindByUser.get(u.id) ?? 0;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleLogForDate(
                                u,
                                selectedDate,
                                "dinner",
                                selectedDayLogs?.dinner
                              )
                            }
                            style={
                              isWashed
                                ? undefined
                                : { borderBottomColor: u.avatar_color }
                            }
                            className={`relative min-h-[48px] px-1 py-2 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 active:scale-[0.97] disabled:opacity-50 transition min-w-0 ${
                              isWashed
                                ? "bg-emerald-500 border-emerald-200 text-white shadow-md shadow-emerald-950/70"
                                : isNextUp
                                  ? "bg-indigo-400/35 hover:bg-indigo-400/45 border-indigo-300 border-b-[3px] ring-2 ring-indigo-400/70 text-white shadow-md shadow-indigo-950/70"
                                  : isDimmed
                                    ? "opacity-45 hover:opacity-85 bg-[#121520] hover:bg-[#1a1f30] border-indigo-500/20 border-b-[3px] text-indigo-100/70"
                                    : "bg-[#161a2b] hover:bg-[#1e243b] border-indigo-500/40 border-b-[3px] text-indigo-50"
                            }`}
                          >
                            {isWashed && (
                              <CheckCircle2 className="absolute top-1 right-1 w-3 h-3 text-white" />
                            )}
                            {isNextUp && (
                              <Utensils className="absolute top-1 right-1 w-3 h-3 text-indigo-300" />
                            )}
                            <AutoFitText
                              text={u.name}
                              maxPx={15}
                              minPx={8}
                              className="font-bold leading-tight text-center"
                            />
                            {dinnerGap.hasGap && (
                              <span
                                className={`text-[10px] leading-none font-bold tabular-nums ${
                                  isWashed
                                    ? "text-emerald-50/90"
                                    : behind > 0
                                      ? "text-indigo-300"
                                      : "text-indigo-200/45"
                                }`}
                              >
                                {behind > 0 ? t.dishCatchUp(behind) : t.dishCaughtUp}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Rolling 3-Week Calendar (Previous 2 Weeks + This Week; Top on mobile, Left 2 columns on desktop) */}
        <div className="order-1 lg:order-1 lg:col-span-2 bg-[#161a21] rounded-2xl border border-[#262d3a] px-2 py-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5 sm:px-0">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarIcon className="w-4 h-4 sm:w-5 sm:h-5 text-blue-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-slate-100 truncate">
                {rangeLabel}
              </h2>
              <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400 ml-2">
                <span className="inline-flex items-center gap-1">
                  <Sun className="w-3 h-3 text-amber-300" />
                  {t.lunchShort}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Moon className="w-3 h-3 text-indigo-300" />
                  {t.dinnerShort}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-2 rounded-sm bg-blue-500 inline-block shadow-sm" />
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 -ml-0.5" />
                  {t.washed}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={prevWindow}
                className="p-1.5 rounded-lg border border-[#2b3344] bg-[#1a1f28] hover:bg-[#232a36] active:scale-95 text-slate-300 transition"
                aria-label={t.prevMonth}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={goToday}
                className="px-2.5 py-1 rounded-lg border border-[#2b3344] bg-[#1a1f28] hover:bg-[#232a36] active:scale-95 text-xs font-semibold text-slate-200 transition"
              >
                {t.today}
              </button>
              <button
                type="button"
                onClick={nextWindow}
                className="p-1.5 rounded-lg border border-[#2b3344] bg-[#1a1f28] hover:bg-[#232a36] active:scale-95 text-slate-300 transition"
                aria-label={t.nextMonth}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Compact Color Legend (mobile only; desktop shows inline in header) */}
          <div className="flex sm:hidden items-center gap-3 text-[10px] text-slate-400 mb-1.5 px-0.5">
            <span className="inline-flex items-center gap-1">
              <Sun className="w-2.5 h-2.5 text-amber-300" />
              {t.lunchShort}={t.lunch}
            </span>
            <span className="inline-flex items-center gap-1">
              <Moon className="w-2.5 h-2.5 text-indigo-300" />
              {t.dinnerShort}={t.dinner}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-2 rounded-sm bg-blue-500 inline-block shadow-sm" />
              {t.washed}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-0.5 sm:gap-1 mb-0.5">
            {calendarWeekdays.map((wd) => (
              <div
                key={wd}
                className="text-center text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase py-0.5"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
            {windowDates.map((dateStr, idx) => {
              const parsed = parseYMD(dateStr);
              const dayNum = parsed.getDate();
              const showMonthPrefix = dayNum === 1 || idx === 0;
              const dayLabel = showMonthPrefix
                ? `${parsed.getMonth() + 1}/${dayNum}`
                : String(dayNum);
              const dayLogs = logsByDate.get(dateStr);
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === todayStr;
              const isPast = dateStr < todayStr;
              const hasAnyLog = Boolean(dayLogs?.lunch || dayLogs?.dinner);
              const isAllActiveMealsDone =
                (lunchUsers.length > 0 || dinnerUsers.length > 0) &&
                (lunchUsers.length === 0 || Boolean(dayLogs?.lunch)) &&
                (dinnerUsers.length === 0 || Boolean(dayLogs?.dinner));

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => selectDateAndSyncWindow(dateStr)}
                  className={`min-h-[42px] sm:min-h-[64px] p-0.5 sm:p-1.5 rounded-md sm:rounded-lg border text-left flex flex-col justify-start gap-0.5 transition active:scale-[0.97] ${
                    isSelected
                      ? "border-slate-100 ring-2 ring-slate-100/30 bg-[#1b2230]"
                      : isToday
                        ? "border-amber-400/80 ring-1 ring-amber-400/30 bg-amber-950/20 hover:border-amber-300"
                        : isPast
                          ? hasAnyLog
                            ? "border-emerald-900/40 bg-[#101419] opacity-55 hover:opacity-80"
                            : "border-[#1c212b] bg-[#101318] opacity-50 hover:opacity-75"
                          : hasAnyLog
                            ? "border-emerald-800/60 bg-emerald-950/25 hover:border-emerald-600/70"
                            : "border-[#252c38] hover:border-[#364154] bg-[#13171d]"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-[10px] sm:text-xs font-bold h-4 sm:h-5 rounded-full flex items-center justify-center leading-none ${
                        showMonthPrefix ? "px-1" : "w-4 sm:w-5"
                      } ${
                        isToday
                          ? "bg-amber-400 text-slate-950 font-extrabold shadow-sm shadow-amber-500/40"
                          : isPast
                            ? "text-slate-500"
                            : showMonthPrefix
                              ? "text-blue-300"
                              : "text-slate-200"
                      }`}
                    >
                      {dayLabel}
                    </span>
                    {isAllActiveMealsDone && (
                      <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400 shrink-0" />
                    )}
                  </div>

                  {hasAnyLog && (
                    <div className="w-full space-y-0.5">
                      {/* Row 1: always Lunch */}
                      {dayLogs?.lunch ? (
                        <div
                          className="w-full min-h-[15px] sm:min-h-[20px] rounded px-1 py-[1px] sm:py-0.5 text-[9.5px] sm:text-[11px] leading-[1.15] font-bold text-white shadow-sm break-all sm:break-words"
                          style={{ backgroundColor: dayLogs.lunch.user.avatar_color }}
                        >
                          <span className="inline-block rounded bg-amber-950/65 text-amber-200 px-0.5 mr-0.5 text-[8.5px] sm:text-[9.5px] font-extrabold">
                            {t.lunchShort}
                          </span>
                          {dayLogs.lunch.user.name}
                        </div>
                      ) : (
                        <div
                          aria-hidden="true"
                          className="w-full min-h-[15px] sm:min-h-[20px] px-1 py-[1px] sm:py-0.5 text-[9.5px] sm:text-[11px] leading-[1.15] select-none"
                        >
                          &nbsp;
                        </div>
                      )}

                      {/* Row 2: always Dinner */}
                      {dayLogs?.dinner && (
                        <div
                          className="w-full min-h-[15px] sm:min-h-[20px] rounded px-1 py-[1px] sm:py-0.5 text-[9.5px] sm:text-[11px] leading-[1.15] font-bold text-white shadow-sm break-all sm:break-words"
                          style={{ backgroundColor: dayLogs.dinner.user.avatar_color }}
                        >
                          <span className="inline-block rounded bg-indigo-950/65 text-indigo-200 px-0.5 mr-0.5 text-[8.5px] sm:text-[9.5px] font-extrabold">
                            {t.dinnerShort}
                          </span>
                          {dayLogs.dinner.user.name}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {loading && (
            <p className="text-xs text-slate-500 mt-3 text-center">{t.refreshingCalendar}</p>
          )}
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
        <ConfirmModal
          title={t.deletePastDishTitle}
          message={t.deletePastDishConfirm(
            pendingDeletePastLog.log.wash_date,
            pendingDeletePastLog.mealName,
            pendingDeletePastLog.log.user.name
          )}
          cancelLabel={t.cancelBtn}
          confirmLabel={busy ? t.deletingBtn : t.confirmDeleteBtn}
          busy={busy}
          tone="danger"
          onCancel={() => setPendingDeletePastLog(null)}
          onConfirm={() => void handleConfirmDeletePastLog()}
        />
      )}
    </div>
  );
}
