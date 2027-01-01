from datetime import datetime
from zoneinfo import ZoneInfo

from app.services.notifications import check_and_send_due_laundry_notifications


def _create_user(client, name: str, ntfy_topic: str = "", lead_hours: int = 12) -> dict:
    resp = client.post(
        "/api/users",
        json={
            "name": name,
            "ntfy_topic": ntfy_topic or None,
            "notify_lead_hours": lead_hours,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_laundry_conflict_longest_time_since_last_wash_wins(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    # Alice washed Dec 1, Bob washed Dec 10
    assert client.post(
        "/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-01"}
    ).status_code == 200
    assert client.post(
        "/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-10"}
    ).status_code == 200

    # Bob requests Dec 25 first, then Alice requests Dec 25
    assert client.post(
        "/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-25"}
    ).status_code == 201
    resp = client.post(
        "/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-25"}
    )
    assert resp.status_code == 201
    day = resp.json()
    assert day["has_conflict"] is True
    assert day["winner"]["user"]["name"] == "Alice"
    assert day["winner"]["prev_washed_date"] == "2026-12-01"
    assert day["candidates"][1]["user"]["name"] == "Bob"
    assert day["candidates"][1]["status"] == "waitlisted"

    # Now Alice washes on Dec 22 -> Dec 25 is >= Dec 24 (not blocked), so Dec 25 stays and flips to Bob
    assert client.post(
        "/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-22"}
    ).status_code == 200

    day_after = client.get("/api/laundry/day/2026-12-25").json()
    assert day_after["winner"]["user"]["name"] == "Bob"
    assert day_after["candidates"][1]["user"]["name"] == "Alice"


def test_laundry_never_washed_has_highest_priority(client):
    alice = _create_user(client, "Alice")
    charlie = _create_user(client, "Charlie")

    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-01"})
    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-20"})
    resp = client.post("/api/laundry/requests", json={"user_id": charlie["id"], "target_date": "2026-12-20"})

    day = resp.json()
    assert day["winner"]["user"]["name"] == "Charlie"
    assert day["winner"]["prev_washed_date"] is None


def test_laundry_notification_anchored_at_midnight_and_deduplicated(client, db_session):
    alice = _create_user(client, "Alice", ntfy_topic="family-alice", lead_hours=12)
    bob = _create_user(client, "Bob", ntfy_topic="family-bob", lead_hours=12)

    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-01"})
    client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-10"})
    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-25"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-25"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # 06:59 on Dec 25 is before default 07:00 -> should NOT send yet
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 25, 6, 59, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 0
    assert len(sent_messages) == 0

    # 07:00 on Dec 25 is default morning reminder -> should send to Alice (winner)
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 25, 7, 0, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 1
    assert sent_messages[0][0] == "family-alice"

    # Running again 5 mins later should NOT duplicate
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 25, 7, 5, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 0
    assert len(sent_messages) == 1

    # If Alice washes on Dec 24, pending Dec 25 requests delay: Bob gets Dec 26, Alice gets Dec 28
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    mark_laundry_washed(
        db_session,
        user_id=alice["id"],
        target_date=date(2026, 12, 24),
        notification_sender=lambda **_kwargs: (True, "http://ntfy/noop", "ok"),
        today=date(2026, 12, 24),
    )
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 26, 7, 0, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 1
    assert sent_messages[1][0] == "family-bob"


