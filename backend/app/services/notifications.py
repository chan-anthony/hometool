import base64
import logging
from datetime import date, datetime, timedelta
from typing import Optional

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import LaundryNotification, LaundryRequest, User, utc_now
from app.services.laundry import get_laundry_calendar

logger = logging.getLogger(__name__)

_WEEKDAYS_SHORT_ZH = ("一", "二", "三", "四", "五", "六", "日")


def _short_date_zh(d: date) -> str:
    return f"{d.month}/{d.day} ({_WEEKDAYS_SHORT_ZH[d.weekday()]})"


def _encode_header_value(value: str) -> str:
    try:
        value.encode("ascii")
        return value
    except UnicodeEncodeError:
        b64 = base64.b64encode(value.encode("utf-8")).decode("ascii")
        return f"=?UTF-8?B?{b64}?="


def send_ntfy_message(
    topic: str,
    title: str,
    message: str,
    tags: str = "shirt,calendar",
    priority: str = "default",
) -> tuple[bool, str, str]:
    settings = get_settings()
    base = settings.ntfy_base_url.rstrip("/")
    clean_topic = topic.strip().lstrip("/")
    url = f"{base}/{clean_topic}"

    headers = {
        "Title": _encode_header_value(title),
        "Tags": tags,
        "Priority": priority,
    }
    if settings.ntfy_token:
        headers["Authorization"] = f"Bearer {settings.ntfy_token}"

    try:
        with httpx.Client(timeout=4.0) as client:
            resp = client.post(url, content=message.encode("utf-8"), headers=headers)
        if 200 <= resp.status_code < 300:
            return True, url, "Notification sent"
        return False, url, f"ntfy returned HTTP {resp.status_code}: {resp.text[:200]}"
    except Exception as exc:
        return False, url, f"Failed to reach ntfy: {exc}"


def send_laundry_rescheduled_notification(
    db: Session,
    affected_user: User,
    washer_name: str,
    washed_date: date,
    old_date: date,
    new_date: date,
    sender=send_ntfy_message,
    today: Optional[date] = None,
) -> bool:
    """Push an ntfy notification informing an affected user of their new washing date."""
    if not affected_user.ntfy_topic:
        return False

    if today is None:
        today = datetime.now(get_settings().zoneinfo).date()

    days_after = (new_date - today).days
    if days_after <= 0:
        days_text = "今天"
    else:
        days_text = f"{days_after} 天後"

    title = "🧺 洗衣日期已順延"
    body = (
        f"📅 {_short_date_zh(old_date)} → {_short_date_zh(new_date)}（{days_text}）\n"
        f"原因：{washer_name} 已於 {_short_date_zh(washed_date)} 洗衫"
    )

    ok, _, detail = sender(
        topic=affected_user.ntfy_topic,
        title=title,
        message=body,
        tags="shirt,calendar,arrows_counterclockwise",
    )

    record = LaundryNotification(
        target_date=new_date,
        user_id=affected_user.id,
        lead_hours=0,
        topic=affected_user.ntfy_topic,
        status="reschedule_sent" if ok else "reschedule_failed",
        error_message=None if ok else detail,
        sent_at=utc_now(),
    )
    db.add(record)
    db.commit()

    if ok:
        logger.info(
            "Sent reschedule notice to %s (%s -> %s)",
            affected_user.name,
            old_date,
            new_date,
        )
    else:
        logger.warning(
            "Failed reschedule notice to %s (%s -> %s): %s",
            affected_user.name,
            old_date,
            new_date,
            detail,
        )
    return ok


