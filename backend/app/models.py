import json
from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    avatar_color: Mapped[str] = mapped_column(String(20), nullable=False, default="#3b82f6")
    ntfy_topic: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    notify_lead_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=12)
    notify_lead_hours_list: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    notify_reminders: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    collect_reminders: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    booking_reminder_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, default=None)
    booking_reminder_repeat_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, default=None)
    booking_reminder_time: Mapped[str] = mapped_column(String(5), nullable=False, default="00:00")
    notify_when_next_to_book: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    notify_when_next_to_book_repeat_daily: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    include_in_laundry_next_ranking: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    in_lunch_rotation: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    in_dinner_rotation: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    lunch_count_offset: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    dinner_count_offset: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    lunch_joined_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    dinner_joined_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    laundry_requests: Mapped[list["LaundryRequest"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    laundry_notifications: Mapped[list["LaundryNotification"]] = relationship(
        cascade="all, delete-orphan"
    )
    dish_logs: Mapped[list["DishLog"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )

    @property
    def notify_reminders_values(self) -> list[dict]:
        """Return sorted list of {'day_offset': int, 'time': 'HH:MM'} reminders (default: 07:00 on washing day)."""
        if self.notify_reminders is not None:
            try:
                parsed = json.loads(self.notify_reminders)
                if isinstance(parsed, list):
                    cleaned: list[dict] = []
                    seen: set[tuple[int, str]] = set()
                    for item in parsed:
                        if not isinstance(item, dict):
                            continue
                        day_offset = int(item.get("day_offset", 0))
                        time_str = str(item.get("time", "07:00"))
                        key = (day_offset, time_str)
                        if key not in seen:
                            seen.add(key)
                            cleaned.append({"day_offset": day_offset, "time": time_str})
                    cleaned.sort(key=lambda r: (r["day_offset"], r["time"]))
                    return cleaned
            except Exception:
                pass
        return [{"day_offset": 0, "time": "07:00"}]

    @property
    def collect_reminders_values(self) -> list[dict]:
        """Return sorted list of {'day_offset': int, 'time': 'HH:MM'} post-wash collect reminders (default: empty)."""
        if self.collect_reminders is not None:
            try:
                parsed = json.loads(self.collect_reminders)
                if isinstance(parsed, list):
                    cleaned: list[dict] = []
                    seen: set[tuple[int, str]] = set()
                    for item in parsed:
                        if not isinstance(item, dict):
                            continue
                        day_offset = int(item.get("day_offset", 2))
                        time_str = str(item.get("time", "18:00"))
                        key = (day_offset, time_str)
                        if key not in seen:
                            seen.add(key)
                            cleaned.append({"day_offset": day_offset, "time": time_str})
                    cleaned.sort(key=lambda r: (r["day_offset"], r["time"]))
                    return cleaned
            except Exception:
                pass
        return []


class LaundryRequest(Base):
    __tablename__ = "laundry_requests"
    __table_args__ = (
        Index("ix_laundry_user_status_date", "user_id", "status", "target_date"),
        Index("ix_laundry_date_status", "target_date", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    washed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="laundry_requests")


class LaundryNotification(Base):
    __tablename__ = "laundry_notifications"
    __table_args__ = (
        Index("ix_laundry_notif_date_user_status", "target_date", "user_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    target_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    lead_hours: Mapped[int] = mapped_column(Integer, nullable=False)
    topic: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="sent")
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class DishLog(Base):
    __tablename__ = "dish_logs"
    __table_args__ = (
        Index("ix_dish_logs_meal_user_date", "meal_type", "user_id", "wash_date"),
        Index("ix_dish_logs_date_meal", "wash_date", "meal_type"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    wash_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    meal_type: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    user: Mapped["User"] = relationship(back_populates="dish_logs")