def test_mark_washed_delays_following_schedules_and_pushes_ntfy(client, db_session):
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    alice = _create_user(client, "Alice", ntfy_topic="family-alice")
    bob = _create_user(client, "Bob", ntfy_topic="family-bob")
    charlie = _create_user(client, "Charlie", ntfy_topic="family-charlie")
    dave = _create_user(client, "Dave", ntfy_topic="family-dave")

    # Alice & Bob both request Dec 20; Charlie requests Dec 21; Dave requests Dec 22
    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-20"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-20"})
    client.post("/api/laundry/requests", json={"user_id": charlie["id"], "target_date": "2026-12-21"})
    client.post("/api/laundry/requests", json={"user_id": dave["id"], "target_date": "2026-12-22"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    # Alice marks Dec 20 washed (blocks Dec 20 & Dec 21, enforces +2d spacing between consecutive washes)
    # -> Bob (Dec 20) moves to Dec 22, Charlie (Dec 21) -> Dec 24, Dave (Dec 22) -> Dec 26
    mark_laundry_washed(
        db_session,
        user_id=alice["id"],
        target_date=date(2026, 12, 20),
        notification_sender=fake_sender,
        today=date(2026, 12, 20),
    )

    d20 = client.get("/api/laundry/day/2026-12-20").json()
    d21 = client.get("/api/laundry/day/2026-12-21").json()
    d22 = client.get("/api/laundry/day/2026-12-22").json()
    d23 = client.get("/api/laundry/day/2026-12-23").json()
    d24 = client.get("/api/laundry/day/2026-12-24").json()
    d25 = client.get("/api/laundry/day/2026-12-25").json()
    d26 = client.get("/api/laundry/day/2026-12-26").json()

    assert d20["state"] == "washed"
    assert d20["winner"]["user"]["name"] == "Alice"
    assert len(d20["candidates"]) == 1
    assert d21["state"] == "open"

    assert d22["state"] == "scheduled"
    assert d22["winner"]["user"]["name"] == "Bob"
    assert d23["state"] == "open"

    assert d24["state"] == "scheduled"
    assert d24["winner"]["user"]["name"] == "Charlie"
    assert d25["state"] == "open"

    assert d26["state"] == "scheduled"
    assert d26["winner"]["user"]["name"] == "Dave"

    # Verify ntfy notifications were pushed in Traditional Chinese with new date + days after today
    assert len(sent_messages) == 3
    by_topic = {topic: (title, msg) for topic, title, msg in sent_messages}
    assert "洗衣日期已順延" in by_topic["family-bob"][0]
    assert "12/22" in by_topic["family-bob"][1]
    assert "2 天後" in by_topic["family-bob"][1]
    assert "12/24" in by_topic["family-charlie"][1]
    assert "4 天後" in by_topic["family-charlie"][1]
    assert "12/26" in by_topic["family-dave"][1]
    assert "6 天後" in by_topic["family-dave"][1]

    # Reschedule notification must NOT block the scheduled 07:00 reminder for Bob on Dec 22
    tz = ZoneInfo("Asia/Hong_Kong")
    reminder_count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 22, 7, 0, tzinfo=tz),
        sender=fake_sender,
    )
    assert reminder_count == 1
    assert sent_messages[-1][0] == "family-bob"


