from bisect import bisect_left
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import LaundryRequest, User, utc_now
from app.schemas import (
    LaundryCalendarResponse,
    LaundryCandidateOut,
    LaundryDayOut,
    LaundryHistoryItem,
    UserSummary,
)


def _to_utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.min.replace(tzinfo=timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _load_washed_dates_by_user(db: Session) -> dict[int, list[date]]:
    rows = db.execute(
        select(LaundryRequest.user_id, LaundryRequest.target_date)
        .where(LaundryRequest.status == "washed")
        .order_by(LaundryRequest.target_date.asc())
    ).all()
    by_user: dict[int, list[date]] = defaultdict(list)
    for user_id, target_date in rows:
        by_user[user_id].append(target_date)
    return by_user


def _prev_washed_before(washed_dates: list[date], target_date: date) -> Optional[date]:
    if not washed_dates:
        return None
    idx = bisect_left(washed_dates, target_date)
    if idx == 0:
        return None
    return washed_dates[idx - 1]


def resolve_laundry_day(
    target_date: date,
    day_requests: list[LaundryRequest],
    washed_dates_by_user: dict[int, list[date]],
) -> LaundryDayOut:
    washed_reqs = [r for r in day_requests if r.status == "washed"]
    active_reqs = [r for r in day_requests if r.status == "active"]

    if washed_reqs:
        # Confirmed washed entry takes ownership of this date
        washed_reqs.sort(key=lambda r: (_to_utc(r.washed_at), r.id))
        primary = washed_reqs[0]
        candidates: list[LaundryCandidateOut] = []

        prev_d = _prev_washed_before(washed_dates_by_user.get(primary.user_id, []), target_date)
        days_since = (target_date - prev_d).days if prev_d is not None else None
        winner_out = LaundryCandidateOut(
            request_id=primary.id,
            user=UserSummary.model_validate(primary.user),
            status="washed",
            rank=1,
            prev_washed_date=prev_d,
            days_since_prev_wash=days_since,
            requested_at=primary.created_at,
            washed_at=primary.washed_at,
        )
        candidates.append(winner_out)

        # Include any leftover unfulfilled active requests transparently
        active_reqs.sort(key=lambda r: (_to_utc(r.created_at), r.id))
        for idx, req in enumerate(active_reqs, start=2):
            p_date = _prev_washed_before(washed_dates_by_user.get(req.user_id, []), target_date)
            candidates.append(
                LaundryCandidateOut(
                    request_id=req.id,
                    user=UserSummary.model_validate(req.user),
                    status="waitlisted",
                    rank=idx,
                    prev_washed_date=p_date,
                    days_since_prev_wash=(target_date - p_date).days if p_date is not None else None,
                    requested_at=req.created_at,
                    washed_at=req.washed_at,
                )
            )

        return LaundryDayOut(
            target_date=target_date,
            state="washed",
            winner=winner_out,
            candidates=candidates,
            has_conflict=len(active_reqs) > 0,
        )

    if not active_reqs:
        return LaundryDayOut(
            target_date=target_date,
            state="open",
            winner=None,
            candidates=[],
            has_conflict=False,
        )

    # Sort active requests by longest time since previous washed date:
    # 1. Never washed (prev_date is None) has highest priority
    # 2. Oldest prev_washed_date wins
    # 3. Earliest request timestamp breaks exact ties
    scored: list[tuple[LaundryRequest, Optional[date]]] = [
        (req, _prev_washed_before(washed_dates_by_user.get(req.user_id, []), target_date))
        for req in active_reqs
    ]
    scored.sort(
        key=lambda pair: (
            0 if pair[1] is None else 1,
            pair[1] or date.min,
            _to_utc(pair[0].created_at),
            pair[0].id,
        )
    )

    candidates = []
    for idx, (req, prev_d) in enumerate(scored):
        days_since = (target_date - prev_d).days if prev_d is not None else None
        candidates.append(
            LaundryCandidateOut(
                request_id=req.id,
                user=UserSummary.model_validate(req.user),
                status="assigned" if idx == 0 else "waitlisted",
                rank=idx + 1,
                prev_washed_date=prev_d,
                days_since_prev_wash=days_since,
                requested_at=req.created_at,
                washed_at=req.washed_at,
            )
        )

    return LaundryDayOut(
        target_date=target_date,
        state="scheduled",
        winner=candidates[0],
        candidates=candidates,
        has_conflict=len(candidates) > 1,
    )


def get_laundry_calendar(db: Session, start_date: date, end_date: date) -> LaundryCalendarResponse:
    washed_dates_by_user = _load_washed_dates_by_user(db)

    requests = list(
        db.scalars(
            select(LaundryRequest)
            .options(joinedload(LaundryRequest.user))
            .where(
                LaundryRequest.target_date >= start_date,
                LaundryRequest.target_date <= end_date,
                LaundryRequest.status.in_(["active", "washed"]),
            )
        ).all()
    )

    by_date: dict[date, list[LaundryRequest]] = defaultdict(list)
    for req in requests:
        by_date[req.target_date].append(req)

    days: list[LaundryDayOut] = []
    cur = start_date
    while cur <= end_date:
        days.append(resolve_laundry_day(cur, by_date.get(cur, []), washed_dates_by_user))
        cur += timedelta(days=1)

    all_users = list(db.scalars(select(User)).all())
    user_last_washed: dict[int, Optional[date]] = {}
    for u in all_users:
        dates = washed_dates_by_user.get(u.id, [])
        user_last_washed[u.id] = dates[-1] if dates else None

    return LaundryCalendarResponse(
        start_date=start_date,
        end_date=end_date,
        days=days,
        user_last_washed=user_last_washed,
    )


def get_laundry_day(db: Session, target_date: date) -> LaundryDayOut:
    washed_dates_by_user = _load_washed_dates_by_user(db)
    requests = list(
        db.scalars(
            select(LaundryRequest)
            .options(joinedload(LaundryRequest.user))
            .where(
                LaundryRequest.target_date == target_date,
                LaundryRequest.status.in_(["active", "washed"]),
            )
        ).all()
    )
    return resolve_laundry_day(target_date, requests, washed_dates_by_user)


def create_laundry_request(db: Session, user_id: int, target_date: date) -> LaundryRequest:
    user = db.get(User, user_id)
    if user is None:
        raise ValueError("User not found")

    already_washed = db.scalar(
        select(LaundryRequest)
        .options(joinedload(LaundryRequest.user))
        .where(
            LaundryRequest.target_date == target_date,
            LaundryRequest.status == "washed",
        )
    )
    if already_washed is not None:
        raise LookupError(f"This date was already washed by {already_washed.user.name}")

    existing = db.scalar(
        select(LaundryRequest).where(
            LaundryRequest.user_id == user_id,
            LaundryRequest.target_date == target_date,
            LaundryRequest.status.in_(["active", "washed"]),
        )
    )
    if existing is not None:
        raise LookupError("You already marked this date")

    req = LaundryRequest(user_id=user_id, target_date=target_date, status="active")
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def mark_laundry_washed(db: Session, user_id: int, target_date: date) -> LaundryRequest:
    user = db.get(User, user_id)
    if user is None:
        raise ValueError("User not found")

    already_washed = db.scalar(
        select(LaundryRequest)
        .options(joinedload(LaundryRequest.user))
        .where(
            LaundryRequest.target_date == target_date,
            LaundryRequest.status == "washed",
        )
    )
    if already_washed is not None and already_washed.user_id != user_id:
        raise LookupError(f"This date was already marked washed by {already_washed.user.name}")
    if already_washed is not None and already_washed.user_id == user_id:
        return already_washed

    req = db.scalar(
        select(LaundryRequest).where(
            LaundryRequest.user_id == user_id,
            LaundryRequest.target_date == target_date,
            LaundryRequest.status == "active",
        )
    )
    if req is None:
        req = LaundryRequest(
            user_id=user_id,
            target_date=target_date,
            status="washed",
            washed_at=utc_now(),
        )
        db.add(req)
    else:
        req.status = "washed"
        req.washed_at = utc_now()

    db.commit()
    db.refresh(req)
    return req


def list_laundry_history(db: Session, limit: int = 30) -> list[LaundryHistoryItem]:
    rows = list(
        db.scalars(
            select(LaundryRequest)
            .options(joinedload(LaundryRequest.user))
            .where(LaundryRequest.status == "washed")
            .order_by(LaundryRequest.target_date.desc(), LaundryRequest.washed_at.desc())
            .limit(limit)
        ).all()
    )
    return [
        LaundryHistoryItem(
            request_id=r.id,
            target_date=r.target_date,
            user=UserSummary.model_validate(r.user),
            washed_at=r.washed_at,
        )
        for r in rows
    ]
