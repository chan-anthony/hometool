import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RotateCcw,
  Shirt,
} from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { LaundryCalendarResponse, LaundryDay, LaundryHistoryItem, User } from "../types";

interface LaundryViewProps {
  users: User[];
  onOpenSettings: () => void;
}

function formatYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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

export function LaundryView({ users, onOpenSettings }: LaundryViewProps) {
  const { t, weekdays, locale } = useI18n();
  const now = new Date();
  const todayStr = formatYMD(now);

  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayStr);

  const [calendar, setCalendar] = useState<LaundryCalendarResponse | null>(null);
  const [history, setHistory] = useState<LaundryHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const { start, end } = getMonthBounds(viewYear, viewMonth);
    setLoading(true);
    setError(null);
    try {
      const [calRes, histRes] = await Promise.all([
        api.getLaundryCalendar(start, end),
        api.getLaundryHistory(15),
      ]);
      setCalendar(calRes);
      setHistory(histRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadLaundryError);
    } finally {
      setLoading(false);
    }
  }, [viewYear, viewMonth, t.loadLaundryError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
    const today = new Date();
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDate(formatYMD(today));
  }

  function stepSelectedDate(deltaDays: number) {
    const cur = parseYMD(selectedDate);
    cur.setDate(cur.getDate() + deltaDays);
    setSelectedDate(formatYMD(cur));
    setViewYear(cur.getFullYear());
    setViewMonth(cur.getMonth());
  }

  async function runAction(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  const userGridCols = users.length === 1 ? "grid-cols-1" : "grid-cols-2";

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Family Last-Washed Priority Overview */}
      <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-200">{t.laundryPriorityTitle}</h2>
          </div>
          <span className="text-xs text-slate-500">{t.reminderAnchor}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {users.map((u) => {
            const lastDate = calendar?.user_last_washed[String(u.id)] ?? null;
            return (
              <div
                key={u.id}
                className="inline-flex items-center gap-2 rounded-full bg-[#12161c] border border-[#262d3a] px-3 py-1.5 text-xs"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: u.avatar_color }}
                />
                <span className="font-semibold text-slate-100">{u.name}</span>
                <span className="text-slate-400">
                  {lastDate ? `${t.lastWashPrefix}${lastDate}` : t.neverWashedHighest}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-950/60 border border-red-800/70 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Selected Day Details & Big Mobile-Friendly Actions (First on mobile, Right column on desktop) */}
        <div className="order-1 lg:order-2 space-y-4">
          <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {t.selectedDate}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <button
                    type="button"
                    onClick={() => stepSelectedDate(-1)}
                    className="p-1.5 rounded-lg bg-[#1d222c] border border-[#2b3344] text-slate-300 hover:bg-[#252c39] active:scale-95 transition"
                    aria-label="Previous day"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <h3 className="text-xl font-bold text-slate-100 tabular-nums">{selectedDate}</h3>
                  <button
                    type="button"
                    onClick={() => stepSelectedDate(1)}
                    className="p-1.5 rounded-lg bg-[#1d222c] border border-[#2b3344] text-slate-300 hover:bg-[#252c39] active:scale-95 transition"
                    aria-label="Next day"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                  selectedDay?.state === "washed"
                    ? "bg-emerald-950/80 text-emerald-300 border border-emerald-700/60"
                    : selectedDay?.state === "scheduled"
                      ? "bg-blue-950/80 text-blue-300 border border-blue-700/60"
                      : "bg-[#1d222c] text-slate-400 border border-[#2b3344]"
                }`}
              >
                {selectedDay?.state === "washed"
                  ? t.washed
                  : selectedDay?.state === "scheduled"
                    ? t.scheduled
                    : t.open}
              </span>
            </div>

            {/* Big One-Tap Action Buttons per User */}
            {users.length === 0 ? (
              <div className="rounded-xl bg-[#12161c] border border-[#262d3a] p-4 text-center space-y-3 my-3">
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
              <div className="space-y-3 my-4">
                <div className="flex items-center gap-3 rounded-2xl bg-emerald-950/50 border border-emerald-700/60 p-4">
                  <span
                    className="w-10 h-10 rounded-full text-white text-sm font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: selectedDay.winner.user.avatar_color }}
                  >
                    {selectedDay.winner.user.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="text-base font-bold text-emerald-300">
                      {t.washedByLabel(selectedDay.winner.user.name)}
                    </p>
                  </div>
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 ml-auto shrink-0" />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.unwashLaundryRequest(selectedDay.winner!.request_id))
                  }
                  className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-2xl border border-amber-700/70 bg-amber-950/50 px-4 py-3 text-sm font-bold text-amber-300 hover:bg-amber-950/80 active:scale-[0.98] disabled:opacity-50 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  {t.undoWashed}
                </button>
              </div>
            ) : (
              <div className="space-y-4 my-4">
                {/* Primary: Want to Wash (1-tap toggle per user) */}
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
                          onClick={() =>
                            runAction(() =>
                              isRequested && cand
                                ? api.cancelLaundryRequest(cand.request_id)
                                : api.requestLaundryDate(u.id, selectedDate)
                            )
                          }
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

                {/* Secondary: Mark Washed (1-tap per user) */}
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
                        onClick={() =>
                          runAction(() => api.markLaundryWashed(u.id, selectedDate))
                        }
                        className="min-h-[54px] px-3.5 py-2.5 rounded-2xl bg-emerald-700/90 hover:bg-emerald-600 border border-emerald-500/50 text-white active:scale-[0.97] disabled:opacity-50 transition flex items-center justify-center gap-2"
                      >
                        <span
                          className="w-3 h-3 rounded-full shrink-0 ring-2 ring-white/40"
                          style={{ backgroundColor: u.avatar_color }}
                        />
                        <span className="text-sm font-bold truncate">{u.name}</span>
                        <span className="text-xs text-emerald-100 shrink-0">
                          {t.markWashedBtn}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Priority Queue */}
            <div className="pt-3 border-t border-[#262d3a]">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5">
                {t.priorityQueue}
              </h4>
              {selectedDay && selectedDay.candidates.length > 0 ? (
                <div className="space-y-2">
                  {selectedDay.candidates.map((cand) => (
                    <div
                      key={cand.request_id}
                      className={`rounded-xl border p-3 ${
                        cand.rank === 1
                          ? "border-blue-500/40 bg-blue-950/30"
                          : "border-[#262d3a] bg-[#12161c]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                            style={{ backgroundColor: cand.user.avatar_color }}
                          >
                            {cand.user.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-100 truncate">
                              {cand.user.name}
                            </p>
                            <p className="text-xs text-slate-400">
                              {cand.prev_washed_date
                                ? t.prevWashAgo(cand.prev_washed_date, cand.days_since_prev_wash)
                                : t.neverWashedBefore}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                            cand.status === "washed"
                              ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60"
                              : cand.status === "assigned"
                                ? "bg-blue-600 text-white"
                                : "bg-amber-950 text-amber-300 border border-amber-700/60"
                          }`}
                        >
                          {cand.status === "washed"
                            ? t.washed
                            : cand.status === "assigned"
                              ? t.getsDate
                              : t.waitlistRank(cand.rank)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">{t.noRequestsYet(selectedDate)}</p>
              )}
            </div>
          </div>

          {/* Recent Washed History (visible on desktop in right column; on mobile below calendar) */}
          <div className="hidden lg:block bg-[#161a21] rounded-2xl border border-[#262d3a] p-5">
            <h4 className="text-sm font-bold text-slate-100 mb-3">{t.recentLaundryHistory}</h4>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">{t.noCompletedWashes}</p>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto">
                {history.map((item) => (
                  <li
                    key={item.request_id}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-[#222834] last:border-0"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: item.user.avatar_color }}
                      />
                      <span className="font-semibold text-slate-200">{item.user.name}</span>
                    </div>
                    <span className="text-slate-400 tabular-nums">{item.target_date}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Monthly Calendar (Second on mobile, Left 2 columns on desktop) */}
        <div className="order-2 lg:order-1 lg:col-span-2 bg-[#161a21] rounded-2xl border border-[#262d3a] p-3.5 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-blue-400" />
              <h2 className="text-base sm:text-lg font-bold text-slate-100">{monthLabel}</h2>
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

          <div className="grid grid-cols-7 gap-1 mb-1.5">
            {weekdays.map((wd) => (
              <div
                key={wd}
                className="text-center text-xs font-semibold text-slate-500 uppercase py-1"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty-${i}`} className="h-16 sm:h-24 rounded-xl bg-[#12151b]/60" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(
                dayNum
              ).padStart(2, "0")}`;
              const info = dayMap.get(dateStr);
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === todayStr;

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => setSelectedDate(dateStr)}
                  className={`h-16 sm:h-24 p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition active:scale-[0.97] ${
                    isSelected
                      ? "border-blue-500 ring-2 ring-blue-500/30 bg-blue-950/35"
                      : "border-[#252c38] hover:border-[#364154] bg-[#13171d]"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                        isToday ? "bg-blue-600 text-white" : "text-slate-300"
                      }`}
                    >
                      {dayNum}
                    </span>
                    {info?.state === "washed" && (
                      <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />
                    )}
                    {info?.state === "scheduled" && info.has_conflict && (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                  </div>

                  {info?.winner ? (
                    <div className="w-full space-y-0.5">
                      <div
                        className="text-[10px] sm:text-[11px] font-semibold text-white rounded-md px-1 sm:px-1.5 py-0.5 truncate"
                        style={{ backgroundColor: info.winner.user.avatar_color }}
                      >
                        {info.winner.user.name}
                      </div>
                      {info.candidates.length > 1 && (
                        <div className="hidden sm:block text-[10px] text-amber-400 font-medium truncate">
                          {t.waitingMore(info.candidates.length - 1)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-600">{t.open}</span>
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

      {/* Recent Washed History on mobile */}
      <div className="lg:hidden bg-[#161a21] rounded-2xl border border-[#262d3a] p-4">
        <h4 className="text-sm font-bold text-slate-100 mb-3">{t.recentLaundryHistory}</h4>
        {history.length === 0 ? (
          <p className="text-xs text-slate-500">{t.noCompletedWashes}</p>
        ) : (
          <ul className="space-y-2 max-h-56 overflow-y-auto">
            {history.map((item) => (
              <li
                key={item.request_id}
                className="flex items-center justify-between text-xs py-1.5 border-b border-[#222834] last:border-0"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: item.user.avatar_color }}
                  />
                  <span className="font-semibold text-slate-200">{item.user.name}</span>
                </div>
                <span className="text-slate-400 tabular-nums">{item.target_date}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