def test_mark_washed_delay_skips_already_washed_future_day(client, db_session):
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")
    eve = _create_user(client, "Eve")
    charlie = _create_user(client, "Charlie")

    # Eve already washed Dec 22 (blocks Dec 22 & 23); Bob requested Dec 20; Charlie requested Dec 23
    client.post("/api/laundry/mark-washed", json={"user_id": eve["id"], "target_date": "2026-12-22"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-20"})
    client.post("/api/laundry/requests", json={"user_id": charlie["id"], "target_date": "2026-12-23"})

    # Alice marks Dec 20 washed -> Bob skips Dec 22-23 to Dec 24, Charlie shifts to Dec 26
    mark_laundry_washed(
        db_session,
        user_id=alice["id"],
        target_date=date(2026, 12, 20),
        today=date(2026, 12, 20),
    )

    assert client.get("/api/laundry/day/2026-12-22").json()["winner"]["user"]["name"] == "Eve"
    assert client.get("/api/laundry/day/2026-12-24").json()["winner"]["user"]["name"] == "Bob"
    assert client.get("/api/laundry/day/2026-12-26").json()["winner"]["user"]["name"] == "Charlie"


def test_consecutive_schedules_all_adjust_and_undo_remark_is_idempotent(client, db_session):
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    a1 = _create_user(client, "A1", ntfy_topic="family-a1")
    a2 = _create_user(client, "A2", ntfy_topic="family-a2")
    a3 = _create_user(client, "A3", ntfy_topic="family-a3")
    a4 = _create_user(client, "A4", ntfy_topic="family-a4")

    # Exact scenario: A2 on Dec 3, A3 on Dec 5, A4 on Dec 7
    client.post("/api/laundry/requests", json={"user_id": a2["id"], "target_date": "2026-12-03"})
    client.post("/api/laundry/requests", json={"user_id": a3["id"], "target_date": "2026-12-05"})
    client.post("/api/laundry/requests", json={"user_id": a4["id"], "target_date": "2026-12-07"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    # A1 marks Dec 2 washed (when today is Dec 2) -> A2 moves Dec 3->4, A3 moves Dec 5->6, A4 moves Dec 7->8
    washed_req = mark_laundry_washed(
        db_session,
        user_id=a1["id"],
        target_date=date(2026, 12, 2),
        notification_sender=fake_sender,
        today=date(2026, 12, 2),
    )
    assert client.get("/api/laundry/day/2026-12-03").json()["state"] == "open"
    assert client.get("/api/laundry/day/2026-12-04").json()["winner"]["user"]["name"] == "A2"
    assert client.get("/api/laundry/day/2026-12-05").json()["state"] == "open"
    assert client.get("/api/laundry/day/2026-12-06").json()["winner"]["user"]["name"] == "A3"
    assert client.get("/api/laundry/day/2026-12-07").json()["state"] == "open"
    assert client.get("/api/laundry/day/2026-12-08").json()["winner"]["user"]["name"] == "A4"
    assert len(sent_messages) == 3

    # Undo washed on Dec 2, then mark Dec 2 washed AGAIN -> must NOT shift A2/A3/A4 again!
    assert client.post(f"/api/laundry/requests/{washed_req.id}/unwash").status_code == 200
    mark_laundry_washed(
        db_session,
        user_id=a1["id"],
        target_date=date(2026, 12, 2),
        notification_sender=fake_sender,
        today=date(2026, 12, 2),
    )
    assert client.get("/api/laundry/day/2026-12-04").json()["winner"]["user"]["name"] == "A2"
    assert client.get("/api/laundry/day/2026-12-06").json()["winner"]["user"]["name"] == "A3"
    assert client.get("/api/laundry/day/2026-12-08").json()["winner"]["user"]["name"] == "A4"
    assert len(sent_messages) == 3  # No duplicate notifications or extra shifts


def test_mark_washed_does_not_reschedule_past_schedules_before_today(client, db_session):
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    alice = _create_user(client, "Alice", ntfy_topic="family-alice")
    bob = _create_user(client, "Bob", ntfy_topic="family-bob")
    charlie = _create_user(client, "Charlie", ntfy_topic="family-charlie")

    # Today is Dec 20; Bob had a past schedule on Dec 3, Charlie on Dec 5
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-03"})
    client.post("/api/laundry/requests", json={"user_id": charlie["id"], "target_date": "2026-12-05"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    # Alice backfills Dec 2 as washed on Dec 20 -> past schedules (< Dec 20) must NOT move or notify
    mark_laundry_washed(
        db_session,
        user_id=alice["id"],
        target_date=date(2026, 12, 2),
        notification_sender=fake_sender,
        today=date(2026, 12, 20),
    )

    assert client.get("/api/laundry/day/2026-12-03").json()["winner"]["user"]["name"] == "Bob"
    assert client.get("/api/laundry/day/2026-12-05").json()["winner"]["user"]["name"] == "Charlie"
    assert len(sent_messages) == 0


def test_multiple_laundry_reminders_fire_and_stop_when_washed(client, db_session):
    resp = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "notify_reminders": [
                {"day_offset": -1, "time": "20:00"},
                {"day_offset": 0, "time": "07:00"},
                {"day_offset": 0, "time": "19:00"},
                {"day_offset": 0, "time": "21:00"},
            ],
        },
    )
    assert resp.status_code == 201
    alice = resp.json()
    assert len(alice["notify_reminders"]) == 4

    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-25"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # 1st reminder: Day before at 20:00 (Dec 24 20:00)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 24, 20, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert "洗衫提醒" in sent_messages[-1][1]

    # 2nd reminder: Washing day morning at 07:00 (Dec 25 07:00)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 25, 7, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert "今日洗衫" in sent_messages[-1][1]

    # 3rd reminder (follow-up because still not marked washed): Dec 25 19:00
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 25, 19, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert "再次提醒" in sent_messages[-1][1]

    # Alice marks Dec 25 washed at 20:00 -> 4th reminder at 21:00 must NOT fire
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-25"})
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 25, 21, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert len(sent_messages) == 3


def test_before_day_reminder_does_not_fire_on_washing_day_itself(client, db_session):
    resp = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "notify_reminders": [
                {"day_offset": -1, "time": "20:00"},
                {"day_offset": 0, "time": "07:00"},
            ],
        },
    )
    alice = resp.json()

    # Alice books Dec 25 on Dec 25 morning at 10:00
    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-25"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")
    count = check_and_send_due_laundry_notifications(
        db_session, now_local=datetime(2026, 12, 25, 10, 0, tzinfo=tz), sender=fake_sender
    )
    # Only the same-day 07:00 reminder should fire; the day-before "tomorrow" reminder must NOT fire
    assert count == 1
    assert "今日洗衫" in sent_messages[0][1]


def test_empty_reminders_list_sends_no_notifications(client, db_session):
    resp = client.post(
        "/api/users",
        json={"name": "Silent", "ntfy_topic": "family-silent", "notify_reminders": []},
    )
    user = resp.json()
    assert user["notify_reminders"] == []

    client.post("/api/laundry/requests", json={"user_id": user["id"], "target_date": "2026-12-25"})
    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 25, 9, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert len(sent_messages) == 0


def test_laundry_error_and_conflict_edge_cases(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    # Calendar validation: end_date < start_date and range > 120 days
    assert client.get("/api/laundry/calendar?start_date=2026-12-20&end_date=2026-12-10").status_code == 400
    assert client.get("/api/laundry/calendar?start_date=2026-01-01&end_date=2026-07-01").status_code == 400

    # Alice marks a future date washed
    res = client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2099-12-20"})
    assert res.status_code == 200
    washed_req_id = res.json()["winner"]["request_id"]

    # Bob cannot request or mark washed a date already washed by Alice
    assert client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2099-12-20"}).status_code == 409
    assert client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2099-12-20"}).status_code == 409

    # Cannot delete/cancel a washed record directly; unwash removes it completely
    assert client.delete(f"/api/laundry/requests/{washed_req_id}").status_code == 409
    unwash_res = client.post(f"/api/laundry/requests/{washed_req_id}/unwash")
    assert unwash_res.status_code == 200
    assert unwash_res.json()["state"] == "open"
    assert client.delete(f"/api/laundry/requests/{washed_req_id}").status_code == 404


def test_unwash_removes_schedule_record_for_past_and_today(client):
    from datetime import date

    alice = _create_user(client, "Alice")

    for target_date in ("2020-01-10", date.today().isoformat()):
        res = client.post(
            "/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": target_date}
        )
        assert res.status_code == 200
        washed_req_id = res.json()["winner"]["request_id"]

        unwash_res = client.post(f"/api/laundry/requests/{washed_req_id}/unwash")
        assert unwash_res.status_code == 200
        day = unwash_res.json()
        assert day["state"] == "open"
        assert day["winner"] is None
        assert day["candidates"] == []


def test_multiple_users_displaced_from_same_day_preserve_priority_order(client, db_session):
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")
    charlie = _create_user(client, "Charlie")

    # Bob washed Dec 1, Charlie never washed (higher priority than Bob)
    client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-01"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-20"})
    client.post("/api/laundry/requests", json={"user_id": charlie["id"], "target_date": "2026-12-20"})

    # Alice washes Dec 20 -> Charlie (higher priority) gets Dec 22, Bob gets Dec 24
    mark_laundry_washed(
        db_session,
        user_id=alice["id"],
        target_date=date(2026, 12, 20),
        today=date(2026, 12, 20),
    )

    assert client.get("/api/laundry/day/2026-12-22").json()["winner"]["user"]["name"] == "Charlie"
    assert client.get("/api/laundry/day/2026-12-24").json()["winner"]["user"]["name"] == "Bob"


