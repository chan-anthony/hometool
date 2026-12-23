import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bug,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Shirt,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { LaundryCalendarResponse, LaundryDay, User } from "../types";
import { addDaysYMD, parseYMD } from "../utils/date";
import { AutoFitText } from "./AutoFitText";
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

  const [windowAnchorDate, setWindowAnchorDate] = useState(todayStr);
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [earliestDate, setEarliestDate] = useState<string>(todayStr);

  const [calendar, setCalendar] = useState<LaundryCalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingRestWarning, setPendingRestWarning] = useState<{
    user: User;
    adjacentDates: string[];
  } | null>(null);
  const [pendingPriorityWarning, setPendingPriorityWarning] = useState<{
    user: User;
    prevWinnerName: string;
    adjacentDates: string[];
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);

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
    setPendingRestWarning(null);
    setPendingPriorityWarning(null);
  }, [selectedDate]);

  const { windowStart, windowEnd, windowDates, rangeLabel } = useMemo(() => {
    const anchor = parseYMD(windowAnchorDate);
    const mondayOffset = (anchor.getDay() + 6) % 7;
    const anchorMonday = addDaysYMD(windowAnchorDate, -mondayOffset);
    const start = addDaysYMD(anchorMonday, -14); // 2 weeks before anchor's week
    const dates: string[] = [];
    for (let i = 0; i < 35; i++) {
      dates.push(addDaysYMD(start, i));
    }
    const end = dates[dates.length - 1];
    const startDate = parseYMD(start);
    const endDate = parseYMD(end);
    const sameMonth =
      startDate.getFullYear() === endDate.getFullYear() &&
      startDate.getMonth() === endDate.getMonth();
    const sameYear = startDate.getFullYear() === endDate.getFullYear();
    const label = sameMonth
      ? startDate.toLocaleString(locale, { month: "long", year: "numeric" })
      : sameYear
        ? `${startDate.toLocaleString(locale, { month: "short", year: "numeric" })} – ${endDate.toLocaleString(locale, { month: "short" })}`
        : `${startDate.toLocaleString(locale, { month: "short", year: "numeric" })} – ${endDate.toLocaleString(locale, { month: "short", year: "numeric" })}`;
    return { windowStart: start, windowEnd: end, windowDates: dates, rangeLabel: label };
  }, [windowAnchorDate, locale]);

  const loadMonthData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Include 1 extra day on each side so adjacent-day rest checks work on the first and last day of the window
      const calRes = await api.getLaundryCalendar(
        addDaysYMD(windowStart, -1),
        addDaysYMD(windowEnd, 1)
      );
      setCalendar(calRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadLaundryError);
    } finally {
      setLoading(false);
    }
  }, [windowStart, windowEnd, t.loadLaundryError]);

  const refreshEarliestDate = useCallback(async () => {
    try {
      const lookaheadRes = await api.getLaundryCalendar(
        addDaysYMD(todayStr, -1),
        addDaysYMD(todayStr, 45)
      );
      const nextEarliest = findEarliestBookableDate(lookaheadRes.days, todayStr);
      setEarliestDate(nextEarliest);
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
        if (c.status !== "washed") {
          map.set(c.user.id, c);
        }
      }
    }
    return map;
  }, [selectedDay]);

  const calendarWeekdays = useMemo(
    () => [...weekdays.slice(1), weekdays[0]],
    [weekdays]
  );

  function selectDateAndSyncMonth(ymd: string) {
    setSelectedDate(ymd);
    if (ymd < windowStart || ymd > windowEnd) {
      setWindowAnchorDate(ymd);
    }
  }

  function prevMonth() {
    setWindowAnchorDate((prev) => addDaysYMD(prev, -14));
  }

  function nextMonth() {
    setWindowAnchorDate((prev) => addDaysYMD(prev, 14));
  }

  function goToday() {
    setWindowAnchorDate(todayStr);
    setSelectedDate(todayStr);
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

    if (
      selectedDate >= todayStr &&
      selectedDay?.state === "scheduled" &&
      selectedDay.winner &&
      selectedDay.winner.user.id !== u.id
    ) {
      const winnerPrev = selectedDay.winner.prev_washed_date;
      const userLast = calendar?.user_last_washed[String(u.id)] ?? null;
      const beatsWinner =
        (userLast === null && winnerPrev !== null) ||
        (userLast !== null &&
          winnerPrev !== null &&
          userLast < selectedDate &&
          userLast < winnerPrev);
      if (beatsWinner) {
        setPendingPriorityWarning({
          user: u,
          prevWinnerName: selectedDay.winner.user.name,
          adjacentDates,
        });
        return;
      }
    }

    if (adjacentDates.length > 0) {
      setPendingRestWarning({ user: u, adjacentDates });
      return;
    }

    await submitLaundryRequest(u);
  }

  async function handleToggleWashed(u: { id: number; name: string }) {
    const existingWash = selectedDay?.state === "washed" ? selectedDay.winner : null;
    if (existingWash && existingWash.user.id === u.id) {
      await handleUndoWashed(existingWash.request_id);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (existingWash) {
        await api.unwashLaundryRequest(existingWash.request_id);
      }
      const res = await api.markLaundryWashed(u.id, selectedDate);
      await reloadAll();
      showToast({
        message: t.toastMarkedWashed(u.name, selectedDate),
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

  const isWashed = selectedDay?.state === "washed" && Boolean(selectedDay.winner);
  const washedUserId = isWashed ? selectedDay!.winner!.user.id : null;
  const earliestDaysAfter = Math.max(
    0,
    Math.round((parseYMD(earliestDate).getTime() - parseYMD(todayStr).getTime()) / 86400000)
  );
  const userRowStyle = {
    gridTemplateColumns: `repeat(${Math.max(users.length, 1)}, minmax(0, 1fr))`,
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
            ) : (
              <div className="space-y-3">
                {/* Book Section: warm amber theme */}
                <div className="rounded-xl bg-amber-950/45 border border-amber-500/45 border-l-4 border-l-amber-400 p-2.5">
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs font-extrabold text-amber-200">
                      <Shirt className="w-3.5 h-3.5 text-amber-300" />
                      {t.wantToWashTitle}
                    </span>
                  </div>
                  <div className="grid gap-1.5" style={userRowStyle}>
                    {users.map((u) => {
                      const isRequested = candidateByUserId.has(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleRequest(u)}
                          style={
                            isRequested
                              ? undefined
                              : { borderBottomColor: u.avatar_color }
                          }
                          className={`relative min-h-[48px] px-1 py-2 rounded-xl border text-center flex items-center justify-center active:scale-[0.97] disabled:opacity-50 transition min-w-0 ${
                            isRequested
                              ? "bg-amber-400 border-amber-200 text-slate-950 shadow-md shadow-amber-950/70"
                              : "bg-[#261f16] hover:bg-[#33291c] border-amber-500/40 border-b-[3px] text-amber-50"
                          }`}
                        >
                          {isRequested && (
                            <Check className="absolute top-1 right-1 w-3 h-3 stroke-[3] text-slate-950" />
                          )}
                          <AutoFitText
                            text={u.name}
                            maxPx={15}
                            minPx={8}
                            className="font-bold leading-tight text-center"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Mark Washed Section: cool emerald theme */}
                <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/45 border-l-4 border-l-emerald-400 p-2.5">
                  <div className="mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-xs font-extrabold text-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                      {t.markWashedTitle}
                    </span>
                  </div>
                  <div className="grid gap-1.5" style={userRowStyle}>
                    {users.map((u) => {
                      const isUserWashed = washedUserId === u.id;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleWashed(u)}
                          style={
                            isUserWashed
                              ? undefined
                              : { borderBottomColor: u.avatar_color }
                          }
                          className={`relative min-h-[48px] px-1 py-2 rounded-xl border text-center flex items-center justify-center active:scale-[0.97] disabled:opacity-50 transition min-w-0 ${
                            isUserWashed
                              ? "bg-emerald-500 border-emerald-200 text-white shadow-md shadow-emerald-950/70"
                              : "bg-[#11241e] hover:bg-[#17332a] border-emerald-500/40 border-b-[3px] text-emerald-50"
                          }`}
                        >
                          {isUserWashed && (
                            <CheckCircle2 className="absolute top-1 right-1 w-3 h-3 text-white" />
                          )}
                          <AutoFitText
                            text={u.name}
                            maxPx={15}
                            minPx={8}
                            className="font-bold leading-tight text-center"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Rolling 5-Week Calendar Centered on Today (Top on mobile, Left 2 columns on desktop) */}
        <div className="order-1 lg:order-1 lg:col-span-2 bg-[#161a21] rounded-2xl border border-[#262d3a] px-2 py-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5 sm:px-0">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarIcon className="w-4 h-4 sm:w-5 sm:h-5 text-blue-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-slate-100 truncate">{rangeLabel}</h2>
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
              const dayLabel = showMonthPrefix ? `${parsed.getMonth() + 1}/${dayNum}` : String(dayNum);
              const info = dayMap.get(dateStr);
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === todayStr;
              const isPast = dateStr < todayStr;
              const isEarliest = dateStr === earliestDate;

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => selectDateAndSyncMonth(dateStr)}
                  className={`min-h-[42px] sm:min-h-[64px] p-0.5 sm:p-1.5 rounded-md sm:rounded-lg border text-left flex flex-col justify-start gap-0.5 transition active:scale-[0.97] ${
                    isSelected
                      ? "border-slate-100 ring-2 ring-slate-100/30 bg-[#1b2230]"
                      : isToday
                        ? "border-amber-400/80 ring-1 ring-amber-400/30 bg-amber-950/20 hover:border-amber-300"
                        : isPast
                          ? info?.state === "washed"
                            ? "border-emerald-900/40 bg-[#101419] opacity-55 hover:opacity-80"
                            : "border-[#1c212b] bg-[#101318] opacity-50 hover:opacity-75"
                          : info?.state === "washed"
                            ? "border-emerald-800/60 bg-emerald-950/25 hover:border-emerald-600/70"
                            : isEarliest
                              ? "border-blue-500/50 bg-blue-950/20 hover:border-blue-400/70"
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
                {(() => {
                  const eligible = users.filter((u) => u.include_in_laundry_next_ranking);
                  const sortedEligible = [...eligible].sort((a, b) => {
                    const da = calendar?.user_last_washed[String(a.id)] ?? null;
                    const db = calendar?.user_last_washed[String(b.id)] ?? null;
                    if (da === null && db !== null) return -1;
                    if (da !== null && db === null) return 1;
                    if (da !== null && db !== null && da !== db) return da.localeCompare(db);
                    return a.id - b.id;
                  });
                  const nextCandidateId = sortedEligible[0]?.id ?? null;

                  return users.map((u) => {
                    const lastDate = calendar?.user_last_washed[String(u.id)] ?? null;
                    const isExcluded = !u.include_in_laundry_next_ranking;
                    const isNextCandidate = u.id === nextCandidateId;
                    return (
                      <div
                        key={u.id}
                        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                          isExcluded
                            ? "bg-[#101318] border-[#1f2530] opacity-55"
                            : isNextCandidate
                              ? "bg-blue-950/30 border-blue-500/50"
                              : "bg-[#12161c] border-[#252c38]"
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: u.avatar_color }}
                        />
                        <span className="font-semibold text-slate-200">{u.name}</span>
                        <span className="text-slate-400">
                          {lastDate ?? t.debugNeverInfinity}
                        </span>
                        {isNextCandidate && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-sans font-semibold">
                            {t.debugNextCandidateBadge}
                          </span>
                        )}
                        {isExcluded && (
                          <span className="px-1.5 py-0.5 rounded bg-[#1d2330] text-slate-400 text-[10px] font-sans font-semibold">
                            {t.debugExcludedBadge}
                          </span>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
      {pendingPriorityWarning && (
        <ConfirmModal
          title={t.priorityTakeoverTitle}
          message={t.priorityTakeoverConfirm(
            selectedDate,
            pendingPriorityWarning.prevWinnerName
          )}
          cancelLabel={t.cancelBtn}
          confirmLabel={t.confirmTakeoverBtn}
          tone="warning"
          busy={busy}
          onCancel={() => setPendingPriorityWarning(null)}
          onConfirm={() => {
            const { user: targetUser, adjacentDates } = pendingPriorityWarning;
            setPendingPriorityWarning(null);
            if (adjacentDates.length > 0) {
              setPendingRestWarning({ user: targetUser, adjacentDates });
              return;
            }
            void submitLaundryRequest(targetUser);
          }}
        />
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