def check_and_send_due_laundry_notifications(
    db: Session,
    now_local: Optional[datetime] = None,
    sender=send_ntfy_message,
) -> int:
    """Check upcoming assigned laundry dates (anchored at 00:00 local time) and send due ntfy reminders."""
    settings = get_settings()
    tz = settings.zoneinfo
    if now_local is None:
        now_local = datetime.now(tz)
    elif now_local.tzinfo is None:
        now_local = now_local.replace(tzinfo=tz)
    else:
        now_local = now_local.astimezone(tz)

    today = now_local.date()
    end_date = today + timedelta(days=14)
    calendar = get_laundry_calendar(db, today, end_date)

    scheduled_days = [d for d in calendar.days if d.state == "scheduled" and d.winner is not None]
    sent_count = 0
    if scheduled_days:
        # Batch-load winner users and already-sent notifications to avoid N+1 queries
        winner_ids = {d.winner.user.id for d in scheduled_days if d.winner is not None}
        users_by_id = {
            u.id: u
            for u in db.scalars(select(User).where(User.id.in_(winner_ids))).all()
        }
        sent_keys = set(
            db.execute(
                select(
                    LaundryNotification.target_date,
                    LaundryNotification.user_id,
                    LaundryNotification.lead_hours,
                ).where(
                    LaundryNotification.target_date >= today,
                    LaundryNotification.target_date <= end_date,
                    LaundryNotification.user_id.in_(winner_ids),
                    LaundryNotification.status == "sent",
                )
            ).all()
        )

        pending_records: list[LaundryNotification] = []

        for day in scheduled_days:
            assert day.winner is not None
            winner_user = users_by_id.get(day.winner.user.id)
            if winner_user is None or not winner_user.ntfy_topic:
                continue

            day_start = datetime(
                day.target_date.year,
                day.target_date.month,
                day.target_date.day,
                0,
                0,
                0,
                tzinfo=tz,
            )
            day_end = day_start + timedelta(days=1)

            reminders = winner_user.notify_reminders_values
            same_day_seen = 0

            for rem in reminders:
                day_offset = int(rem["day_offset"])
                hh_str, mm_str = rem["time"].split(":")
                hour, minute = int(hh_str), int(mm_str)
                slot_key = day_offset * 1440 + hour * 60 + minute

                is_followup = day_offset == 0 and same_day_seen > 0
                if day_offset == 0:
                    same_day_seen += 1

                trigger_date = day.target_date + timedelta(days=day_offset)
                trigger_dt = datetime(
                    trigger_date.year,
                    trigger_date.month,
                    trigger_date.day,
                    hour,
                    minute,
                    0,
                    tzinfo=tz,
                )
                # Before-day reminders must stop once the washing day itself begins (00:00),
                # so "tomorrow is your wash day" is never pushed on the washing day itself.
                slot_window_end = day_start if day_offset < 0 else day_end
                if not (trigger_dt <= now_local < slot_window_end):
                    continue

                notif_key = (day.target_date, winner_user.id, slot_key)
                if notif_key in sent_keys:
                    continue

                if day_offset < 0:
                    days_before = abs(day_offset)
                    title = f"洗衫提醒：{day.target_date.isoformat()}"
                    day_zh = "明天" if days_before == 1 else f"{days_before} 天後"
                    body = f"{day_zh}係你洗衫日！"
                elif is_followup:
                    title = "再次提醒：今日洗衫"
                    body = "如果洗完衫，記得標記已洗喔～"
                else:
                    title = f"今日洗衫：{day.target_date.isoformat()}"
                    body = "記得洗衫，洗完標記已洗。"

                ok, _, detail = sender(
                    topic=winner_user.ntfy_topic,
                    title=title,
                    message=body,
                )

                pending_records.append(
                    LaundryNotification(
                        target_date=day.target_date,
                        user_id=winner_user.id,
                        lead_hours=slot_key,
                        topic=winner_user.ntfy_topic,
                        status="sent" if ok else "failed",
                        error_message=None if ok else detail,
                        sent_at=utc_now(),
                    )
                )

                if ok:
                    sent_keys.add(notif_key)
                    sent_count += 1
                    logger.info(
                        "Sent laundry reminder (offset=%sd %s) to %s for %s",
                        day_offset,
                        rem["time"],
                        winner_user.name,
                        day.target_date,
                    )
                else:
                    logger.warning(
                        "Failed laundry reminder (offset=%sd %s) to %s for %s: %s",
                        day_offset,
                        rem["time"],
                        winner_user.name,
                        day.target_date,
                        detail,
                    )

        if pending_records:
            db.add_all(pending_records)
            db.commit()

    sent_count += check_and_send_collect_clothes_reminders(
        db, now_local=now_local, sender=sender
    )
    sent_count += check_and_send_booking_reminders(db, now_local=now_local, sender=sender)
    sent_count += check_and_send_next_candidate_booking_notifications(
        db, now_local=now_local, sender=sender
    )
    return sent_count


