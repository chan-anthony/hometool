from bisect import bisect_left
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.config import get_settings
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


def create_laundry_request(
    db: Session,
    user_id: int,
    target_date: date,
    notification_sender=None,
    today: Optional[date] = None,
) -> LaundryRequest:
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

    prev_day = get_laundry_day(db, target_date)
    prev_winner_id = (
        prev_day.winner.user.id
        if prev_day.state == "scheduled" and prev_day.winner is not None
        else None
    )

    req = LaundryRequest(user_id=user_id, target_date=target_date, status="active")
    db.add(req)
    db.commit()
    db.refresh(req)

    if today is None:
        today = datetime.now(get_settings().zoneinfo).date()

    if prev_winner_id is not None and prev_winner_id != user_id and target_date >= today:
        new_day = get_laundry_day(db, target_date)
        if new_day.winner is not None and new_day.winner.user.id == user_id:
            displaced_user = db.get(User, prev_winner_id)
            if displaced_user is not None:
                from app.services.notifications import (
                    send_laundry_displaced_notification,
                    send_ntfy_message,
                )

                sender_fn = notification_sender or send_ntfy_message
                send_laundry_displaced_notification(
                    db=db,
                    displaced_user=displaced_user,
                    new_winner_name=user.name,
                    target_date=target_date,
                    sender=sender_fn,
                )

    return req


def _sort_by_priority(
    reqs: list[LaundryRequest],
    ref_date: date,
    washed_dates_by_user: dict[int, list[date]],
) -> list[LaundryRequest]:
    def _key(r: LaundryRequest):
        prev_d = _prev_washed_before(washed_dates_by_user.get(r.user_id, []), ref_date)
        return (0 if prev_d is None else 1, prev_d or date.min, _to_utc(r.created_at), r.id)

    return sorted(reqs, key=_key)


def _delay_pending_schedules_after_wash(
    db: Session,
    washed_date: date,
    washer_id: int,
    today: Optional[date] = None,
) -> list[tuple[LaundryRequest, date, date]]:
    """
    When someone marks `washed_date` as washed, enforce at least 1 rest day (+2 days spacing)
    between consecutive upcoming laundry dates:
    - Any schedule strictly before `today` is already in the past and is NEVER rescheduled.
    - `washed_date` and `washed_date + 1 day` are blocked, so the next wash is `>= washed_date + 2`.
    - Each subsequent rescheduled appointment also enforces `+2 days` spacing so consecutive
      schedules (e.g. A2 on Dec 3, A3 on Dec 5, A4 on Dec 7 after A1 washes Dec 2) all shift
      together to Dec 4, Dec 6, Dec 8.
    - Once an appointment already satisfies `target_date >= min_next_date`, the cascade stops,
      making undo + re-mark on the same date completely idempotent.
    Returns a list of (request, old_date, new_date) for affected requests.
    """
    if today is None:
        today = datetime.now(get_settings().zoneinfo).date()

    min_next_date = washed_date + timedelta(days=2)
    min_eligible_date = max(washed_date, today)

    pending = list(
        db.scalars(
            select(LaundryRequest)
            .options(joinedload(LaundryRequest.user))
            .where(
                LaundryRequest.target_date >= min_eligible_date,
                LaundryRequest.status == "active",
            )
        ).all()
    )
    if not pending:
        return []

    washed_dates_by_user = _load_washed_dates_by_user(db)
    future_washed_dates = list(
        db.scalars(
            select(LaundryRequest.target_date).where(
                LaundryRequest.target_date >= min_next_date,
                LaundryRequest.status == "washed",
            )
        ).all()
    )
    # Any already-washed future date W blocks W and W + 1 day
    blocked_dates: set[date] = set()
    for w_date in future_washed_dates:
        blocked_dates.add(w_date)
        blocked_dates.add(w_date + timedelta(days=1))

    # Order all pending requests by original date, then by longest-since-last-wash priority
    by_orig_date: dict[date, list[LaundryRequest]] = defaultdict(list)
    for req in pending:
        by_orig_date[req.target_date].append(req)

    ordered_pending: list[LaundryRequest] = []
    for orig_date in sorted(by_orig_date.keys()):
        day_reqs = by_orig_date[orig_date]
        if len(day_reqs) > 1:
            day_reqs = _sort_by_priority(day_reqs, orig_date, washed_dates_by_user)
        ordered_pending.extend(day_reqs)

    rescheduled: list[tuple[LaundryRequest, date, date]] = []

    for req in ordered_pending:
        if req.target_date >= min_next_date and req.target_date not in blocked_dates:
            break

        old_date = req.target_date
        new_date = max(old_date, min_next_date)
        while new_date in blocked_dates:
            new_date += timedelta(days=1)

        req.target_date = new_date
        rescheduled.append((req, old_date, new_date))
        min_next_date = new_date + timedelta(days=2)

    return rescheduled


def mark_laundry_washed(
    db: Session,
    user_id: int,
    target_date: date,
    notification_sender=None,
    today: Optional[date] = None,
) -> LaundryRequest:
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

    db.flush()
    rescheduled = _delay_pending_schedules_after_wash(db, target_date, user_id, today=today)
    db.commit()
    db.refresh(req)

    if rescheduled:
        from app.services.notifications import (
            send_laundry_rescheduled_notification,
            send_ntfy_message,
        )

        sender_fn = notification_sender or send_ntfy_message
        for moved_req, old_date, new_date in rescheduled:
            affected_user = moved_req.user or db.get(User, moved_req.user_id)
            if affected_user is not None:
                send_laundry_rescheduled_notification(
                    db=db,
                    affected_user=affected_user,
                    washer_name=user.name,
                    washed_date=target_date,
                    old_date=old_date,
                    new_date=new_date,
                    sender=sender_fn,
                    today=today,
                )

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
