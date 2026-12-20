from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


MealType = Literal["lunch", "dinner"]


# ---------- User Schemas ----------


class UserCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    avatar_color: Optional[str] = Field(default=None, max_length=20)
    ntfy_topic: Optional[str] = Field(default=None, max_length=120)
    notify_lead_hours: int = Field(default=12, ge=0, le=336)
    in_lunch_rotation: bool = True
    in_dinner_rotation: bool = True


class UserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    avatar_color: Optional[str] = Field(default=None, max_length=20)
    ntfy_topic: Optional[str] = Field(default=None, max_length=120)
    notify_lead_hours: Optional[int] = Field(default=None, ge=0, le=336)
    in_lunch_rotation: Optional[bool] = None
    in_dinner_rotation: Optional[bool] = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    avatar_color: str
    ntfy_topic: Optional[str]
    notify_lead_hours: int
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


class DishMealStatusOut(BaseModel):
    meal_type: MealType
    next_dishwasher: Optional[DishRotationMemberOut]
    leaderboard: list[DishRotationMemberOut]
    today_logged_by: list[UserSummary]


class DishOverviewResponse(BaseModel):
    today: date
    lunch: DishMealStatusOut
    dinner: DishMealStatusOut


class DishLogOut(BaseModel):
    id: int
    user: UserSummary
    wash_date: date
    meal_type: MealType
    note: Optional[str]
    created_at: datetime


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
