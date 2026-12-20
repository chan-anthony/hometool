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
    dish_logs: Mapped[list["DishLog"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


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
