import type {
  AppInfo,
  DishLog,
  DishOverviewResponse,
  LaundryCalendarResponse,
  LaundryDay,
  LaundryHistoryItem,
  MealType,
  NotificationTestResponse,
  NotifyReminderSlot,
  User,
} from "../types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) {
        message = body.detail;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  // App Info
  getInfo: () => request<AppInfo>("/api/info"),

  // Users
  listUsers: () => request<User[]>("/api/users"),
  createUser: (payload: {
    name: string;
    avatar_color?: string;
    ntfy_topic?: string | null;
    notify_lead_hours?: number;
    notify_reminders?: NotifyReminderSlot[];
    collect_reminders?: NotifyReminderSlot[];
    booking_reminder_days?: number | null;
    booking_reminder_repeat_days?: number | null;
    booking_reminder_time?: string;
    notify_when_next_to_book?: boolean;
    notify_when_next_to_book_repeat_daily?: boolean;
    include_in_laundry_next_ranking?: boolean;
    in_lunch_rotation?: boolean;
    in_dinner_rotation?: boolean;
  }) =>
    request<User>("/api/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: number,
    payload: {
      name?: string;
      avatar_color?: string;
      ntfy_topic?: string | null;
      notify_lead_hours?: number;
      notify_reminders?: NotifyReminderSlot[];
      collect_reminders?: NotifyReminderSlot[];
      booking_reminder_days?: number | null;
      booking_reminder_repeat_days?: number | null;
      booking_reminder_time?: string;
      notify_when_next_to_book?: boolean;
      notify_when_next_to_book_repeat_daily?: boolean;
      include_in_laundry_next_ranking?: boolean;
      in_lunch_rotation?: boolean;
      in_dinner_rotation?: boolean;
    }
  ) =>
    request<User>(`/api/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteUser: (userId: number) =>
    request<{ deleted: boolean }>(`/api/users/${userId}`, {
      method: "DELETE",
    }),
  testNotification: (userId: number) =>
    request<NotificationTestResponse>(`/api/users/${userId}/test-notification`, {
      method: "POST",
    }),

  // Laundry
  getLaundryCalendar: (startDate: string, endDate: string) =>
    request<LaundryCalendarResponse>(
      `/api/laundry/calendar?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    ),
  requestLaundryDate: (userId: number, targetDate: string) =>
    request<LaundryDay>("/api/laundry/requests", {
      method: "POST",
      body: JSON.stringify({ user_id: userId, target_date: targetDate }),
    }),
  cancelLaundryRequest: (requestId: number) =>
    request<LaundryDay>(`/api/laundry/requests/${requestId}`, {
      method: "DELETE",
    }),
  markLaundryWashed: (userId: number, targetDate: string) =>
    request<LaundryDay>("/api/laundry/mark-washed", {
      method: "POST",
      body: JSON.stringify({ user_id: userId, target_date: targetDate }),
    }),
  unwashLaundryRequest: (requestId: number) =>
    request<LaundryDay>(`/api/laundry/requests/${requestId}/unwash`, {
      method: "POST",
    }),
  getLaundryHistory: (limit = 20) =>
    request<LaundryHistoryItem[]>(`/api/laundry/history?limit=${limit}`),

  // Dishes
  getDishOverview: () => request<DishOverviewResponse>("/api/dishes/overview"),
  getDishLogs: (mealType?: MealType, limit = 50, startDate?: string, endDate?: string) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (mealType) {
      params.set("meal_type", mealType);
    }
    if (startDate) {
      params.set("start_date", startDate);
    }
    if (endDate) {
      params.set("end_date", endDate);
    }
    return request<DishLog[]>(`/api/dishes/logs?${params.toString()}`);
  },
  logDishWash: (payload: {
    user_id: number;
    wash_date: string;
    meal_type: MealType;
    note?: string;
  }) =>
    request<DishLog>("/api/dishes/logs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteDishLog: (logId: number) =>
    request<{ deleted: boolean }>(`/api/dishes/logs/${logId}`, {
      method: "DELETE",
    }),

  // Backup & Restore
  exportBackup: () => request<Record<string, unknown>>("/api/backup/export"),
  restoreBackup: (payload: Record<string, unknown>) =>
    request<{ restored: boolean; counts: Record<string, number> }>("/api/backup/restore", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
