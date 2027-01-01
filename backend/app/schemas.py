from datetime import date, datetime
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


MealType = Literal["lunch", "dinner"]

_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


class NotifyReminderSlot(BaseModel):
    day_offset: int = Field(default=0, ge=-7, le=0)  # 0 = on washing day, -1 = 1 day before, etc.
    time: str = Field(default="07:00")

    @field_validator("time")
    @classmethod
    def validate_time_hhmm(cls, v: str) -> str:
        clean = v.strip()
        if not _TIME_RE.match(clean):
            raise ValueError("time must be in HH:MM 24-hour format (e.g. 07:00)")
        return clean


class CollectReminderSlot(BaseModel):
    day_offset: int = Field(default=2, ge=0, le=7)  # 0 = same day, 1 = next day, 2 = 2 days after, etc.
    time: str = Field(default="18:00")

    @field_validator("time")
    @classmethod
    def validate_time_hhmm(cls, v: str) -> str:
        clean = v.strip()
        if not _TIME_RE.match(clean):
            raise ValueError("time must be in HH:MM 24-hour format (e.g. 18:00)")
        return clean


def _normalize_reminders(values: list[NotifyReminderSlot]) -> list[NotifyReminderSlot]:
    seen: set[tuple[int, str]] = set()
    unique: list[NotifyReminderSlot] = []
    for item in values:
        key = (item.day_offset, item.time)
        if key not in seen:
            seen.add(key)
            unique.append(item)
    unique.sort(key=lambda r: (r.day_offset, r.time))
    return unique


def _normalize_collect_reminders(values: list[CollectReminderSlot]) -> list[CollectReminderSlot]:
    seen: set[tuple[int, str]] = set()
    unique: list[CollectReminderSlot] = []
    for item in values:
        key = (item.day_offset, item.time)
        if key not in seen:
            seen.add(key)
            unique.append(item)
    unique.sort(key=lambda r: (r.day_offset, r.time))
    return unique


# ---------- User Schemas ----------


class UserCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    avatar_color: Optional[str] = Field(default=None, max_length=20)
    ntfy_topic: Optional[str] = Field(default=None, max_length=120)
    notify_lead_hours: int = Field(default=12, ge=0, le=336)
    notify_reminders: Optional[list[NotifyReminderSlot]] = Field(default=None)
    collect_reminders: Optional[list[CollectReminderSlot]] = Field(default=None)
    booking_reminder_days: Optional[int] = Field(default=None, ge=0, le=30)
    booking_reminder_repeat_days: Optional[int] = Field(default=None, ge=0, le=30)
    booking_reminder_time: str = Field(default="00:00")
    notify_when_next_to_book: bool = False
    notify_when_next_to_book_repeat_daily: bool = False
    include_in_laundry_next_ranking: bool = True
    in_lunch_rotation: bool = True
    in_dinner_rotation: bool = True

    @field_validator("booking_reminder_time")
    @classmethod
    def validate_booking_time_create(cls, v: str) -> str:
        clean = v.strip()
        if not _TIME_RE.match(clean):
            raise ValueError("booking_reminder_time must be in HH:MM 24-hour format")
        return clean

    @field_validator("notify_reminders")
    @classmethod
    def validate_reminders(
        cls, v: Optional[list[NotifyReminderSlot]]
    ) -> Optional[list[NotifyReminderSlot]]:
        if v is None:
            return None
        return _normalize_reminders(v)

    @field_validator("collect_reminders")
    @classmethod
    def validate_collect_reminders(
        cls, v: Optional[list[CollectReminderSlot]]
    ) -> Optional[list[CollectReminderSlot]]:
        if v is None:
            return None
        return _normalize_collect_reminders(v)


class UserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    avatar_color: Optional[str] = Field(default=None, max_length=20)
    ntfy_topic: Optional[str] = Field(default=None, max_length=120)
    notify_lead_hours: Optional[int] = Field(default=None, ge=0, le=336)
    notify_reminders: Optional[list[NotifyReminderSlot]] = Field(default=None)
    collect_reminders: Optional[list[CollectReminderSlot]] = Field(default=None)
    booking_reminder_days: Optional[int] = Field(default=None, ge=0, le=30)
    booking_reminder_repeat_days: Optional[int] = Field(default=None, ge=0, le=30)
    booking_reminder_time: Optional[str] = Field(default=None)
    notify_when_next_to_book: Optional[bool] = None
    notify_when_next_to_book_repeat_daily: Optional[bool] = None
    include_in_laundry_next_ranking: Optional[bool] = None
    in_lunch_rotation: Optional[bool] = None
    in_dinner_rotation: Optional[bool] = None

    @field_validator("booking_reminder_time")
    @classmethod
    def validate_booking_time_update(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        clean = v.strip()
        if not _TIME_RE.match(clean):
            raise ValueError("booking_reminder_time must be in HH:MM 24-hour format")
        return clean

    @field_validator("notify_reminders")
    @classmethod
    def validate_reminders(
        cls, v: Optional[list[NotifyReminderSlot]]
    ) -> Optional[list[NotifyReminderSlot]]:
        if v is None:
            return None
        return _normalize_reminders(v)

    @field_validator("collect_reminders")
    @classmethod
    def validate_collect_reminders(
        cls, v: Optional[list[CollectReminderSlot]]
    ) -> Optional[list[CollectReminderSlot]]:
        if v is None:
            return None
        return _normalize_collect_reminders(v)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    avatar_color: str
    ntfy_topic: Optional[str]
    notify_lead_hours: int
    notify_reminders: list[NotifyReminderSlot] = Field(validation_alias="notify_reminders_values")
    collect_reminders: list[CollectReminderSlot] = Field(validation_alias="collect_reminders_values")
    booking_reminder_days: Optional[int]
    booking_reminder_repeat_days: Optional[int]
    booking_reminder_time: str
    notify_when_next_to_book: bool
    notify_when_next_to_book_repeat_daily: bool
    include_in_laundry_next_ranking: bool
    in_lunch_rotation: bool
    in_dinner_rotation: bool
    lunch_count_offset: int
    dinner_count_offset: int
    created_at: datetime


class UserSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    avatar_color: str


# ---------- Laundry Schemas ----------


class LaundryRequestCreate(BaseModel):
    user_id: int
    target_date: date


class LaundryMarkWashedRequest(BaseModel):
    user_id: int
    target_date: date


class LaundryCandidateOut(BaseModel):
    request_id: int
    user: UserSummary
    status: str  # "assigned" | "waitlisted" | "washed"
    rank: int
    prev_washed_date: Optional[date]
    days_since_prev_wash: Optional[int]
    requested_at: datetime
    washed_at: Optional[datetime]


class LaundryDayOut(BaseModel):
    target_date: date
    state: str  # "open" | "scheduled" | "washed"
    winner: Optional[LaundryCandidateOut]
    candidates: list[LaundryCandidateOut]
    has_conflict: bool


class LaundryCalendarResponse(BaseModel):
    start_date: date
    end_date: date
    days: list[LaundryDayOut]
    user_last_washed: dict[int, Optional[date]]


class LaundryHistoryItem(BaseModel):
    request_id: int
    target_date: date
    user: UserSummary
    washed_at: Optional[datetime]


# ---------- Dishwashing Schemas ----------


class DishLogCreate(BaseModel):
    user_id: int
    wash_date: date
    meal_type: MealType
    note: Optional[str] = Field(default=None, max_length=255)


class DishRotationMemberOut(BaseModel):
    user: UserSummary
    rank: int
    actual_count: int
    count_offset: int
    effective_count: int
    last_washed_date: Optional[date]
    days_since_last_wash: Optional[int]
    is_next: bool


class DishLogOut(BaseModel):
    id: int
    user: UserSummary
    wash_date: date
    meal_type: MealType
    note: Optional[str]
    created_at: datetime


class DishMealStatusOut(BaseModel):
    meal_type: MealType
    next_dishwasher: Optional[DishRotationMemberOut]
    leaderboard: list[DishRotationMemberOut]
    today_logged_by: list[UserSummary]
    today_log: Optional[DishLogOut] = None


class DishOverviewResponse(BaseModel):
    today: date
    lunch: DishMealStatusOut
    dinner: DishMealStatusOut


# ---------- Notification Schemas ----------


class NotificationTestResponse(BaseModel):
    ok: bool
    topic: str
    ntfy_url: str
    detail: str


class AppInfoResponse(BaseModel):
    timezone: str
    ntfy_base_url: str
    current_local_time: str
