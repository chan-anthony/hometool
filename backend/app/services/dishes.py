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


def _to_dish_log_out(log: DishLog) -> DishLogOut:
    return DishLogOut(
        id=log.id,
        user=UserSummary.model_validate(log.user),
        wash_date=log.wash_date,
        meal_type=log.meal_type,  # type: ignore[arg-type]
        note=log.note,
        created_at=log.created_at,
    )


def _build_meal_status(
    meal_type: MealType,
    today: date,
    active_users: list[User],
    counts: dict[int, int],
    last_dates: dict[int, date],
    last_created: dict[int, datetime],
    today_logs: list[DishLog],
) -> DishMealStatusOut:
    raw_entries = []
    for u in active_users:
        actual = counts.get(u.id, 0)
        offset = _get_user_offset(u, meal_type)
        last_d = last_dates.get(u.id)
        joined_at = u.lunch_joined_at if meal_type == "lunch" else u.dinner_joined_at
        raw_entries.append(
            (
                u,
                actual,
                offset,
                actual + offset,
                last_d,
                last_created.get(u.id),
                joined_at or u.created_at,
            )
        )

    raw_entries.sort(
        key=lambda e: (
            e[3],  # effective_count
            0 if e[4] is None else 1,
            e[4] or date.min,
            _to_utc(e[5]),
            _to_utc(e[6]),
            e[0].id,
        )
    )

    leaderboard = [
        DishRotationMemberOut(
            user=UserSummary.model_validate(u),
            rank=idx + 1,
            actual_count=actual,
            count_offset=offset,
            effective_count=effective,
            last_washed_date=last_d,
            days_since_last_wash=(today - last_d).days if last_d is not None else None,
            is_next=(idx == 0),
        )
        for idx, (u, actual, offset, effective, last_d, _, _) in enumerate(raw_entries)
    ]

    valid_today_logs = [log for log in today_logs if log.user is not None]
    return DishMealStatusOut(
        meal_type=meal_type,
        next_dishwasher=leaderboard[0] if leaderboard else None,
        leaderboard=leaderboard,
        today_logged_by=[UserSummary.model_validate(log.user) for log in valid_today_logs],
        today_log=_to_dish_log_out(valid_today_logs[0]) if valid_today_logs else None,
    )


def get_meal_status(db: Session, meal_type: MealType, today: date) -> DishMealStatusOut:
    active_col = User.in_lunch_rotation if meal_type == "lunch" else User.in_dinner_rotation
    active_users = list(db.scalars(select(User).where(active_col.is_(True))).all())
    counts, last_dates, last_created = _get_meal_stats_map(db, meal_type)
    today_logs = list(
        db.scalars(
            select(DishLog)
            .options(joinedload(DishLog.user))
            .where(DishLog.wash_date == today, DishLog.meal_type == meal_type)
            .order_by(DishLog.created_at.desc())
        ).all()
    )
    return _build_meal_status(meal_type, today, active_users, counts, last_dates, last_created, today_logs)


def get_dish_overview(db: Session, today: date) -> DishOverviewResponse:
    # Batch-load both lunch and dinner in 3 queries total (instead of 6)
    all_users = list(db.scalars(select(User)).all())
    stat_rows = db.execute(
        select(
            DishLog.meal_type,
            DishLog.user_id,
            func.count(DishLog.id),
            func.max(DishLog.wash_date),
            func.max(DishLog.created_at),
        ).group_by(DishLog.meal_type, DishLog.user_id)
    ).all()
    today_logs = list(
        db.scalars(
            select(DishLog)
            .options(joinedload(DishLog.user))
            .where(DishLog.wash_date == today)
            .order_by(DishLog.created_at.desc())
        ).all()
    )

    counts: dict[str, dict[int, int]] = {"lunch": {}, "dinner": {}}
    last_dates: dict[str, dict[int, date]] = {"lunch": {}, "dinner": {}}
    last_created: dict[str, dict[int, datetime]] = {"lunch": {}, "dinner": {}}
    for m_type, uid, cnt, max_d, max_at in stat_rows:
        if m_type not in counts:
            continue
        counts[m_type][uid] = int(cnt)
        if max_d is not None:
            last_dates[m_type][uid] = max_d
        if max_at is not None:
            last_created[m_type][uid] = max_at

    logs_by_meal: dict[str, list[DishLog]] = {"lunch": [], "dinner": []}
    for log in today_logs:
        if log.meal_type in logs_by_meal:
            logs_by_meal[log.meal_type].append(log)

    return DishOverviewResponse(
        today=today,
        lunch=_build_meal_status(
            "lunch",
            today,
            [u for u in all_users if u.in_lunch_rotation],
            counts["lunch"],
            last_dates["lunch"],
            last_created["lunch"],
            logs_by_meal["lunch"],
        ),
        dinner=_build_meal_status(
            "dinner",
            today,
            [u for u in all_users if u.in_dinner_rotation],
            counts["dinner"],
            last_dates["dinner"],
            last_created["dinner"],
            logs_by_meal["dinner"],
        ),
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
    return [_to_dish_log_out(log) for log in logs if log.user is not None]
