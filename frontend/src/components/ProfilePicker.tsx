import { useState, type FormEvent } from "react";
import { Home, Plus, UserPlus } from "lucide-react";
import type { User } from "../types";

interface ProfilePickerProps {
  users: User[];
  onSelect: (user: User) => void;
  onCreateUser: (name: string) => Promise<void>;
}

export function ProfilePicker({ users, onSelect, onCreateUser }: ProfilePickerProps) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreateUser(trimmed);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add member");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-lg border border-slate-200 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
            <Home className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Home Tools</h1>
            <p className="text-sm text-slate-500">Pick your profile to continue (no PIN needed)</p>
          </div>
        </div>

        {users.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-6">
            {users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelect(u)}
                className="group flex flex-col items-center gap-2 p-4 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition text-center"
              >
                <div
                  className="w-14 h-14 rounded-full text-white text-xl font-bold flex items-center justify-center shadow-sm group-hover:scale-105 transition"
                  style={{ backgroundColor: u.avatar_color }}
                >
                  {u.name.slice(0, 2).toUpperCase()}
                </div>
                <span className="font-semibold text-slate-800 truncate w-full">{u.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-xl bg-blue-50 border border-blue-100 p-4 text-sm text-blue-900">
            Welcome! Add your first family member below to start tracking laundry and dishes.
          </div>
        )}

        <form onSubmit={handleAdd} className="mt-6 pt-6 border-t border-slate-100">
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
            <span className="inline-flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              Add Family Member
            </span>
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Mom, Dad, Anthony"
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              disabled={submitting}
            />
            <button
              type="submit"
              disabled={submitting || !name.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </form>
      </div>
    </div>
  );
}