def test_booking_reminder_after_n_days_without_upcoming_booking(client, db_session):
    # Disabled by default for new users
    default_user = _create_user(client, "DefaultOff", ntfy_topic="family-off")
    assert default_user["booking_reminder_days"] is None

    # Enable booking reminder at 7 days (triggers at 00:00)
    resp = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "booking_reminder_days": 7,
        },
    )
    assert resp.status_code == 201
    alice = resp.json()
    assert alice["booking_reminder_days"] == 7
    assert alice["booking_reminder_time"] == "00:00"

    # Alice last washed Dec 15
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-15"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Day 6 (Dec 21 00:00) -> too early (< 7 days)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 21, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Day 7 at 00:00 (Dec 22 00:00) -> fires once with earliest open date
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 22, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-alice"
    assert "差唔多可以約洗衫啦" in sent_messages[0][1]
    assert "7 天" in sent_messages[0][2]
    assert "12/22" in sent_messages[0][2]

    # Running again next day (Dec 23 00:00) -> deduplicated for same wash cycle
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 23, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # If user already has an upcoming booking, must NOT fire on next wash cycle
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2027-01-05"})
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 30, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )


def test_booking_reminder_repeat_interval(client, db_session):
    resp = client.post(
        "/api/users",
        json={
            "name": "Bob",
            "ntfy_topic": "family-bob",
            "booking_reminder_days": 5,
            "booking_reminder_repeat_days": 2,
        },
    )
    assert resp.status_code == 201
    bob = resp.json()
    assert bob["booking_reminder_repeat_days"] == 2

    client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-10"})
    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Day 5 (Dec 15) -> 1st reminder
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 15, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    # Day 6 (Dec 16) -> skipped (< 2 days since Dec 15)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 16, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    # Day 7 (Dec 17) -> repeats (2 days since Dec 15)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 17, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert "7 天" in sent_messages[-1][2]


