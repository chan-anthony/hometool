import { useCallback, useEffect, useState } from "react";
import { Home, RefreshCw, Settings, Shirt, Utensils } from "lucide-react";
import { api } from "./api/client";
import { DishesView } from "./components/DishesView";
import { LaundryView } from "./components/LaundryView";
import { ProfilePicker } from "./components/ProfilePicker";
import { SettingsView } from "./components/SettingsView";
import type { User } from "./types";

type Tab = "laundry" | "dishes" | "settings";

const STORAGE_KEY = "home_tools_selected_user_id";

export function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(() => {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? Number(raw) : null;
  });
  const [activeTab, setActiveTab] = useState<Tab>("laundry");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setError(null);
    try {
      const list = await api.listUsers();
      setUsers(list);
      setSelectedUserId((prev) => {
        if (prev !== null && list.some((u) => u.id === prev)) {
          return prev;
        }
        return null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect to server");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  function selectUser(user: User | null) {
    if (user) {
      window.localStorage.setItem(STORAGE_KEY, String(user.id));
      setSelectedUserId(user.id);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
      setSelectedUserId(null);
    }
  }

  async function handleQuickCreateUser(name: string) {
    const created = await api.createUser({ name });
    await loadUsers();
    selectUser(created);
  }

  const currentUser = users.find((u) => u.id === selectedUserId) ?? null;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading Home Tools...
      </div>
    );
  }

  if (error && users.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-6 text-center space-y-3">
          <p className="text-red-600 font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <ProfilePicker
        users={users}
        onSelect={(u) => selectUser(u)}
        onCreateUser={handleQuickCreateUser}
      />
    );
  }

  const navItems: { id: Tab; label: string; icon: typeof Shirt }[] = [
    { id: "laundry", label: "Laundry", icon: Shirt },
    { id: "dishes", label: "Dishes", icon: Utensils },
    { id: "settings", label: "Family & ntfy", icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-20 sm:pb-10">
      {/* Top Header */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
              <Home className="w-5 h-5" />
            </div>
            <span className="font-bold text-slate-900 text-lg tracking-tight">Home Tools</span>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden sm:flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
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
                      ? "bg-white text-blue-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Profile Switcher */}
          <button
            type="button"
            onClick={() => selectUser(null)}
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 pl-1.5 pr-3 py-1 transition"
            title="Switch family profile"
          >
            <span
              className="w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center"
              style={{ backgroundColor: currentUser.avatar_color }}
            >
              {currentUser.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="text-sm font-semibold text-slate-800 max-w-[100px] truncate">
              {currentUser.name}
            </span>
            <span className="text-[11px] text-blue-600 font-semibold">Switch</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 py-6">
        {activeTab === "laundry" && <LaundryView currentUser={currentUser} users={users} />}
        {activeTab === "dishes" && (
          <DishesView
            currentUser={currentUser}
            users={users}
            onRefreshUsers={loadUsers}
          />
        )}
        {activeTab === "settings" && (
          <SettingsView users={users} onRefreshUsers={loadUsers} />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 grid grid-cols-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-xs font-semibold ${
                active ? "text-blue-600" : "text-slate-500"
              }`}
            >
              <Icon className="w-5 h-5" />
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
