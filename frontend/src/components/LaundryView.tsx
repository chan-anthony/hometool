import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RotateCcw,
  Shirt,
  X,
} from "lucide-react";
import { api } from "../api/client";
import type { LaundryCalendarResponse, LaundryDay, LaundryHistoryItem, User } from "../types";

interface LaundryViewProps {
  currentUser: User;
  users: User[];
}

function formatYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getMonthBounds(year: number, monthIndex: number): { start: string; end: string } {
  const start = new Date(year, monthIndex, 1);
  const end = new Date(year, monthIndex + 1, 0);
  return { start: formatYMD(start), end: formatYMD(end) };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function LaundryView({ currentUser, users }: LaundryViewProps) {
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
      setError(err instanceof Error ? err.message : "Failed to load laundry schedule");
    } finally {
      setLoading(false);
    }
  }, [viewYear, viewMonth]);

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

  const myCandidate = selectedDay?.candidates.find((c) => c.user.id === currentUser.id) ?? null;

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString(undefined, {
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
    const t = new Date();
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
    setSelectedDate(formatYMD(t));
  }

  async function runAction(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Family Last-Washed Priority Overview */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-800">
              Laundry Priority Reference (Longest Since Last Wash Wins Conflicts)
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Reminder anchor: 00:00 ({currentUser.notify_lead_hours}h before for {currentUser.name})
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {users.map((u) => {
            const lastDate = calendar?.user_last_washed[String(u.id)] ?? null;
            return (
              <div
                key={u.id}
                className="inline-flex items-center gap-2 rounded-full bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: u.avatar_color }}
                />
                <span className="font-semibold text-slate-800">{u.name}</span>
                <span className="text-slate-500">
                  {lastDate ? `Last: ${lastDate}` : "Never washed (highest priority)"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly Calendar */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-blue-600" />
              <h2 className="text-lg font-bold text-slate-900">{monthLabel}</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={prevMonth}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={goToday}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Today
              </button>
              <button
                type="button"
                onClick={nextMonth}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="text-center text-xs font-semibold text-slate-400 uppercase py-1"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty-${i}`} className="h-20 sm:h-24 rounded-xl bg-slate-50/50" />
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
                  className={`h-20 sm:h-24 p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition ${
                    isSelected
                      ? "border-blue-500 ring-2 ring-blue-200 bg-blue-50/40"
                      : "border-slate-200 hover:border-slate-300 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                        isToday ? "bg-blue-600 text-white" : "text-slate-700"
                      }`}
                    >
                      {dayNum}
                    </span>
                    {info?.state === "washed" && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    {info?.state === "scheduled" && info.has_conflict && (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                  </div>

                  {info?.winner ? (
                    <div className="w-full space-y-0.5">
                      <div
                        className="text-[11px] font-semibold text-white rounded-md px-1.5 py-0.5 truncate"
                        style={{ backgroundColor: info.winner.user.avatar_color }}
                      >
                        {info.winner.user.name}
                      </div>
                      {info.candidates.length > 1 && (
                        <div className="text-[10px] text-amber-700 font-medium truncate">
                          +{info.candidates.length - 1} waiting
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-300">Open</span>
                  )}
                </button>
              );
            })}
          </div>

          {loading && (
            <p className="text-xs text-slate-400 mt-3 text-center">Refreshing calendar...</p>
          )}
        </div>

        {/* Selected Day Details & Actions */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Selected Date
                </p>
                <h3 className="text-xl font-bold text-slate-900">{selectedDate}</h3>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  selectedDay?.state === "washed"
                    ? "bg-emerald-100 text-emerald-800"
                    : selectedDay?.state === "scheduled"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-slate-100 text-slate-600"
                }`}
              >
                {selectedDay?.state === "washed"
                  ? "Washed"
                  : selectedDay?.state === "scheduled"
                    ? "Scheduled"
                    : "Open"}
              </span>
            </div>

            {/* Action Buttons for current user */}
            <div className="flex flex-col gap-2 my-4">
              {selectedDay?.state !== "washed" && !myCandidate && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.requestLaundryDate(currentUser.id, selectedDate))
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition"
                >
                  <Shirt className="w-4 h-4" />
                  Request {selectedDate} as {currentUser.name}
                </button>
              )}

              {selectedDay?.state !== "washed" && myCandidate && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.cancelLaundryRequest(myCandidate.request_id))
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
                >
                  <X className="w-4 h-4" />
                  Cancel My Request
                </button>
              )}

              {selectedDay?.state !== "washed" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.markLaundryWashed(currentUser.id, selectedDate))
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Mark Washed by {currentUser.name}
                </button>
              )}

              {selectedDay?.state === "washed" && selectedDay.winner && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() => api.unwashLaundryRequest(selectedDay.winner!.request_id))
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  Undo Washed Status
                </button>
              )}
            </div>

            {/* Priority Queue */}
            <div className="pt-3 border-t border-slate-100">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2.5">
                Priority Queue
              </h4>
              {selectedDay && selectedDay.candidates.length > 0 ? (
                <div className="space-y-2">
                  {selectedDay.candidates.map((cand) => (
                    <div
                      key={cand.request_id}
                      className={`rounded-xl border p-3 ${
                        cand.rank === 1
                          ? "border-blue-200 bg-blue-50/50"
                          : "border-slate-200 bg-slate-50/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center"
                            style={{ backgroundColor: cand.user.avatar_color }}
                          >
                            {cand.user.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {cand.user.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {cand.prev_washed_date
                                ? `Prev wash: ${cand.prev_washed_date} (${cand.days_since_prev_wash}d ago)`
                                : "Never washed before"}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            cand.status === "washed"
                              ? "bg-emerald-100 text-emerald-800"
                              : cand.status === "assigned"
                                ? "bg-blue-600 text-white"
                                : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {cand.status === "washed"
                            ? "Washed"
                            : cand.status === "assigned"
                              ? "Gets Date"
                              : `Waitlist #${cand.rank}`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No one has requested {selectedDate} yet.
                </p>
              )}
            </div>
          </div>

          {/* Recent Washed History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h4 className="text-sm font-bold text-slate-900 mb-3">Recent Laundry History</h4>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">No completed washes logged yet.</p>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto">
                {history.map((item) => (
                  <li
                    key={item.request_id}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: item.user.avatar_color }}
                      />
                      <span className="font-semibold text-slate-800">{item.user.name}</span>
                    </div>
                    <span className="text-slate-500">{item.target_date}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
