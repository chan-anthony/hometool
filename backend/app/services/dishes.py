from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models import DishLog, User
from app.schemas import (
    DishLogOut,
    DishMealStatusOut,
    DishOverviewResponse,
    DishRotationMemberOut,
    MealType,
    UserSummary,
)


def _to_utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.min.replace(tzinfo=timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _get_meal_stats_map(
    db: Session, meal_type: MealType
) -> tuple[dict[int, int], dict[int, date], dict[int, datetime]]:
    rows = db.execute(
        select(
            DishLog.user_id,
            func.count(DishLog.id),
            func.max(DishLog.wash_date),
            func.max(DishLog.created_at),
        )
        .where(DishLog.meal_type == meal_type)
        .group_by(DishLog.user_id)
    ).all()

    counts: dict[int, int] = {}
    last_dates: dict[int, date] = {}
    last_created: dict[int, datetime] = {}
    for user_id, cnt, max_date, max_created in rows:
        counts[user_id] = int(cnt)
        if max_date is not None:
            last_dates[user_id] = max_date
        if max_created is not None:
            last_created[user_id] = max_created
    return counts, last_dates, last_created


def _get_user_offset(user: User, meal_type: MealType) -> int:
    return user.lunch_count_offset if meal_type == "lunch" else user.dinner_count_offset


def compute_join_offset(
    db: Session,
    meal_type: MealType,
    joining_user: Optional[User] = None,
) -> int:
    """Match the current active group's minimum effective count so late joiners don't wash consecutively."""
    active_col = User.in_lunch_rotation if meal_type == "lunch" else User.in_dinner_rotation
    stmt = select(User).where(active_col.is_(True))
    if joining_user is not None and joining_user.id is not None:
        stmt = stmt.where(User.id != joining_user.id)

    other_active_users = list(db.scalars(stmt).all())
    if not other_active_users:
        if joining_user is not None:
            return _get_user_offset(joining_user, meal_type)
        return 0

    counts, _, _ = _get_meal_stats_map(db, meal_type)
    min_effective = min(
        counts.get(u.id, 0) + _get_user_offset(u, meal_type)
        for u in other_active_users
    )

    if joining_user is None or joining_user.id is None:
        return max(min_effective, 0)

    user_actual = counts.get(joining_user.id, 0)
    existing_offset = _get_user_offset(joining_user, meal_type)
    needed_offset = min_effective - user_actual
    return max(existing_offset, needed_offset, 0)


def get_meal_status(db: Session, meal_type: MealType, today: date) -> DishMealStatusOut:
    active_col = User.in_lunch_rotation if meal_type == "lunch" else User.in_dinner_rotation
    active_users = list(db.scalars(select(User).where(active_col.is_(True))).all())

    counts, last_dates, last_created = _get_meal_stats_map(db, meal_type)

    # Also compute exact last created_at on each user's most recent wash_date for deterministic tie-breaking
    raw_entries = []
    for u in active_users:
        actual = counts.get(u.id, 0)
        offset = _get_user_offset(u, meal_type)
        effective = actual + offset
        last_d = last_dates.get(u.id)
        last_at = last_created.get(u.id)
        joined_at = u.lunch_joined_at if meal_type == "lunch" else u.dinner_joined_at
        raw_entries.append(
            {
                "user": u,
                "actual_count": actual,
                "count_offset": offset,
                "effective_count": effective,
                "last_washed_date": last_d,
                "last_washed_at": last_at,
                "joined_at": joined_at or u.created_at,
            }
        )

    raw_entries.sort(
        key=lambda e: (
            e["effective_count"],
            0 if e["last_washed_date"] is None else 1,
            e["last_washed_date"] or date.min,
            _to_utc(e["last_washed_at"]),
            _to_utc(e["joined_at"]),
            e["user"].id,
        )
    )

    leaderboard: list[DishRotationMemberOut] = []
    for idx, entry in enumerate(raw_entries):
        last_d = entry["last_washed_date"]
        days_since = (today - last_d).days if last_d is not None else None
        leaderboard.append(
            DishRotationMemberOut(
                user=UserSummary.model_validate(entry["user"]),
                rank=idx + 1,
                actual_count=entry["actual_count"],
                count_offset=entry["count_offset"],
                effective_count=entry["effective_count"],
                last_washed_date=last_d,
                days_since_last_wash=days_since,
                is_next=(idx == 0),
            )
        )

    today_logs = list(
        db.scalars(
            select(DishLog)
            .options(joinedload(DishLog.user))
            .where(DishLog.wash_date == today, DishLog.meal_type == meal_type)
            .order_by(DishLog.created_at.desc())
        ).all()
    )
    today_users = [UserSummary.model_validate(log.user) for log in today_logs if log.user is not None]
    primary_today_log = (
        DishLogOut(
            id=today_logs[0].id,
            user=UserSummary.model_validate(today_logs[0].user),
            wash_date=today_logs[0].wash_date,
            meal_type=today_logs[0].meal_type,  # type: ignore[arg-type]
            note=today_logs[0].note,
            created_at=today_logs[0].created_at,
        )
        if today_logs and today_logs[0].user is not None
        else None
    )

    return DishMealStatusOut(
        meal_type=meal_type,
        next_dishwasher=leaderboard[0] if leaderboard else None,
        leaderboard=leaderboard,
        today_logged_by=today_users,
        today_log=primary_today_log,
    )


def get_dish_overview(db: Session, today: date) -> DishOverviewResponse:
    return DishOverviewResponse(
        today=today,
        lunch=get_meal_status(db, "lunch", today),
        dinner=get_meal_status(db, "dinner", today),
    )


def list_dish_logs(
    db: Session,
    meal_type: Optional[MealType] = None,
    limit: int = 50,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> list[DishLogOut]:
    stmt = (
        select(DishLog)
        .options(joinedload(DishLog.user))
        .order_by(DishLog.wash_date.desc(), DishLog.created_at.desc())
    )
    if meal_type is not None:
        stmt = stmt.where(DishLog.meal_type == meal_type)
    if start_date is not None:
        stmt = stmt.where(DishLog.wash_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(DishLog.wash_date <= end_date)
    stmt = stmt.limit(limit)

    logs = list(db.scalars(stmt).all())
    return [
        DishLogOut(
            id=log.id,
            user=UserSummary.model_validate(log.user),
            wash_date=log.wash_date,
            meal_type=log.meal_type,  # type: ignore[arg-type]
            note=log.note,
            created_at=log.created_at,
        )
        for log in logs
        if log.user is not None
    ]