def check_and_send_collect_clothes_reminders(
    db: Session,
    now_local: Optional[datetime] = None,
    sender=send_ntfy_message,
) -> int:
    """Remind users to take their clothes down at configured day_offset + time slots after a wash."""
    settings = get_settings()
    tz = settings.zoneinfo
    if now_local is None:
        now_local = datetime.now(tz)
    elif now_local.tzinfo is None:
        now_local = now_local.replace(tzinfo=tz)
    else:
        now_local = now_local.astimezone(tz)

    today = now_local.date()
    window_start = today - timedelta(days=7)

    washed_reqs = list(
        db.scalars(
            select(LaundryRequest).where(
                LaundryRequest.status == "washed",
                LaundryRequest.target_date >= window_start,
                LaundryRequest.target_date <= today,
            )
        ).all()
    )
    if not washed_reqs:
        return 0

    user_ids = {r.user_id for r in washed_reqs}
    users_by_id = {
        u.id: u
        for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()
    }
    sent_keys = set(
        db.execute(
            select(
                LaundryNotification.target_date,
                LaundryNotification.user_id,
                LaundryNotification.lead_hours,
            ).where(
                LaundryNotification.target_date >= window_start,
                LaundryNotification.target_date <= today,
                LaundryNotification.user_id.in_(user_ids),
                LaundryNotification.status == "collect_sent",
            )
        ).all()
    )

    sent_count = 0
    pending_records: list[LaundryNotification] = []

    for req in washed_reqs:
        user = users_by_id.get(req.user_id)
        if user is None or not user.ntfy_topic:
            continue

        reminders = user.collect_reminders_values
        if not reminders:
            continue

        wash_date = req.target_date
        for rem in reminders:
            day_offset = int(rem["day_offset"])
            hh_str, mm_str = rem["time"].split(":")
            hour, minute = int(hh_str), int(mm_str)
            slot_key = day_offset * 1440 + hour * 60 + minute

            trigger_date = wash_date + timedelta(days=day_offset)
            trigger_dt = datetime(
                trigger_date.year,
                trigger_date.month,
                trigger_date.day,
                hour,
                minute,
                0,
                tzinfo=tz,
            )
            slot_window_end = datetime(
                trigger_date.year,
                trigger_date.month,
                trigger_date.day,
                0,
                0,
                0,
                tzinfo=tz,
            ) + timedelta(days=1)

            if not (trigger_dt <= now_local < slot_window_end):
                continue

            notif_key = (wash_date, user.id, slot_key)
            if notif_key in sent_keys:
                continue

            title = "👕 啲衫差唔多乾啦～"
            if day_offset == 0:
                body = "今日洗咗衫，得閒可以收返啲衫喔～"
            elif day_offset == 1:
                body = "尋日洗咗衫，得閒可以收返啲衫喔～"
            else:
                body = f"{day_offset} 日前洗咗衫，得閒可以收返啲衫喔～"

            ok, _, detail = sender(
                topic=user.ntfy_topic,
                title=title,
                message=body,
                tags="shirt,bell",
            )

            pending_records.append(
                LaundryNotification(
                    target_date=wash_date,
                    user_id=user.id,
                    lead_hours=slot_key,
                    topic=user.ntfy_topic,
                    status="collect_sent" if ok else "collect_failed",
                    error_message=None if ok else detail,
                    sent_at=utc_now(),
                )
            )

            if ok:
                sent_keys.add(notif_key)
                sent_count += 1
                logger.info(
                    "Sent collect-clothes reminder (offset=+%sd %s) to %s for wash %s",
                    day_offset,
                    rem["time"],
                    user.name,
                    wash_date,
                )
            else:
                logger.warning(
                    "Failed collect-clothes reminder (offset=+%sd %s) to %s for wash %s: %s",
                    day_offset,
                    rem["time"],
                    user.name,
                    wash_date,
                    detail,
                )

    if pending_records:
        db.add_all(pending_records)
        db.commit()

    return sent_count


