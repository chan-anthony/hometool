import json
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, utc_now
from app.schemas import NotificationTestResponse, UserCreate, UserOut, UserUpdate
from app.services.dishes import compute_join_offset
from app.services.notifications import send_ntfy_message

router = APIRouter(prefix="/api/users", tags=["users"])

DEFAULT_PALETTE = [
    "#2563eb",  # royal blue
    "#16a34a",  # vivid green
    "#eab308",  # bright yellow
    "#f97316",  # vibrant orange
    "#dc2626",  # bright red
    "#ec4899",  # hot pink
    "#9333ea",  # vivid purple
    "#06b6d4",  # bright cyan
    "#14b8a6",  # teal
    "#84cc16",  # lime green
]


@router.get("", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db)) -> list[User]:
    return list(db.scalars(select(User).order_by(User.id.asc())).all())


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreate, db: Session = Depends(get_db)) -> User:
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Name cannot be empty")

    existing = db.scalar(select(User).where(User.name == clean_name))
    if existing is not None:
        raise HTTPException(status_code=409, detail=f"User '{clean_name}' already exists")

    user_count = db.scalar(select(func.count(User.id))) or 0
    color = payload.avatar_color or DEFAULT_PALETTE[user_count % len(DEFAULT_PALETTE)]
    topic = payload.ntfy_topic.strip() if payload.ntfy_topic else None
    if topic == "":
        topic = None

    now = utc_now()
    lunch_offset = compute_join_offset(db, "lunch", None) if payload.in_lunch_rotation else 0
    dinner_offset = compute_join_offset(db, "dinner", None) if payload.in_dinner_rotation else 0

    if payload.notify_reminders is not None:
        reminders_json = json.dumps([r.model_dump() for r in payload.notify_reminders])
    else:
        reminders_json = json.dumps([{"day_offset": 0, "time": "07:00"}])

    if payload.collect_reminders is not None:
        collect_reminders_json = json.dumps([r.model_dump() for r in payload.collect_reminders])
    else:
        collect_reminders_json = json.dumps([])

    booking_days = (
        payload.booking_reminder_days
        if payload.booking_reminder_days is not None and payload.booking_reminder_days > 0
        else None
    )
    booking_repeat_days = (
        payload.booking_reminder_repeat_days
        if payload.booking_reminder_repeat_days is not None
        and payload.booking_reminder_repeat_days > 0
        else None
    )

    user = User(
        name=clean_name,
        avatar_color=color,
        ntfy_topic=topic,
        notify_lead_hours=payload.notify_lead_hours,
        notify_reminders=reminders_json,
        collect_reminders=collect_reminders_json,
        booking_reminder_days=booking_days,
        booking_reminder_repeat_days=booking_repeat_days,
        booking_reminder_time=payload.booking_reminder_time,
        notify_when_next_to_book=payload.notify_when_next_to_book,
        notify_when_next_to_book_repeat_daily=payload.notify_when_next_to_book_repeat_daily,
        include_in_laundry_next_ranking=payload.include_in_laundry_next_ranking,
        in_lunch_rotation=payload.in_lunch_rotation,
        in_dinner_rotation=payload.in_dinner_rotation,
        lunch_count_offset=lunch_offset,
        dinner_count_offset=dinner_offset,
        lunch_joined_at=now if payload.in_lunch_rotation else None,
        dinner_joined_at=now if payload.in_dinner_rotation else None,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, payload: UserUpdate, db: Session = Depends(get_db)) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    if payload.name is not None:
        clean_name = payload.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Name cannot be empty")
        other = db.scalar(select(User).where(User.name == clean_name, User.id != user_id))
        if other is not None:
            raise HTTPException(status_code=409, detail=f"User '{clean_name}' already exists")
        user.name = clean_name

    if payload.avatar_color is not None:
        user.avatar_color = payload.avatar_color

    if payload.ntfy_topic is not None:
        clean_topic = payload.ntfy_topic.strip()
        user.ntfy_topic = clean_topic if clean_topic else None

    if payload.notify_reminders is not None:
        user.notify_reminders = json.dumps([r.model_dump() for r in payload.notify_reminders])
    if payload.collect_reminders is not None:
        user.collect_reminders = json.dumps([r.model_dump() for r in payload.collect_reminders])
    if payload.notify_lead_hours is not None:
        user.notify_lead_hours = payload.notify_lead_hours
    if "booking_reminder_days" in payload.model_fields_set:
        days = payload.booking_reminder_days
        user.booking_reminder_days = days if days is not None and days > 0 else None
    if "booking_reminder_repeat_days" in payload.model_fields_set:
        rdays = payload.booking_reminder_repeat_days
        user.booking_reminder_repeat_days = rdays if rdays is not None and rdays > 0 else None
    if payload.booking_reminder_time is not None:
        user.booking_reminder_time = payload.booking_reminder_time
    if payload.notify_when_next_to_book is not None:
        user.notify_when_next_to_book = payload.notify_when_next_to_book
    if payload.notify_when_next_to_book_repeat_daily is not None:
        user.notify_when_next_to_book_repeat_daily = payload.notify_when_next_to_book_repeat_daily
    if payload.include_in_laundry_next_ranking is not None:
        user.include_in_laundry_next_ranking = payload.include_in_laundry_next_ranking

    now = utc_now()
    if payload.in_lunch_rotation is not None and payload.in_lunch_rotation != user.in_lunch_rotation:
        if payload.in_lunch_rotation:
            user.lunch_count_offset = compute_join_offset(db, "lunch", user)
            user.lunch_joined_at = now
        user.in_lunch_rotation = payload.in_lunch_rotation

    if payload.in_dinner_rotation is not None and payload.in_dinner_rotation != user.in_dinner_rotation:
        if payload.in_dinner_rotation:
            user.dinner_count_offset = compute_join_offset(db, "dinner", user)
            user.dinner_joined_at = now
        user.in_dinner_rotation = payload.in_dinner_rotation

    db.commit()
    db.refresh(user)
    return user


@router.delete("/{user_id}")
def delete_user(user_id: int, db: Session = Depends(get_db)) -> dict[str, bool]:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    db.delete(user)
    db.commit()
    return {"deleted": True}


@router.post("/{user_id}/test-notification", response_model=NotificationTestResponse)
def test_user_notification(user_id: int, db: Session = Depends(get_db)) -> NotificationTestResponse:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if not user.ntfy_topic:
        raise HTTPException(status_code=400, detail="Please set an ntfy topic for this user first")

    ok, url, detail = send_ntfy_message(
        topic=user.ntfy_topic,
        title="家庭小工具測試通知",
        message=f"Hi {user.name}！你的 ntfy 推播通知運作正常。",
        tags="white_check_mark,house",
    )
    return NotificationTestResponse(ok=ok, topic=user.ntfy_topic, ntfy_url=url, detail=detail)
