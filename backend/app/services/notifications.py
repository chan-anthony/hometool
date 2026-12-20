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
        "Title": title,
        "Tags": tags,
        "Priority": priority,
    }
    if settings.ntfy_token:
        headers["Authorization"] = f"Bearer {settings.ntfy_token}"

    try:
        with httpx.Client(timeout=10.0) as client:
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
) -> bool:
    """Push an ntfy notification informing an affected user of their new washing date."""
    if not affected_user.ntfy_topic:
        return False

    title = f"Laundry Rescheduled: {new_date.isoformat()}"
    body = (
        f"Hi {affected_user.name}，因為 {washer_name} 已於 {washed_date.isoformat()} 洗衫，"
        f"你的洗衣日期已由 {old_date.isoformat()} 順延至 {new_date.isoformat()}。\n"
        f"(Your laundry date moved from {old_date.isoformat()} to {new_date.isoformat()} "
        f"because {washer_name} washed on {washed_date.isoformat()}.)"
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

        # Default washing date anchor is 00:00 in configured local timezone
        anchor_dt = datetime(
            day.target_date.year,
            day.target_date.month,
            day.target_date.day,
            0,
            0,
            0,
            tzinfo=tz,
        )
        lead_hours = max(int(winner_user.notify_lead_hours), 0)
        trigger_dt = anchor_dt - timedelta(hours=lead_hours)
        window_end = anchor_dt + timedelta(hours=24)

        if not (trigger_dt <= now_local < window_end):
            continue

        already_sent = db.scalar(
            select(LaundryNotification).where(
                LaundryNotification.target_date == day.target_date,
                LaundryNotification.user_id == winner_user.id,
                LaundryNotification.status == "sent",
            )
        )
        if already_sent is not None:
            continue

        title = f"Laundry Reminder: {day.target_date.isoformat()}"
        if lead_hours == 0:
            body = (
                f"Hi {winner_user.name}, today ({day.target_date.isoformat()}) is your clothes washing day! "
                "Remember to mark it as washed when done."
            )
        else:
            body = (
                f"Hi {winner_user.name}, you are scheduled to wash clothes on {day.target_date.isoformat()} "
                f"(reminder {lead_hours}h before 00:00). Remember to mark it as washed when done!"
            )

        ok, _, detail = sender(
            topic=winner_user.ntfy_topic,
            title=title,
            message=body,
        )

        record = LaundryNotification(
            target_date=day.target_date,
            user_id=winner_user.id,
            lead_hours=lead_hours,
            topic=winner_user.ntfy_topic,
            status="sent" if ok else "failed",
            error_message=None if ok else detail,
            sent_at=utc_now(),
        )
        db.add(record)
        db.commit()

        if ok:
            sent_count += 1
            logger.info("Sent laundry reminder to %s for %s", winner_user.name, day.target_date)
        else:
            logger.warning("Failed laundry reminder to %s for %s: %s", winner_user.name, day.target_date, detail)

    return sent_count
