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
  RotateCcw,
  Shirt,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { LaundryCalendarResponse, LaundryDay, User } from "../types";
import { addDaysYMD, formatYMD, getMonthBounds, parseYMD } from "../utils/date";
import { ConfirmModal } from "./ConfirmModal";

interface LaundryViewProps {
  users: User[];
  serverToday: string;
  debugMode: boolean;
  onOpenSettings: () => void;
}

interface ToastState {
  message: string;
  undoRequestId?: number;
}

function findEarliestBookableDate(days: LaundryDay[], todayStr: string): string {
  const blocked = new Set<string>();
  for (const d of days) {
    if (d.state === "washed" || (d.state === "scheduled" && d.target_date >= todayStr)) {
      blocked.add(addDaysYMD(d.target_date, -1));
      blocked.add(d.target_date);
      blocked.add(addDaysYMD(d.target_date, 1));
    }
  }
  let candidate = todayStr;
  for (let i = 0; i < 60; i++) {
    if (!blocked.has(candidate)) {
      return candidate;
    }
    candidate = addDaysYMD(candidate, 1);
  }
  return todayStr;
}

export function LaundryView({
  users,
  serverToday,
  debugMode,
  onOpenSettings,
}: LaundryViewProps) {
  const { lang, t, weekdays, locale } = useI18n();
  const todayStr = serverToday;
  const initialToday = parseYMD(todayStr);

  const [viewYear, setViewYear] = useState(initialToday.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialToday.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [earliestDate, setEarliestDate] = useState<string>(todayStr);
  const [todayDay, setTodayDay] = useState<LaundryDay | null>(null);

  const [calendar, setCalendar] = useState<LaundryCalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOtherWashers, setShowOtherWashers] = useState(false);
  const [showTodayWashList, setShowTodayWashList] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingRestWarning, setPendingRestWarning] = useState<{
    user: User;
    adjacentDates: string[];
  } | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const initializedDateRef = useRef(false);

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

  useEffect(() => {
    setShowOtherWashers(false);
    setShowTodayWashList(false);
    setPendingRestWarning(null);
  }, [selectedDate]);

  const loadMonthData = useCallback(async () => {
    const { start, end } = getMonthBounds(viewYear, viewMonth);
    setLoading(true);
    setError(null);
    try {
      // Include 1 extra day on each side so adjacent-day rest checks work on the 1st and last day of the month
      const calRes = await api.getLaundryCalendar(addDaysYMD(start, -1), addDaysYMD(end, 1));
      setCalendar(calRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadLaundryError);
    } finally {
      setLoading(false);
    }
  }, [viewYear, viewMonth, t.loadLaundryError]);

  const refreshEarliestDate = useCallback(async () => {
    try {
      const lookaheadRes = await api.getLaundryCalendar(
        addDaysYMD(todayStr, -1),
        addDaysYMD(todayStr, 45)
      );
      const nextEarliest = findEarliestBookableDate(lookaheadRes.days, todayStr);
      const todayInfo = lookaheadRes.days.find((d) => d.target_date === todayStr) ?? null;
      setEarliestDate(nextEarliest);
      setTodayDay(todayInfo);
      if (!initializedDateRef.current) {
        initializedDateRef.current = true;
        const parsed = parseYMD(nextEarliest);
        setSelectedDate(nextEarliest);
        setViewYear(parsed.getFullYear());
        setViewMonth(parsed.getMonth());
      }
    } catch {
      // ignore lookahead error; main calendar handles error display
    }
  }, [todayStr]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadMonthData(), refreshEarliestDate()]);
  }, [loadMonthData, refreshEarliestDate]);

  useEffect(() => {
    void loadMonthData();
  }, [loadMonthData]);

  useEffect(() => {
    void refreshEarliestDate();
  }, [refreshEarliestDate]);

  const dayMap = useMemo(() => {
    const map = new Map<string, LaundryDay>();
    if (calendar) {
      for (const d of calendar.days) {
        map.set(d.target_date, d);
      }
    }
    return map;
  }, [calendar]);

  const selectedDay: LaundryDay | null = dayMap.get(selectedDate) ?? null;

  const candidateByUserId = useMemo(() => {
    const map = new Map<number, LaundryDay["candidates"][number]>();
    if (selectedDay) {
      for (const c of selectedDay.candidates) {
        map.set(c.user.id, c);
      }
    }
    return map;
  }, [selectedDay]);

  const { firstWeekday, daysInMonth, monthLabel } = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    return {
      firstWeekday: first.getDay(),
      daysInMonth: new Date(viewYear, viewMonth + 1, 0).getDate(),
      monthLabel: first.toLocaleString(locale, { month: "long", year: "numeric" }),
    };
  }, [viewYear, viewMonth, locale]);

  function selectDateAndSyncMonth(ymd: string, scrollOnMobile = false) {
    const parsed = parseYMD(ymd);
    setSelectedDate(ymd);
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
    if (scrollOnMobile && window.innerWidth < 1024 && panelRef.current) {
      panelRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function prevMonth() {
    const nextY = viewMonth === 0 ? viewYear - 1 : viewYear;
    const nextM = viewMonth === 0 ? 11 : viewMonth - 1;
    setViewYear(nextY);
    setViewMonth(nextM);
    setSelectedDate(formatYMD(new Date(nextY, nextM, 1)));
  }

  function nextMonth() {
    const nextY = viewMonth === 11 ? viewYear + 1 : viewYear;
    const nextM = viewMonth === 11 ? 0 : viewMonth + 1;
    setViewYear(nextY);
    setViewMonth(nextM);
    setSelectedDate(formatYMD(new Date(nextY, nextM, 1)));
  }

  function goToday() {
    selectDateAndSyncMonth(todayStr);
  }

  async function submitLaundryRequest(u: User) {
    setBusy(true);
    setError(null);
    try {
      await api.requestLaundryDate(u.id, selectedDate);
      await reloadAll();
      showToast({ message: t.toastRequested(u.name, selectedDate) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRequest(u: User) {
    const cand = candidateByUserId.get(u.id);
    if (cand) {
      setBusy(true);
      setError(null);
      try {
        await api.cancelLaundryRequest(cand.request_id);
        await reloadAll();
        showToast({ message: t.toastCancelled(u.name, selectedDate) });
      } catch (err) {
        setError(err instanceof Error ? err.message : t.actionFailed);
      } finally {
        setBusy(false);
      }
      return;
    }

    const adjacentDates = [addDaysYMD(selectedDate, -1), addDaysYMD(selectedDate, 1)].filter(
      (d) => {
        const info = dayMap.get(d);
        return (
          info?.state === "washed" ||
          (info?.state === "scheduled" && d >= todayStr)
        );
      }
    );
    if (adjacentDates.length > 0) {
      setPendingRestWarning({ user: u, adjacentDates });
      return;
    }

    await submitLaundryRequest(u);
  }

  async function handleMarkWashed(
    u: { id: number; name: string },
    targetDate: string = selectedDate
  ) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.markLaundryWashed(u.id, targetDate);
      setShowTodayWashList(false);
      setShowOtherWashers(false);
      await reloadAll();
      showToast({
        message: t.toastMarkedWashed(u.name, targetDate),
        undoRequestId: res.winner?.request_id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  async function handleUndoWashed(requestId: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.unwashLaundryRequest(requestId);
      await reloadAll();
      showToast({ message: t.toastUndone(res.target_date) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  const userGridCols = users.length === 1 ? "grid-cols-1" : "grid-cols-2";
  const isPastDate = selectedDate < todayStr;
  const isFutureDate = selectedDate > todayStr;
  const scheduledWinner = selectedDay?.state === "scheduled" ? selectedDay.winner : null;
  const otherUsersForWash = scheduledWinner
    ? users.filter((u) => u.id !== scheduledWinner.user.id)
    : users;
  const todayScheduledWinner = todayDay?.state === "scheduled" ? todayDay.winner : null;
  const isTodayAlreadyWashed = todayDay?.state === "washed";
  const otherUsersForTodayWash = todayScheduledWinner
    ? users.filter((u) => u.id !== todayScheduledWinner.user.id)
    : users;
  const earliestDaysAfter = Math.max(
    0,
    Math.round((parseYMD(earliestDate).getTime() - parseYMD(todayStr).getTime()) / 86400000)
  );

  const wantToWashSection = (
    <div>
      <p className="text-xs font-semibold text-slate-400 mb-2 flex items-center gap-1.5">
        <Shirt className="w-3.5 h-3.5 text-blue-400" />
        {t.wantToWashTitle}
      </p>
      <div className={`grid ${userGridCols} gap-2.5`}>
        {users.map((u) => {
          const cand = candidateByUserId.get(u.id);
          const isRequested = Boolean(cand);
          return (
            <button
              key={u.id}
              type="button"
              disabled={busy}
              onClick={() => void handleToggleRequest(u)}
              className={`min-h-[68px] p-3.5 rounded-2xl border-2 text-left flex items-center gap-3 active:scale-[0.97] disabled:opacity-50 transition ${
                isRequested
                  ? "bg-blue-600 border-blue-400 text-white shadow-lg shadow-blue-950/60"
                  : "bg-[#1a2232] hover:bg-[#202b40] border-blue-500/40 text-slate-100"
              }`}
            >
              <span
                className="w-10 h-10 rounded-full text-white text-sm font-bold flex items-center justify-center shrink-0 ring-2 ring-white/20"
                style={{ backgroundColor: u.avatar_color }}
              >
                {isRequested ? (
                  <Check className="w-5 h-5 stroke-[3]" />
                ) : (
                  u.name.slice(0, 2).toUpperCase()
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold truncate leading-tight">{u.name}</p>
                <p
                  className={`text-xs font-medium mt-0.5 truncate ${
                    isRequested ? "text-blue-100" : "text-blue-300"
                  }`}
                >
                  {isRequested ? t.requestedTapCancel : t.wantToWashBtn}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Action Confirmation Toast */}
      {toast && (
        <div className="sticky top-16 z-10 rounded-2xl bg-emerald-950/95 backdrop-blur border border-emerald-600/60 px-4 py-3 flex items-center justify-between gap-3 text-sm text-emerald-100 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-medium truncate">{toast.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {toast.undoRequestId !== undefined && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleUndoWashed(toast.undoRequestId!)}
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-5">
        {/* Selected Day Actions (Bottom on mobile, Right column on desktop) */}
        <div ref={panelRef} className="order-2 lg:order-2 scroll-mt-20 space-y-3">
          <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5 space-y-4">
            {/* Compact Selected Date Header */}
            <div className="flex items-center justify-between gap-2">
              <p className="text-base sm:text-lg font-extrabold text-slate-100 tracking-tight truncate">
                {selectedDate}{" "}
                <span className="text-sm font-semibold text-slate-400">
                  ({weekdays[parseYMD(selectedDate).getDay()]})
                </span>
              </p>
              {selectedDate !== earliestDate ? (
                <button
                  type="button"
                  onClick={() => selectDateAndSyncMonth(earliestDate)}
                  className="px-2.5 py-1 rounded-lg bg-blue-950/60 hover:bg-blue-900/60 border border-blue-500/40 text-xs font-semibold text-blue-300 active:scale-95 transition shrink-0"
                >
                  {t.earliestShort(earliestDaysAfter)}
                </button>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-blue-950/40 border border-blue-500/30 text-xs font-semibold text-blue-300 shrink-0">
                  {t.earliestTag}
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
            ) : selectedDay?.state === "washed" && selectedDay.winner ? (
              <div className="space-y-3">
                <div className="rounded-2xl bg-emerald-950/50 border border-emerald-700/60 p-4 flex items-center gap-3">
                  <span
                    className="w-11 h-11 rounded-full text-white text-sm font-bold flex items-center justify-center shrink-0 ring-2 ring-emerald-400/40"
                    style={{ backgroundColor: selectedDay.winner.user.avatar_color }}
                  >
                    {selectedDay.winner.user.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-emerald-400">{t.hasWashedLabel}</p>
                    <p className="text-lg font-extrabold text-white truncate">
                      {selectedDay.winner.user.name}
                    </p>
                  </div>
                  <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUndoWashed(selectedDay.winner!.request_id)}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-700/70 bg-amber-950/50 px-4 py-2.5 text-sm font-bold text-amber-300 hover:bg-amber-950/80 active:scale-[0.98] disabled:opacity-50 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  {t.undoWashed}
                </button>
              </div>
            ) : isFutureDate ? (
              <div className="space-y-3">
                {scheduledWinner && selectedDay && selectedDay.candidates.length > 1 && (
                  <p className="text-xs font-semibold text-blue-300 flex items-center gap-1.5">
                    <Shirt className="w-3.5 h-3.5 shrink-0" />
                    {t.shouldWashLabel}: <span className="text-white">{scheduledWinner.user.name}</span>
                  </p>
                )}
                {wantToWashSection}
              </div>
            ) : isPastDate ? (
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-2 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  {t.markWashedTitle}
                </p>
                <div className={`grid ${userGridCols} gap-2.5`}>
                  {users.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleMarkWashed(u)}
                      className="min-h-[54px] px-3.5 py-2.5 rounded-2xl bg-[#12161c] hover:bg-emerald-950/50 border border-emerald-700/60 text-slate-100 active:scale-[0.97] disabled:opacity-50 transition flex items-center justify-between gap-2"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: u.avatar_color }}
                        />
                        <span className="text-sm font-bold truncate">{u.name}</span>
                      </span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ) : scheduledWinner ? (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMarkWashed(scheduledWinner.user, todayStr)}
                  className="w-full min-h-[54px] px-4 py-3 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/60 border-2 border-emerald-600/70 text-emerald-100 font-bold text-base active:scale-[0.98] disabled:opacity-50 transition flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  {t.markTodayWinnerWashedBtn(scheduledWinner.user.name)}
                </button>
                {otherUsersForWash.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowOtherWashers((prev) => !prev)}
                      className="w-full py-2 px-3 rounded-xl border border-[#262d3a] bg-[#12161c] hover:bg-[#1a202a] text-xs font-semibold text-slate-400 flex items-center justify-between transition"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        {t.someoneElseWashed}
                      </span>
                      {showOtherWashers ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                    {showOtherWashers && (
                      <div
                        className={`grid ${
                          otherUsersForWash.length === 1 ? "grid-cols-1" : "grid-cols-2"
                        } gap-2 mt-2`}
                      >
                        {otherUsersForWash.map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleMarkWashed(u, todayStr)}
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
            ) : (
              <div className="space-y-3">
                {wantToWashSection}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowTodayWashList((prev) => !prev)}
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-emerald-700/60 bg-[#121a19] hover:bg-emerald-950/50 text-sm font-bold text-emerald-200 flex items-center justify-between transition"
                  >
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      {t.markTodayWashedBtn}
                    </span>
                    {showTodayWashList ? (
                      <ChevronUp className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-emerald-400" />
                    )}
                  </button>
                  {showTodayWashList && (
                    <div className={`grid ${userGridCols} gap-2 mt-2`}>
                      {users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleMarkWashed(u, todayStr)}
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
              </div>
            )}
          </div>

          {/* Quick 1-Tap "Today Has Washed" Bar when viewing another date */}
          {users.length > 0 && selectedDate !== todayStr && !isTodayAlreadyWashed && (
            <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-3.5 sm:p-4 space-y-2.5">
              {todayScheduledWinner ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleMarkWashed(todayScheduledWinner.user, todayStr)}
                    className="w-full min-h-[50px] px-4 py-2.5 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/60 border-2 border-emerald-600/70 text-emerald-100 font-bold text-sm sm:text-base active:scale-[0.98] disabled:opacity-50 transition flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    {t.markTodayWinnerWashedBtn(todayScheduledWinner.user.name)}
                  </button>
                  {otherUsersForTodayWash.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowOtherWashers((prev) => !prev)}
                        className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 flex items-center justify-between transition"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          {t.someoneElseWashed}
                        </span>
                        {showOtherWashers ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                      {showOtherWashers && (
                        <div
                          className={`grid ${
                            otherUsersForTodayWash.length === 1 ? "grid-cols-1" : "grid-cols-2"
                          } gap-2 mt-2`}
                        >
                          {otherUsersForTodayWash.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              disabled={busy}
                              onClick={() => void handleMarkWashed(u, todayStr)}
                              className="min-h-[46px] px-3 py-2 rounded-xl bg-[#12161c] hover:bg-emerald-950/50 border border-emerald-700/60 text-slate-100 active:scale-[0.97] disabled:opacity-50 transition flex items-center justify-between gap-2"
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
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowTodayWashList((prev) => !prev)}
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-emerald-700/60 bg-[#121a19] hover:bg-emerald-950/50 text-sm font-bold text-emerald-200 flex items-center justify-between transition"
                  >
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      {t.markTodayWashedBtn}
                    </span>
                    {showTodayWashList ? (
                      <ChevronUp className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-emerald-400" />
                    )}
                  </button>
                  {showTodayWashList && (
                    <div className={`grid ${userGridCols} gap-2`}>
                      {users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleMarkWashed(u, todayStr)}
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
                </>
              )}
            </div>
          )}
        </div>

        {/* Monthly Calendar (Top on mobile, Left 2 columns on desktop) */}
        <div className="order-1 lg:order-1 lg:col-span-2 bg-[#161a21] rounded-2xl border border-[#262d3a] px-2 py-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5 sm:px-0">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarIcon className="w-4 h-4 sm:w-5 sm:h-5 text-blue-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-slate-100 truncate">{monthLabel}</h2>
              <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400 ml-2">
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-2 rounded-sm bg-blue-950/70 border border-dashed border-blue-400/80 inline-block" />
                  {t.scheduled}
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
                onClick={prevMonth}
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
                onClick={nextMonth}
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
              <span className="w-3 h-2 rounded-sm bg-blue-950/70 border border-dashed border-blue-400/80 inline-block" />
              {t.scheduled}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-2 rounded-sm bg-blue-500 inline-block shadow-sm" />
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400 -ml-0.5" />
              {t.washed}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-0.5 sm:gap-1 mb-0.5">
            {weekdays.map((wd) => (
              <div
                key={wd}
                className="text-center text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase py-0.5"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-[42px] sm:min-h-[64px] rounded-md sm:rounded-lg bg-[#12151b]/60" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(
                dayNum
              ).padStart(2, "0")}`;
              const info = dayMap.get(dateStr);
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === todayStr;
              const isPast = dateStr < todayStr;
              const isEarliest = dateStr === earliestDate;

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => selectDateAndSyncMonth(dateStr, true)}
                  className={`min-h-[42px] sm:min-h-[64px] p-0.5 sm:p-1.5 rounded-md sm:rounded-lg border text-left flex flex-col justify-start gap-0.5 transition active:scale-[0.97] ${
                    isSelected
                      ? "border-slate-200 ring-2 ring-slate-200/25 bg-[#1b2230]"
                      : info?.state === "washed"
                        ? "border-emerald-800/60 bg-emerald-950/25 hover:border-emerald-600/70"
                        : isEarliest
                          ? "border-blue-500/50 bg-blue-950/20 hover:border-blue-400/70"
                          : "border-[#252c38] hover:border-[#364154] bg-[#13171d]"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-[10px] sm:text-xs font-bold w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center leading-none ${
                        isToday ? "bg-slate-100 text-slate-950" : "text-slate-300"
                      }`}
                    >
                      {dayNum}
                    </span>
                    {info?.state === "washed" && (
                      <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400 shrink-0" />
                    )}
                    {info?.state === "scheduled" && info.has_conflict && !isPast && (
                      <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                    )}
                  </div>

                  {info?.state === "washed" && info.winner ? (
                    <div className="w-full">
                      <div
                        className="w-full rounded px-1 py-[1px] sm:py-0.5 text-[9.5px] sm:text-[11px] leading-[1.15] font-bold text-white shadow-sm break-all sm:break-words"
                        style={{ backgroundColor: info.winner.user.avatar_color }}
                      >
                        {info.winner.user.name}
                      </div>
                    </div>
                  ) : info?.candidates && info.candidates.length > 0 ? (
                    <div className={`w-full space-y-0.5 ${isPast ? "opacity-35 saturate-50" : ""}`}>
                      {info.candidates.map((cand, cIdx) =>
                        cIdx === 0 ? (
                          <div
                            key={cand.request_id}
                            className="w-full rounded px-1 py-[1px] sm:py-0.5 border border-dashed border-l-[3px] text-[9.5px] sm:text-[11px] leading-[1.15] font-semibold text-slate-100 break-all sm:break-words"
                            style={{
                              backgroundColor: `${cand.user.avatar_color}26`,
                              borderColor: `${cand.user.avatar_color}75`,
                              borderLeftColor: cand.user.avatar_color,
                              borderLeftStyle: "solid",
                            }}
                          >
                            {cand.user.name}
                          </div>
                        ) : (
                          <div
                            key={cand.request_id}
                            className="w-full rounded px-1 py-[1px] sm:py-0.5 border-l-2 bg-[#181d27]/90 text-[9px] sm:text-[10px] leading-[1.15] font-medium text-slate-400 break-all sm:break-words"
                            style={{
                              borderLeftColor: cand.user.avatar_color,
                            }}
                          >
                            {cand.user.name}
                          </div>
                        )
                      )}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>

          {loading && (
            <p className="text-xs text-slate-500 mt-3 text-center">{t.refreshingCalendar}</p>
          )}
        </div>
      </div>

      {/* Calculation Debug Section (shown when global Debug Mode is enabled) */}
      {debugMode && (
        <div className="bg-[#161a21] rounded-2xl border border-amber-700/50 overflow-hidden">
          <div className="px-4 py-3 flex items-center gap-2 border-b border-[#222834]">
            <Bug className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-bold text-amber-300">{t.debugToggleTitle}</span>
          </div>

          <div className="p-4 space-y-4 text-xs">
            {/* Rules */}
            <div className="rounded-xl bg-[#12161c] border border-[#252c38] p-3.5 space-y-1.5 text-slate-400">
              <p className="font-semibold text-slate-200 mb-1">{t.debugRulesTitle}</p>
              <p>{t.debugRule1}</p>
              <p>{t.debugRule2}</p>
              <p>{t.debugRule3}</p>
              <p>{t.debugRule4}</p>
              <p>{t.debugRule5}</p>
            </div>

            {/* Live Ranking for Selected Date */}
            <div>
              <p className="font-semibold text-slate-200 mb-2">
                {t.debugSelectedCalcTitle(selectedDate)}
              </p>
              {selectedDay && selectedDay.candidates.length > 0 ? (
                <div className="space-y-2">
                  {selectedDay.candidates.map((cand) => (
                    <div
                      key={cand.request_id}
                      className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                        cand.rank === 1
                          ? "border-blue-500/40 bg-blue-950/25"
                          : "border-[#252c38] bg-[#12161c]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-bold text-slate-400 w-6">
                          #{cand.rank}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cand.user.avatar_color }}
                        />
                        <span className="font-bold text-slate-100">{cand.user.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            cand.status === "washed"
                              ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60"
                              : cand.status === "assigned"
                                ? "bg-blue-600 text-white"
                                : "bg-amber-950 text-amber-300 border border-amber-700/60"
                          }`}
                        >
                          {cand.status === "washed"
                            ? t.debugStatusWashed
                            : cand.status === "assigned"
                              ? t.debugStatusAssigned
                              : t.debugStatusWaitlisted(cand.rank)}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-400 font-mono text-[11px] pl-8 sm:pl-0">
                        <span>
                          {t.debugPrevWash}:{" "}
                          <strong className="text-slate-200">
                            {cand.prev_washed_date ?? t.debugNeverInfinity}
                          </strong>
                        </span>
                        {cand.days_since_prev_wash !== null && (
                          <span>
                            {t.debugDaysSince}:{" "}
                            <strong className="text-slate-200">
                              {t.debugDaysUnit(cand.days_since_prev_wash)}
                            </strong>
                          </span>
                        )}
                        <span>
                          {t.debugRequestedAt}:{" "}
                          <strong className="text-slate-200">
                            {new Date(cand.requested_at).toLocaleString(locale)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500">{t.debugNoCandidates}</p>
              )}
            </div>

            {/* All Members Last Washed Reference */}
            <div>
              <p className="font-semibold text-slate-200 mb-2">{t.debugAllUsersLastWash}</p>
              <div className="flex flex-wrap gap-2">
                {users.map((u) => {
                  const lastDate = calendar?.user_last_washed[String(u.id)] ?? null;
                  return (
                    <div
                      key={u.id}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#12161c] border border-[#252c38] px-2.5 py-1.5 font-mono text-[11px]"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: u.avatar_color }}
                      />
                      <span className="font-semibold text-slate-200">{u.name}</span>
                      <span className="text-slate-400">
                        {lastDate ?? t.debugNeverInfinity}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
      {pendingRestWarning && (
        <ConfirmModal
          title={t.restDayWarningTitle}
          message={t.restDayWarningConfirm(
            selectedDate,
            pendingRestWarning.adjacentDates.join(lang === "zh-Hant" ? "、" : ", ")
          )}
          cancelLabel={t.cancelBtn}
          confirmLabel={t.confirmBookAnywayBtn}
          tone="warning"
          busy={busy}
          onCancel={() => setPendingRestWarning(null)}
          onConfirm={() => {
            const targetUser = pendingRestWarning.user;
            setPendingRestWarning(null);
            void submitLaundryRequest(targetUser);
          }}
        />
      )}
    </div>
  );
}
