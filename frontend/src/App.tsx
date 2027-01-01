import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Bug, Globe, Home, Plus, RefreshCw, Settings, Shirt, UserPlus, Utensils } from "lucide-react";
import { api } from "./api/client";
import { DishesView } from "./components/DishesView";
import { LaundryView } from "./components/LaundryView";
import { SettingsView } from "./components/SettingsView";
import { useI18n } from "./i18n";
import type { User } from "./types";
import { formatYMD } from "./utils/date";

type Tab = "laundry" | "dishes" | "settings";

const DEBUG_STORAGE_KEY = "home_tools_debug_mode";

export function App() {
  const { lang, toggleLang, t } = useI18n();
  const [users, setUsers] = useState<User[]>([]);
  const [serverToday, setServerToday] = useState<string>(() => formatYMD(new Date()));
  const [activeTab, setActiveTab] = useState<Tab>("laundry");
  const [debugMode, setDebugMode] = useState<boolean>(() => {
    return window.localStorage.getItem(DEBUG_STORAGE_KEY) === "true";
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function toggleDebugMode() {
    setDebugMode((prev) => {
      const next = !prev;
      window.localStorage.setItem(DEBUG_STORAGE_KEY, String(next));
      return next;
    });
  }

  // Quick onboarding when no family members exist yet
  const [firstMemberName, setFirstMemberName] = useState("");
  const [creatingFirst, setCreatingFirst] = useState(false);

  const loadUsers = useCallback(async () => {
    setError(null);
    try {
      const [list, info] = await Promise.all([
        api.listUsers(),
        api.getInfo().catch(() => null),
      ]);
      setUsers(list);
      if (info?.current_local_time) {
        setServerToday(info.current_local_time.slice(0, 10));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.connectError);
    } finally {
      setLoading(false);
    }
  }, [t.connectError]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void loadUsers();
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadUsers]);

  async function handleQuickCreateFirstUser(e: FormEvent) {
    e.preventDefault();
    const trimmed = firstMemberName.trim();
    if (!trimmed) return;
    setCreatingFirst(true);
    setError(null);
    try {
      await api.createUser({
        name: trimmed,
        notify_reminders: [],
        collect_reminders: [],
        in_lunch_rotation: false,
        in_dinner_rotation: false,
      });
      setFirstMemberName("");
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.createUserError);
    } finally {
      setCreatingFirst(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#14171c] text-slate-400 text-sm">
        {t.loadingApp}
      </div>
    );
  }

  if (error && users.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#14171c] p-4">
        <div className="max-w-md w-full bg-[#181c23] rounded-2xl border border-red-900/60 p-6 text-center space-y-4">
          <p className="text-red-400 font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500 active:scale-[0.98] transition"
          >
            <RefreshCw className="w-4 h-4" />
            {t.retry}
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: Tab; label: string; mobileLabel: string; icon: typeof Shirt }[] = [
    { id: "laundry", label: t.navLaundry, mobileLabel: t.navLaundry, icon: Shirt },
    { id: "dishes", label: t.navDishes, mobileLabel: t.navDishes, icon: Utensils },
    { id: "settings", label: t.navSettingsFull, mobileLabel: t.navSettings, icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#14171c] text-slate-100 pb-24 sm:pb-10">
      {/* Top Header (desktop only; mobile uses bottom nav to save vertical space) */}
      <header className="hidden sm:block sticky top-0 z-20 bg-[#12151a]/95 backdrop-blur border-b border-[#252b36]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-blue-900/40">
              <Home className="w-5 h-5" />
            </div>
            <span className="font-bold text-slate-100 text-lg tracking-tight truncate">
              {t.appTitle}
            </span>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden sm:flex items-center gap-1 bg-[#181c23] border border-[#252b36] p-1 rounded-xl">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                    active
                      ? "bg-[#232936] text-blue-400 shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Compact Language Switch */}
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2a3140] bg-[#181c23] hover:bg-[#222834] active:scale-95 px-3 py-2 text-xs font-semibold text-slate-200 transition shrink-0"
            title={t.languageTitle}
          >
            <Globe className="w-3.5 h-3.5 text-blue-400" />
            <span>{lang === "zh-Hant" ? "EN" : "繁中"}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
        {users.length === 0 && activeTab !== "settings" ? (
          <div className="max-w-lg mx-auto mt-8 bg-[#161a21] rounded-2xl border border-[#262d3a] p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center">
                <UserPlus className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-100">{t.welcomeTitle}</h1>
                <p className="text-sm text-slate-400">{t.welcomeDesc}</p>
              </div>
            </div>
            <form onSubmit={handleQuickCreateFirstUser} className="flex gap-2">
              <input
                type="text"
                value={firstMemberName}
                onChange={(e) => setFirstMemberName(e.target.value)}
                placeholder={t.addFirstMemberPlaceholder}
                className="flex-1 rounded-xl border border-[#2d3545] bg-[#11141a] px-4 py-3 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                disabled={creatingFirst}
              />
              <button
                type="submit"
                disabled={creatingFirst || !firstMemberName.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-50 transition"
              >
                <Plus className="w-4 h-4" />
                {t.addMemberBtn}
              </button>
            </form>
            {error && <p className="text-xs text-red-400">{error}</p>}
          </div>
        ) : (
          <>
            {activeTab === "laundry" && (
              <LaundryView
                users={users}
                serverToday={serverToday}
                debugMode={debugMode}
                onOpenSettings={() => setActiveTab("settings")}
              />
            )}
            {activeTab === "dishes" && (
              <DishesView
                users={users}
                serverToday={serverToday}
                debugMode={debugMode}
                onOpenSettings={() => setActiveTab("settings")}
              />
            )}
            {activeTab === "settings" && (
              <SettingsView
                users={users}
                debugMode={debugMode}
                onRefreshUsers={loadUsers}
              />
            )}

            {/* Bottom Debug Mode Toggle */}
            <div className="mt-8 pt-4 border-t border-[#202632] flex justify-center">
              <button
                type="button"
                onClick={toggleDebugMode}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition active:scale-95 ${
                  debugMode
                    ? "border-amber-600/70 bg-amber-950/50 text-amber-300"
                    : "border-[#252c38] bg-[#161a21] text-slate-500 hover:text-slate-300"
                }`}
              >
                <Bug className="w-3.5 h-3.5" />
                <span>{t.debugModeLabel}:</span>
                <span className={debugMode ? "text-amber-200 font-bold" : "text-slate-400"}>
                  {debugMode ? t.debugModeOn : t.debugModeOff}
                </span>
              </button>
            </div>
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-20 bg-[#12151a]/95 backdrop-blur border-t border-[#252b36] grid grid-cols-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 py-3 text-xs font-semibold transition active:bg-[#1c212b] ${
                active ? "text-blue-400" : "text-slate-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              {item.mobileLabel}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
