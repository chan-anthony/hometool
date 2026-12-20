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

    # Now Alice washes on Dec 22 -> Dec 25 dynamically flips to Bob (Dec 10 < Dec 22)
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

    # 11:59 on Dec 24 is 12h 1m before Dec 25 00:00 -> should NOT send yet
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 24, 11, 59, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 0
    assert len(sent_messages) == 0

    # 12:00 on Dec 24 is exactly 12h before Dec 25 00:00 -> should send to Alice (winner)
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 24, 12, 0, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 1
    assert sent_messages[0][0] == "family-alice"

    # Running again 5 mins later should NOT duplicate
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 24, 12, 5, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 0
    assert len(sent_messages) == 1

    # If Alice washes on Dec 24, Bob becomes winner for Dec 25 and gets notified
    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-24"})
    count = check_and_send_due_laundry_notifications(
        db_session,
        now_local=datetime(2026, 12, 24, 13, 0, tzinfo=tz),
        sender=fake_sender,
    )
    assert count == 1
    assert sent_messages[1][0] == "family-bob"
