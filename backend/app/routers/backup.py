from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import DishLog, LaundryNotification, LaundryRequest, User

router = APIRouter(prefix="/api/backup", tags=["backup"])


class BackupUser(BaseModel):
    id: int
    name: str
    avatar_color: str
    ntfy_topic: Optional[str] = None
    notify_lead_hours: int = 12
    notify_lead_hours_list: Optional[str] = None
    notify_reminders: Optional[str] = None
    collect_reminders: Optional[str] = None
    booking_reminder_days: Optional[int] = None
    booking_reminder_repeat_days: Optional[int] = None
    booking_reminder_time: str = "00:00"
    notify_when_next_to_book: bool = False
    notify_when_next_to_book_repeat_daily: bool = False
    include_in_laundry_next_ranking: bool = True
    in_lunch_rotation: bool = True
    in_dinner_rotation: bool = True
    lunch_count_offset: int = 0
    dinner_count_offset: int = 0
    lunch_joined_at: Optional[datetime] = None
    dinner_joined_at: Optional[datetime] = None
    created_at: datetime


class BackupLaundryRequest(BaseModel):
    id: int
    user_id: int
    target_date: date
    status: str
    created_at: datetime
    washed_at: Optional[datetime] = None


class BackupLaundryNotification(BaseModel):
    id: int
    target_date: date
    user_id: int
    lead_hours: int
    topic: str
    status: str
    error_message: Optional[str] = None
    sent_at: datetime


class BackupDishLog(BaseModel):
    id: int
    user_id: int
    wash_date: date
    meal_type: str
    note: Optional[str] = None
    created_at: datetime


class BackupPayload(BaseModel):
    version: int = Field(default=1, ge=1, le=1)
    exported_at: Optional[datetime] = None
    users: list[BackupUser] = Field(default_factory=list)
    laundry_requests: list[BackupLaundryRequest] = Field(default_factory=list)
    laundry_notifications: list[BackupLaundryNotification] = Field(default_factory=list)
    dish_logs: list[BackupDishLog] = Field(default_factory=list)


class RestoreResponse(BaseModel):
    restored: bool
    counts: dict[str, int]


@router.get("/export")
def export_backup(db: Session = Depends(get_db)) -> JSONResponse:
    settings = get_settings()
    now_local = datetime.now(settings.zoneinfo)

    users = list(db.scalars(select(User).order_by(User.id.asc())).all())
    laundry_reqs = list(db.scalars(select(LaundryRequest).order_by(LaundryRequest.id.asc())).all())
    laundry_notifs = list(
        db.scalars(select(LaundryNotification).order_by(LaundryNotification.id.asc())).all()
    )
    dish_logs = list(db.scalars(select(DishLog).order_by(DishLog.id.asc())).all())

    payload = BackupPayload(
        version=1,
        exported_at=now_local,
        users=[
            BackupUser(
                id=u.id,
                name=u.name,
                avatar_color=u.avatar_color,
                ntfy_topic=u.ntfy_topic,
                notify_lead_hours=u.notify_lead_hours,
                notify_lead_hours_list=u.notify_lead_hours_list,
                notify_reminders=u.notify_reminders,
                collect_reminders=u.collect_reminders,
                booking_reminder_days=u.booking_reminder_days,
                booking_reminder_repeat_days=u.booking_reminder_repeat_days,
                booking_reminder_time=u.booking_reminder_time,
                notify_when_next_to_book=u.notify_when_next_to_book,
                notify_when_next_to_book_repeat_daily=u.notify_when_next_to_book_repeat_daily,
                include_in_laundry_next_ranking=u.include_in_laundry_next_ranking,
                in_lunch_rotation=u.in_lunch_rotation,
                in_dinner_rotation=u.in_dinner_rotation,
                lunch_count_offset=u.lunch_count_offset,
                dinner_count_offset=u.dinner_count_offset,
                lunch_joined_at=u.lunch_joined_at,
                dinner_joined_at=u.dinner_joined_at,
                created_at=u.created_at,
            )
            for u in users
        ],
        laundry_requests=[
            BackupLaundryRequest(
                id=r.id,
                user_id=r.user_id,
                target_date=r.target_date,
                status=r.status,
                created_at=r.created_at,
                washed_at=r.washed_at,
            )
            for r in laundry_reqs
        ],
        laundry_notifications=[
            BackupLaundryNotification(
                id=n.id,
                target_date=n.target_date,
                user_id=n.user_id,
                lead_hours=n.lead_hours,
                topic=n.topic,
                status=n.status,
                error_message=n.error_message,
                sent_at=n.sent_at,
            )
            for n in laundry_notifs
        ],
        dish_logs=[
            BackupDishLog(
                id=d.id,
                user_id=d.user_id,
                wash_date=d.wash_date,
                meal_type=d.meal_type,
                note=d.note,
                created_at=d.created_at,
            )
            for d in dish_logs
        ],
    )

    filename = f"home-tools-backup-{now_local.strftime('%Y%m%d-%H%M%S')}.json"
    return JSONResponse(
        content=payload.model_dump(mode="json"),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _reset_postgres_sequences(db: Session) -> None:
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return
    for table in ("users", "laundry_requests", "laundry_notifications", "dish_logs"):
        db.execute(
            text(
                f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                f"COALESCE((SELECT MAX(id) FROM {table}), 1), "
                f"(SELECT COUNT(*) > 0 FROM {table}))"
            )
        )


@router.post("/restore", response_model=RestoreResponse)
def restore_backup(payload: BackupPayload, db: Session = Depends(get_db)) -> RestoreResponse:
    user_ids = {u.id for u in payload.users}
    if len(user_ids) != len(payload.users):
        raise HTTPException(status_code=400, detail="Duplicate user IDs in backup file")

    for r in payload.laundry_requests:
        if r.user_id not in user_ids:
            raise HTTPException(
                status_code=400,
                detail=f"Laundry request {r.id} references unknown user_id {r.user_id}",
            )
    for n in payload.laundry_notifications:
        if n.user_id not in user_ids:
            raise HTTPException(
                status_code=400,
                detail=f"Laundry notification {n.id} references unknown user_id {n.user_id}",
            )
    for d in payload.dish_logs:
        if d.user_id not in user_ids:
            raise HTTPException(
                status_code=400,
                detail=f"Dish log {d.id} references unknown user_id {d.user_id}",
            )

    try:
        db.execute(delete(LaundryNotification))
        db.execute(delete(LaundryRequest))
        db.execute(delete(DishLog))
        db.execute(delete(User))
        db.flush()

        for u in payload.users:
            db.add(User(**u.model_dump()))
        db.flush()

        for r in payload.laundry_requests:
            db.add(LaundryRequest(**r.model_dump()))
        for n in payload.laundry_notifications:
            db.add(LaundryNotification(**n.model_dump()))
        for d in payload.dish_logs:
            db.add(DishLog(**d.model_dump()))

        db.flush()
        _reset_postgres_sequences(db)
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Failed to restore backup: {exc}") from exc

    return RestoreResponse(
        restored=True,
        counts={
            "users": len(payload.users),
            "laundry_requests": len(payload.laundry_requests),
            "laundry_notifications": len(payload.laundry_notifications),
            "dish_logs": len(payload.dish_logs),
        },
    )
