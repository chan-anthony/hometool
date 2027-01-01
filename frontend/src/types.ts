export type MealType = "lunch" | "dinner";

export interface NotifyReminderSlot {
  day_offset: number; // 0 = same day, negative = days before, positive = days after
  time: string; // "HH:MM"
}

export interface User {
  id: number;
  name: string;
  avatar_color: string;
  ntfy_topic: string | null;
  notify_lead_hours: number;
  notify_reminders: NotifyReminderSlot[];
  collect_reminders: NotifyReminderSlot[];
  booking_reminder_days: number | null;
  booking_reminder_repeat_days: number | null;
  booking_reminder_time: string;
  notify_when_next_to_book: boolean;
  notify_when_next_to_book_repeat_daily: boolean;
  include_in_laundry_next_ranking: boolean;
  in_lunch_rotation: boolean;
  in_dinner_rotation: boolean;
  lunch_count_offset: number;
  dinner_count_offset: number;
  created_at: string;
}

export interface UserSummary {
  id: number;
  name: string;
  avatar_color: string;
}

export interface LaundryCandidate {
  request_id: number;
  user: UserSummary;
  status: "assigned" | "waitlisted" | "washed";
  rank: number;
  prev_washed_date: string | null;
  days_since_prev_wash: number | null;
  requested_at: string;
  washed_at: string | null;
}

export interface LaundryDay {
  target_date: string;
  state: "open" | "scheduled" | "washed";
  winner: LaundryCandidate | null;
  candidates: LaundryCandidate[];
  has_conflict: boolean;
}

export interface LaundryCalendarResponse {
  start_date: string;
  end_date: string;
  days: LaundryDay[];
  user_last_washed: Record<string, string | null>;
}

export interface LaundryHistoryItem {
  request_id: number;
  target_date: string;
  user: UserSummary;
  washed_at: string | null;
}

export interface DishRotationMember {
  user: UserSummary;
  rank: number;
  actual_count: number;
  count_offset: number;
  effective_count: number;
  last_washed_date: string | null;
  days_since_last_wash: number | null;
  is_next: boolean;
}

export interface DishMealStatus {
  meal_type: MealType;
  next_dishwasher: DishRotationMember | null;
  leaderboard: DishRotationMember[];
  today_logged_by: UserSummary[];
  today_log: DishLog | null;
}

export interface DishOverviewResponse {
  today: string;
  lunch: DishMealStatus;
  dinner: DishMealStatus;
}

export interface DishLog {
  id: number;
  user: UserSummary;
  wash_date: string;
  meal_type: MealType;
  note: string | null;
  created_at: string;
}

export interface NotificationTestResponse {
  ok: boolean;
  topic: string;
  ntfy_url: string;
  detail: string;
}

export interface AppInfo {
  timezone: string;
  ntfy_base_url: string;
  current_local_time: string;
}