def _find_earliest_open_date(db: Session, today: date) -> date:
    lookahead_start = today - timedelta(days=1)
    lookahead_end = today + timedelta(days=45)
    cal = get_laundry_calendar(db, lookahead_start, lookahead_end)
    blocked: set[date] = set()
    for d in cal.days:
        if d.state == "washed" or (d.state == "scheduled" and d.target_date >= today):
            blocked.add(d.target_date - timedelta(days=1))
            blocked.add(d.target_date)
            blocked.add(d.target_date + timedelta(days=1))
    candidate = today
    for _ in range(60):
        if candidate not in blocked:
            return candidate
        candidate += timedelta(days=1)
    return today


def check_and_send_booking_reminders(
    db: Session,
    now_local: Optional[datetime] = None,
    sender=send_ntfy_message,
) -> int:
    """Remind users to book a laundry date when N days have passed since last wash with no upcoming booking."""
    settings = get_settings()
    tz = settings.zoneinfo
    if now_local is None:
        now_local = datetime.now(tz)
    elif now_local.tzinfo is None:
        now_local = now_local.replace(tzinfo=tz)
    else:
        now_local = now_local.astimezone(tz)

    today = now_local.date()
    day_start = datetime(today.year, today.month, today.day, 0, 0, 0, tzinfo=tz)
    day_end = day_start + timedelta(days=1)

    eligible_users = list(
        db.scalars(
            select(User).where(
                User.ntfy_topic.is_not(None),
                User.booking_reminder_days.is_not(None),
                User.booking_reminder_days >= 1,
            )
        ).all()
    )
    if not eligible_users:
        return 0

    user_ids = [u.id for u in eligible_users]

    # Users who already have an upcoming active booking (>= today) should NOT be reminded
    upcoming_booked_ids = set(
        db.scalars(
            select(LaundryRequest.user_id).where(
                LaundryRequest.user_id.in_(user_ids),
                LaundryRequest.status == "active",
                LaundryRequest.target_date >= today,
            )
        ).all()
    )

    # Most recent washed date (<= today) per user
    washed_rows = db.execute(
        select(LaundryRequest.user_id, LaundryRequest.target_date)
        .where(
            LaundryRequest.user_id.in_(user_ids),
            LaundryRequest.status == "washed",
            LaundryRequest.target_date <= today,
        )
        .order_by(LaundryRequest.target_date.asc())
    ).all()
    last_washed_by_user: dict[int, date] = {}
    for uid, w_date in washed_rows:
        last_washed_by_user[uid] = w_date

    # Track latest booking_sent date per user to support once-per-cycle or repeat-every-K-days
    sent_rows = db.execute(
        select(LaundryNotification.user_id, LaundryNotification.target_date)
        .where(
            LaundryNotification.user_id.in_(user_ids),
            LaundryNotification.status == "booking_sent",
        )
        .order_by(LaundryNotification.target_date.asc())
    ).all()
    last_sent_by_user: dict[int, date] = {}
    for uid, s_date in sent_rows:
        last_sent_by_user[uid] = s_date

    earliest_open: Optional[date] = None
    sent_count = 0
    pending_records: list[LaundryNotification] = []

    for u in eligible_users:
        if not u.ntfy_topic or u.booking_reminder_days is None:
            continue
        if u.id in upcoming_booked_ids:
            continue

        last_washed = last_washed_by_user.get(u.id)
        if last_washed is None:
            continue

        days_since = (today - last_washed).days
        if days_since < u.booking_reminder_days:
            continue

        # Always trigger at 00:00 local time on/after day N
        if not (day_start <= now_local < day_end):
            continue

        last_sent = last_sent_by_user.get(u.id)
        if last_sent is not None and last_sent >= last_washed:
            repeat_days = u.booking_reminder_repeat_days
            if repeat_days is None or repeat_days <= 0:
                continue
            if (today - last_sent).days < repeat_days:
                continue

        if earliest_open is None:
            earliest_open = _find_earliest_open_date(db, today)

        earliest_label = (
            f"{_short_date_zh(earliest_open)}（今天）"
            if earliest_open == today
            else _short_date_zh(earliest_open)
        )
        title = "🧺 差唔多可以約洗衫啦～"
        body = f"已 {days_since} 天未洗衫｜📅 最快空檔：{earliest_label}"

        ok, _, detail = sender(
            topic=u.ntfy_topic,
            title=title,
            message=body,
            tags="shirt,calendar",
        )

        pending_records.append(
            LaundryNotification(
                target_date=today,
                user_id=u.id,
                lead_hours=u.booking_reminder_days,
                topic=u.ntfy_topic,
                status="booking_sent" if ok else "booking_failed",
                error_message=None if ok else detail,
                sent_at=utc_now(),
            )
        )

        if ok:
            last_sent_by_user[u.id] = today
            sent_count += 1
            logger.info(
                "Sent booking reminder to %s (%sd since %s, earliest=%s)",
                u.name,
                days_since,
                last_washed,
                earliest_open,
            )
        else:
            logger.warning(
                "Failed booking reminder to %s (%sd since %s): %s",
                u.name,
                days_since,
                last_washed,
                detail,
            )

    if pending_records:
        db.add_all(pending_records)
        db.commit()

    return sent_count