def test_next_best_candidate_booking_notification(client, db_session):
    alice = client.post(
        "/api/users",
        json={"name": "Alice", "ntfy_topic": "family-alice", "notify_when_next_to_book": True},
    ).json()
    bob = client.post(
        "/api/users",
        json={"name": "Bob", "ntfy_topic": "family-bob", "notify_when_next_to_book": True},
    ).json()
    assert _create_user(client, "DefaultOff")["notify_when_next_to_book"] is False

    # Alice washed Dec 10, Bob washed Dec 20 -> Alice is #1 next best candidate
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-10"})
    client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-20"})

    # Give DefaultOff a recent wash so Alice is clearly #1
    default_off_id = client.get("/api/users").json()[2]["id"]
    client.post("/api/laundry/mark-washed", json={"user_id": default_off_id, "target_date": "2026-12-21"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Dec 22 00:00 is rest day after Dec 21 wash -> must NOT notify yet
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 22, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Dec 23 00:00 is the earliest open day -> Alice gets notified once
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 23, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-alice"
    assert "輪到你優先約洗衫啦" in sent_messages[0][1]
    assert "13 天" in sent_messages[0][2]

    # Dec 24 00:00 (grace day, no new wash) -> deduplicated, does not spam Alice again
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 24, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # New wash on Dec 23 + upcoming booking on Dec 26 -> must NOT notify when schedule is not empty
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-26"})
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 25, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )


def test_excluded_utility_user_does_not_block_next_candidate_notification(client, db_session):
    alice = client.post(
        "/api/users",
        json={"name": "Alice", "ntfy_topic": "family-alice", "notify_when_next_to_book": True},
    ).json()
    bob = client.post(
        "/api/users",
        json={"name": "Bob", "ntfy_topic": "family-bob", "notify_when_next_to_book": True},
    ).json()
    home = _create_user(client, "home")
    assert home["include_in_laundry_next_ranking"] is True

    # Alice washed Dec 10, Bob washed Dec 20, home NEVER washed
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-10"})
    client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-20"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # While home is included in ranking, home (never washed) ranks #1 and blocks Alice
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 22, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Exclude home from next-to-book ranking via PATCH
    patch_resp = client.patch(
        f"/api/users/{home['id']}",
        json={"include_in_laundry_next_ranking": False},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["include_in_laundry_next_ranking"] is False

    # Now Alice (longest-waiting included user) receives the notification
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 22, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-alice"


def test_next_candidate_notified_only_at_midnight_when_no_future_booking(client, db_session):
    derek = client.post(
        "/api/users",
        json={
            "name": "Derek",
            "ntfy_topic": "family-derek",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    anthony = client.post(
        "/api/users",
        json={
            "name": "Anthony",
            "ntfy_topic": "family-anthony",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    home = client.post(
        "/api/users",
        json={
            "name": "Home",
            "ntfy_topic": "family-home",
            "notify_when_next_to_book": False,
            "notify_reminders": [],
        },
    ).json()

    # Derek washed Dec 23, Anthony washed Dec 25, Home never washed
    client.post("/api/laundry/mark-washed", json={"user_id": derek["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/mark-washed", json={"user_id": anthony["id"], "target_date": "2026-12-25"})

    # Home books Jan 1; no bookings after Jan 1
    client.post("/api/laundry/requests", json={"user_id": home["id"], "target_date": "2027-01-01"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # On Dec 31 00:00 and Jan 1 00:00, Home has a booking on Jan 1 -> must NOT notify
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 31, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 1, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Home marks Jan 1 washed -> Jan 2 is rest day (no notify), Jan 3 00:00 is earliest open -> Derek notified
    client.post("/api/laundry/mark-washed", json={"user_id": home["id"], "target_date": "2027-01-01"})
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 2, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 3, 18, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 3, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-derek"
    assert "輪到你優先約洗衫啦" in sent_messages[0][1]
    assert "1/3" in sent_messages[0][2]

    # Derek washes Jan 3 -> Jan 4 is rest day, Jan 5 00:00 notifies Anthony for 1/5
    client.post("/api/laundry/mark-washed", json={"user_id": derek["id"], "target_date": "2027-01-03"})
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 4, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 5, 18, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 5, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[1][0] == "family-anthony"
    assert "1/5" in sent_messages[1][2]


def test_next_candidate_repeat_daily_notifies_again_next_midnight_when_unbooked(client, db_session):
    derek = client.post(
        "/api/users",
        json={
            "name": "Derek",
            "ntfy_topic": "family-derek",
            "notify_when_next_to_book": True,
            "notify_when_next_to_book_repeat_daily": True,
            "notify_reminders": [],
        },
    ).json()
    assert derek["notify_when_next_to_book_repeat_daily"] is True

    home = client.post(
        "/api/users",
        json={
            "name": "Home",
            "ntfy_topic": "family-home",
            "notify_when_next_to_book": False,
            "include_in_laundry_next_ranking": False,
            "notify_reminders": [],
        },
    ).json()

    client.post("/api/laundry/mark-washed", json={"user_id": derek["id"], "target_date": "2026-12-23"})
    # Home books Jan 1, but never marks washed
    client.post("/api/laundry/requests", json={"user_id": home["id"], "target_date": "2027-01-01"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Jan 1 00:00 -> Home booked Jan 1, not an open day -> no notification
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 1, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Jan 2 00:00 -> Home didn't wash Jan 1, so Jan 2 is earliest open -> Derek notified for 1/2 (今天)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 2, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-derek"
    assert "1/2" in sent_messages[0][2]
    assert "今天" in sent_messages[0][2]

    # Jan 2 00:02 -> deduplicated within the same day
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 2, 0, 2, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Jan 3 00:00 -> Derek still hasn't booked & repeat_daily=True -> notifies Derek again for 1/3 (今天)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 3, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[1][0] == "family-derek"
    assert "1/3" in sent_messages[1][2]
    assert "今天" in sent_messages[1][2]

    # Once Derek books Jan 5, Jan 4 00:00 stops notifying
    client.post("/api/laundry/requests", json={"user_id": derek["id"], "target_date": "2027-01-05"})
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 4, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )


def test_next_candidate_escalates_broadcast_day_after_earliest_open_passes(client, db_session):
    derek = client.post(
        "/api/users",
        json={
            "name": "Derek",
            "ntfy_topic": "family-derek",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    anthony = client.post(
        "/api/users",
        json={
            "name": "Anthony",
            "ntfy_topic": "family-anthony",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    janet = client.post(
        "/api/users",
        json={
            "name": "Janet",
            "ntfy_topic": "family-janet",
            "notify_when_next_to_book": True,
            "notify_when_next_to_book_repeat_daily": True,
            "notify_reminders": [],
        },
    ).json()
    home = client.post(
        "/api/users",
        json={
            "name": "Home",
            "ntfy_topic": "family-home",
            "notify_when_next_to_book": False,
            "include_in_laundry_next_ranking": False,
            "notify_reminders": [],
        },
    ).json()

    # Derek 12/23 (#1), Anthony 12/25 (#2), Janet 12/27 (#3); Home washes 1/1 -> earliest open 1/3
    client.post("/api/laundry/mark-washed", json={"user_id": derek["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/mark-washed", json={"user_id": anthony["id"], "target_date": "2026-12-25"})
    client.post("/api/laundry/mark-washed", json={"user_id": janet["id"], "target_date": "2026-12-27"})
    client.post("/api/laundry/mark-washed", json={"user_id": home["id"], "target_date": "2027-01-01"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Jan 1 & Jan 2 -> not open yet (Jan 1 washed, Jan 2 rest day)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 1, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 2, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Jan 3 00:00 (earliest open day) -> only #1 (Derek) is notified
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 3, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-derek"

    # Jan 4 00:00 -> grace day (1 day after 1/3); no broadcast yet
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 4, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Jan 5 00:00 (2 days after earliest open 1/3) -> broadcast to Anthony & Janet (Derek already notified once)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 5, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 2
    )
    topics_day5 = [m[0] for m in sent_messages[1:]]
    assert topics_day5 == ["family-anthony", "family-janet"]
    assert all("未有人預約洗衫" in m[1] and "1/5" in m[2] for m in sent_messages[1:])

    # Jan 6 00:00 -> only Janet (repeat_daily=True) gets nudged again; Anthony & Derek are deduplicated
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 6, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[-1][0] == "family-janet"


def test_escalation_waits_grace_period_when_top_priority_opted_out(client, db_session):
    derek = client.post(
        "/api/users",
        json={
            "name": "Derek",
            "ntfy_topic": "family-derek",
            "notify_when_next_to_book": False,
            "notify_reminders": [],
        },
    ).json()
    anthony = client.post(
        "/api/users",
        json={
            "name": "Anthony",
            "ntfy_topic": "family-anthony",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    home = client.post(
        "/api/users",
        json={
            "name": "Home",
            "include_in_laundry_next_ranking": False,
            "notify_reminders": [],
        },
    ).json()

    client.post("/api/laundry/mark-washed", json={"user_id": derek["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/mark-washed", json={"user_id": anthony["id"], "target_date": "2026-12-25"})
    client.post("/api/laundry/mark-washed", json={"user_id": home["id"], "target_date": "2027-01-01"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Jan 1–4: not open on Jan 1–2; Derek (#1) opted out on Jan 3–4 grace period -> does NOT skip to Anthony
    for day in (1, 2, 3, 4):
        assert (
            check_and_send_due_laundry_notifications(
                db_session, now_local=datetime(2027, 1, day, 0, 0, tzinfo=tz), sender=fake_sender
            )
            == 0
        )

    # Jan 5 00:00 (2 days after earliest open 1/3) -> escalates to Anthony
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 5, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-anthony"


def test_collect_clothes_reminders_multiple_slots_dedup_and_unwash(client, db_session):
    # Disabled by default for new users
    default_user = _create_user(client, "DefaultOff", ntfy_topic="family-off")
    assert default_user["collect_reminders"] == []

    # User with multiple post-wash collect reminder slots
    resp = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "notify_reminders": [],
            "collect_reminders": [
                {"day_offset": 0, "time": "21:00"},
                {"day_offset": 1, "time": "18:00"},
                {"day_offset": 1, "time": "21:00"},
            ],
        },
    )
    assert resp.status_code == 201
    alice = resp.json()
    assert alice["collect_reminders"] == [
        {"day_offset": 0, "time": "21:00"},
        {"day_offset": 1, "time": "18:00"},
        {"day_offset": 1, "time": "21:00"},
    ]

    # Alice marks Dec 20 as washed
    wash_res = client.post(
        "/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-20"}
    )
    assert wash_res.status_code == 200
    wash_req_id = wash_res.json()["winner"]["request_id"]

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Dec 20 20:59 -> too early for same-day 21:00 slot
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 20, 20, 59, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Dec 20 21:00 -> 1st slot fires (same day)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 20, 21, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[-1][0] == "family-alice"
    assert "啲衫差唔多乾啦" in sent_messages[-1][1]
    assert "今日" in sent_messages[-1][2]
    assert "得閒可以收返啲衫喔～" in sent_messages[-1][2]

    # Dec 20 21:05 -> deduplicated
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 20, 21, 5, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Dec 21 17:59 -> too early for next-day 18:00 slot
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 21, 17, 59, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # Dec 21 18:00 -> 2nd slot fires (next day)
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 21, 18, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert "尋日" in sent_messages[-1][2]

    # Unwash Dec 20 before 21:00 -> 3rd slot at Dec 21 21:00 must NOT fire
    assert client.post(f"/api/laundry/requests/{wash_req_id}/unwash").status_code == 200
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 21, 21, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )
    assert len(sent_messages) == 2

    # Slot window does not leak to later days: wash Dec 10 should NOT fire on Dec 12 for +1 day slot
    client.post(
        "/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-10"}
    )
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 12, 19, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )


def test_booking_reminder_fires_next_cycle_after_same_day_wash(client, db_session):
    alice = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "notify_reminders": [],
            "booking_reminder_days": 7,
        },
    ).json()

    # Alice last washed Dec 15
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-15"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # Dec 22 00:00 (7 days later) -> reminder fires
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 22, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )

    # Alice washes on that very same day (Dec 22)
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-22"})

    # 7 days later (Dec 29 00:00) -> reminder must fire again for the new wash cycle
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 29, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert len(sent_messages) == 2


def test_unwashed_past_booking_notifies_top_priority_first_and_escalates_2_days_later(
    client, db_session
):
    derek = client.post(
        "/api/users",
        json={
            "name": "Derek",
            "ntfy_topic": "family-derek",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    anthony = client.post(
        "/api/users",
        json={
            "name": "Anthony",
            "ntfy_topic": "family-anthony",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    nicole = client.post(
        "/api/users",
        json={
            "name": "Nicole",
            "ntfy_topic": "family-nicole",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    home = client.post(
        "/api/users",
        json={
            "name": "Home",
            "include_in_laundry_next_ranking": False,
            "notify_reminders": [],
        },
    ).json()

    # Nicole washed 12/30, Derek 12/23 (#1), Anthony 12/25 (#2); Home booked 1/1 but never marked washed
    client.post("/api/laundry/mark-washed", json={"user_id": derek["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/mark-washed", json={"user_id": anthony["id"], "target_date": "2026-12-25"})
    client.post("/api/laundry/mark-washed", json={"user_id": nicole["id"], "target_date": "2026-12-30"})
    client.post("/api/laundry/requests", json={"user_id": home["id"], "target_date": "2027-01-01"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # 1/2 00:00 (first open day after unwashed 1/1 booking) -> ONLY #1 (Derek) is notified, NOT escalated
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 2, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-derek"
    assert "輪到你優先約洗衫啦" in sent_messages[0][1]

    # 1/3 00:00 -> grace day, no escalation yet
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 3, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # 1/4 00:00 (2 days after 1/2) -> escalates and broadcasts to Anthony & Nicole
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2027, 1, 4, 0, 0, tzinfo=tz), sender=fake_sender
        )
        == 2
    )
    assert [m[0] for m in sent_messages[1:]] == ["family-anthony", "family-nicole"]


def test_next_candidate_midnight_window_is_15_minutes(client, db_session):
    alice = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "notify_when_next_to_book": True,
            "notify_reminders": [],
        },
    ).json()
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-10"})

    sent_messages = []

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        sent_messages.append((topic, title, message))
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")

    # 00:15 is outside the 15-minute window -> must NOT fire
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 20, 0, 15, tzinfo=tz), sender=fake_sender
        )
        == 0
    )

    # 00:14 is inside the 15-minute window -> fires
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 20, 0, 14, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert sent_messages[0][0] == "family-alice"


def test_mark_washed_delay_preserves_rest_day_before_future_washed_date(client, db_session):
    from datetime import date
    from app.services.laundry import mark_laundry_washed

    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")
    eve = _create_user(client, "Eve")

    # Eve already washed Dec 23 (blocks Dec 22, 23, 24); Bob requested Dec 20
    client.post("/api/laundry/mark-washed", json={"user_id": eve["id"], "target_date": "2026-12-23"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-20"})

    # Alice washes Dec 20 -> Bob cannot land on Dec 22 (day before Eve's Dec 23 wash), moves to Dec 25
    mark_laundry_washed(
        db_session,
        user_id=alice["id"],
        target_date=date(2026, 12, 20),
        today=date(2026, 12, 20),
    )

    assert client.get("/api/laundry/day/2026-12-22").json()["state"] == "open"
    assert client.get("/api/laundry/day/2026-12-23").json()["winner"]["user"]["name"] == "Eve"
    assert client.get("/api/laundry/day/2026-12-25").json()["winner"]["user"]["name"] == "Bob"


def test_laundry_history_returns_recent_washes(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-01"})
    client.post("/api/laundry/mark-washed", json={"user_id": bob["id"], "target_date": "2026-12-10"})
    client.post("/api/laundry/requests", json={"user_id": alice["id"], "target_date": "2026-12-20"})

    history = client.get("/api/laundry/history?limit=10").json()
    assert len(history) == 2
    assert [h["user"]["name"] for h in history] == ["Bob", "Alice"]
    assert [h["target_date"] for h in history] == ["2026-12-10", "2026-12-01"]
