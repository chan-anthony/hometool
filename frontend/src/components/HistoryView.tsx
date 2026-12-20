import { useCallback, useEffect, useState } from "react";
import { Shirt, Trash2, Utensils } from "lucide-react";
import { api } from "../api/client";
import { useI18n } from "../i18n";
import type { DishLog, LaundryHistoryItem, MealType } from "../types";

export function HistoryView() {
  const { t } = useI18n();
  const [laundryHistory, setLaundryHistory] = useState<LaundryHistoryItem[]>([]);
  const [dishLogs, setDishLogs] = useState<DishLog[]>([]);
  const [filterMeal, setFilterMeal] = useState<"all" | MealType>("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [laundryRes, dishesRes] = await Promise.all([
        api.getLaundryHistory(30),
        api.getDishLogs(filterMeal === "all" ? undefined : filterMeal, 50),
      ]);
      setLaundryHistory(laundryRes);
      setDishLogs(dishesRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadHistoryError);
    } finally {
      setLoading(false);
    }
  }, [filterMeal, t.loadHistoryError]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleDeleteDishLog(logId: number) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteDishLog(logId);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.deleteLogError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {error && (
        <div className="rounded-xl bg-red-950/60 border border-red-800/70 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        {/* Recent Laundry History */}
        <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-4">
            <Shirt className="w-4 h-4 text-blue-400" />
            <h2 className="text-base font-bold text-slate-100">{t.recentLaundryHistory}</h2>
          </div>

          {loading && laundryHistory.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t.loadingHistory}</p>
          ) : laundryHistory.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t.noCompletedWashes}</p>
          ) : (
            <ul className="divide-y divide-[#222834] max-h-[28rem] overflow-y-auto">
              {laundryHistory.map((item) => (
                <li
                  key={item.request_id}
                  className="py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: item.user.avatar_color }}
                    >
                      {item.user.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="font-semibold text-slate-100 truncate">
                      {item.user.name}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">
                    {item.target_date}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent Dishwashing History */}
        <div className="bg-[#161a21] rounded-2xl border border-[#262d3a] p-4 sm:p-5">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Utensils className="w-4 h-4 text-blue-400" />
              <h2 className="text-base font-bold text-slate-100">{t.recentDishHistory}</h2>
            </div>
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

          {loading && dishLogs.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t.loadingHistory}</p>
          ) : dishLogs.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t.noDishLogs}</p>
          ) : (
            <div className="divide-y divide-[#222834] max-h-[28rem] overflow-y-auto">
              {dishLogs.map((log) => (
                <div
                  key={log.id}
                  className="py-3 flex items-center justify-between gap-3 text-sm"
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
                      <p className="text-xs text-slate-400 truncate tabular-nums">
                        {log.wash_date}
                        {log.note ? ` · ${log.note}` : ""}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteDishLog(log.id)}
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