def check_and_send_next_candidate_booking_notifications(
    db: Session,
    now_local: Optional[datetime] = None,
    sender=send_ntfy_message,
) -> int:
    """At 00:00, if no upcoming booking exists, notify the #1 longest-waiting user if they opted in."""
    settings = get_settings()
    tz = settings.zoneinfo
    if now_local is None:
        now_local = datetime.now(tz)
    elif now_local.tzinfo is None:
        now_local = now_local.replace(tzinfo=tz)
    else:
        now_local = now_local.astimezone(tz)

    today = now_local.date()
    midnight_start = datetime(today.year, today.month, today.day, 0, 0, 0, tzinfo=tz)
    midnight_window_end = midnight_start + timedelta(minutes=5)
    if not (midnight_start <= now_local < midnight_window_end):
        return 0

    # Only notify when no future booking exists strictly after today (> today).
    # Today having an active booking or already being washed does not block notifying
    # the next #1 priority user at 00:00.
    has_future_booking = db.scalar(
        select(LaundryRequest.id)
        .where(
            LaundryRequest.status == "active",
            LaundryRequest.target_date > today,
        )
        .limit(1)
    )
    if has_future_booking is not None:
        return 0

    today_booked_user_ids = set(
        db.scalars(
            select(LaundryRequest.user_id).where(
                LaundryRequest.status == "active",
                LaundryRequest.target_date == today,
            )
        ).all()
    )

    all_users = list(
        db.scalars(
            select(User)
            .where(User.include_in_laundry_next_ranking.is_(True))
            .order_by(User.id.asc())
        ).all()
    )
    if not all_users:
        return 0

    washed_rows = db.execute(
        select(LaundryRequest.user_id, LaundryRequest.target_date)
        .where(
            LaundryRequest.status == "washed",
            LaundryRequest.target_date <= today,
        )
        .order_by(LaundryRequest.target_date.asc())
    ).all()
    last_washed_by_user: dict[int, date] = {}
    latest_global_wash: Optional[date] = None
    for uid, w_date in washed_rows:
        last_washed_by_user[uid] = w_date
        if latest_global_wash is None or w_date > latest_global_wash:
            latest_global_wash = w_date

    # Treat users booked today as effectively washing today when ranking the *next* priority user
    effective_last_date: dict[int, date] = dict(last_washed_by_user)
    for uid in today_booked_user_ids:
        effective_last_date[uid] = today

    # Rank all eligible users by longest wait since last wash / today's booking (never washed first)
    all_users.sort(
        key=lambda u: (
            0 if u.id not in effective_last_date else 1,
            effective_last_date.get(u.id) or date.min,
            u.id,
        )
    )

    cycle_anchor = latest_global_wash or date.min
    if today_booked_user_ids and today > cycle_anchor:
        cycle_anchor = today

    # Escalate to broadcast all opted-in users once the day after the earliest open date passes
    # (cycle_anchor + 2 days is the earliest open date; cycle_anchor + 3 days is the day after it passed).
    is_escalated = (
        not today_booked_user_ids
        and latest_global_wash is not None
        and today >= latest_global_wash + timedelta(days=3)
    )
    targets = all_users if is_escalated else [all_users[0]]

    earliest_open: Optional[date] = None
    earliest_label: Optional[str] = None
    sent_count = 0
    pending_records: list[LaundryNotification] = []

    for idx, candidate in enumerate(targets):
        if not candidate.notify_when_next_to_book or not candidate.ntfy_topic:
            continue
        if effective_last_date.get(candidate.id) == today:
            continue

        # Deduplicate: daily repeat checks only today; otherwise once per wash/today-booking cycle
        dedup_floor = today if candidate.notify_when_next_to_book_repeat_daily else cycle_anchor
        already_notified = db.scalar(
            select(LaundryNotification.id)
            .where(
                LaundryNotification.user_id == candidate.id,
                LaundryNotification.status == "next_candidate_sent",
                LaundryNotification.target_date >= dedup_floor,
            )
            .limit(1)
        )
        if already_notified is not None:
            continue

        if earliest_open is None:
            earliest_open = _find_earliest_open_date(db, today)
            earliest_label = (
                f"{_short_date_zh(earliest_open)}（今天）"
                if earliest_open == today
                else _short_date_zh(earliest_open)
            )
        assert earliest_label is not None

        cand_last_washed = last_washed_by_user.get(candidate.id)
        if idx == 0:
            title = "🧺 輪到你優先約洗衫啦～"
            if cand_last_washed is not None:
                days_since = (today - cand_last_washed).days
                body = f"目前未有人預約（已 {days_since} 天未洗）｜📅 最快空檔：{earliest_label}"
            else:
                body = f"目前未有人預約｜📅 最快空檔：{earliest_label}"
        else:
            title = "🧺 未有人預約洗衫，有需要可以約啦～"
            if cand_last_washed is not None:
                days_since = (today - cand_last_washed).days
                body = f"優先成員暫未預約（你已 {days_since} 天未洗）｜📅 最快空檔：{earliest_label}"
            else:
                body = f"優先成員暫未預約｜📅 最快空檔：{earliest_label}"

        ok, _, detail = sender(
            topic=candidate.ntfy_topic,
            title=title,
            message=body,
            tags="shirt,calendar",
        )

        pending_records.append(
            LaundryNotification(
                target_date=today,
                user_id=candidate.id,
                lead_hours=0,
                topic=candidate.ntfy_topic,
                status="next_candidate_sent" if ok else "next_candidate_failed",
                error_message=None if ok else detail,
                sent_at=utc_now(),
            )
        )

        if ok:
            sent_count += 1
            logger.info(
                "Sent %s booking notice to %s (earliest=%s)",
                "next-candidate" if idx == 0 else "escalated-broadcast",
                candidate.name,
                earliest_open,
            )
        else:
            logger.warning(
                "Failed %s booking notice to %s: %s",
                "next-candidate" if idx == 0 else "escalated-broadcast",
                candidate.name,
                detail,
            )

    if pending_records:
        db.add_all(pending_records)
        db.commit()

    return sent_count
