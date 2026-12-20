import base64
import logging
from datetime import date, datetime, timedelta
from typing import Optional

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import LaundryNotification, User, utc_now
from app.services.laundry import get_laundry_calendar

logger = logging.getLogger(__name__)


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

    title = f"洗衣日期已順延：{new_date.isoformat()}（{days_text}）"
    body = (
        f"Hi {affected_user.name}，因為 {washer_name} 已於 {washed_date.isoformat()} 洗衫，"
        f"你的洗衣日期已由 {old_date.isoformat()} 順延至 {new_date.isoformat()}（{days_text}）。"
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

    sent_count = 0
    for day in calendar.days:
        if day.state != "scheduled" or day.winner is None:
            continue

        winner_user = db.get(User, day.winner.user.id)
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

            already_sent = db.scalar(
                select(LaundryNotification).where(
                    LaundryNotification.target_date == day.target_date,
                    LaundryNotification.user_id == winner_user.id,
                    LaundryNotification.lead_hours == slot_key,
                    LaundryNotification.status == "sent",
                )
            )
            if already_sent is not None:
                continue

            if day_offset < 0:
                days_before = abs(day_offset)
                title = f"洗衫提醒：{day.target_date.isoformat()}"
                day_zh = "明天" if days_before == 1 else f"{days_before} 天後"
                body = f"Hi {winner_user.name}，提醒你{day_zh}（{day.target_date.isoformat()}）係你洗衫日！"
            elif is_followup:
                title = f"再次提醒洗衫：{day.target_date.isoformat()}"
                body = (
                    f"Hi {winner_user.name}，再次提醒：今天（{day.target_date.isoformat()}）"
                    "係你洗衫日，你尚未標記已洗完喔！"
                )
            else:
                title = f"今日洗衫：{day.target_date.isoformat()}"
                body = (
                    f"Hi {winner_user.name}，今天（{day.target_date.isoformat()}）"
                    "係你洗衫日！洗完記得標記已洗。"
                )

            ok, _, detail = sender(
                topic=winner_user.ntfy_topic,
                title=title,
                message=body,
            )

            record = LaundryNotification(
                target_date=day.target_date,
                user_id=winner_user.id,
                lead_hours=slot_key,
                topic=winner_user.ntfy_topic,
                status="sent" if ok else "failed",
                error_message=None if ok else detail,
                sent_at=utc_now(),
            )
            db.add(record)
            db.commit()

            if ok:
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

    return sent_count
