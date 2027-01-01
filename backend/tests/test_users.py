from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.models import LaundryNotification
from app.services.notifications import check_and_send_due_laundry_notifications


def test_user_validation_and_duplicate_name_rejected(client):
    assert client.post("/api/users", json={"name": "   "}).status_code == 400

    res = client.post("/api/users", json={"name": "Alice"})
    assert res.status_code == 201
    assert res.json()["notify_reminders"] == [{"day_offset": 0, "time": "07:00"}]

    # Duplicate name rejected
    assert client.post("/api/users", json={"name": "Alice"}).status_code == 409

    # Invalid reminder time format & positive day_offset rejected
    assert (
        client.post(
            "/api/users",
            json={"name": "BadTime", "notify_reminders": [{"day_offset": 0, "time": "25:99"}]},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/users",
            json={"name": "FutureOffset", "notify_reminders": [{"day_offset": 1, "time": "07:00"}]},
        ).status_code
        == 422
    )


def test_notification_without_topic_returns_400(client):
    user = client.post("/api/users", json={"name": "NoTopic"}).json()
    assert client.post(f"/api/users/{user['id']}/test-notification").status_code == 400


def test_delete_user_cascades_notifications_and_logs(client, db_session):
    user = client.post(
        "/api/users",
        json={"name": "Alice", "ntfy_topic": "family-alice"},
    ).json()

    client.post("/api/laundry/requests", json={"user_id": user["id"], "target_date": "2026-12-25"})
    client.post(
        "/api/dishes/logs",
        json={"user_id": user["id"], "wash_date": "2026-12-20", "meal_type": "lunch"},
    )

    def fake_sender(topic: str, title: str, message: str, **_kwargs):
        return True, f"http://ntfy/{topic}", "ok"

    tz = ZoneInfo("Asia/Hong_Kong")
    assert (
        check_and_send_due_laundry_notifications(
            db_session, now_local=datetime(2026, 12, 25, 7, 0, tzinfo=tz), sender=fake_sender
        )
        == 1
    )
    assert len(db_session.scalars(select(LaundryNotification)).all()) == 1

    # Deleting user must cascade laundry_requests, dish_logs, and laundry_notifications
    assert client.delete(f"/api/users/{user['id']}").status_code == 200
    assert len(db_session.scalars(select(LaundryNotification)).all()) == 0
    assert client.get("/api/dishes/logs").json() == []
    assert client.get("/api/laundry/day/2026-12-25").json()["state"] == "open"


def test_health_info_and_test_notification_endpoint(client, monkeypatch):
    assert client.get("/api/health").json() == {"status": "ok"}

    info = client.get("/api/info").json()
    assert info["timezone"] == "Asia/Hong_Kong"
    assert "current_local_time" in info

    user = client.post("/api/users", json={"name": "Alice", "ntfy_topic": "family-alice"}).json()

    def fake_send(topic: str, title: str, message: str, **_kwargs):
        return True, f"http://ntfy/{topic}", "Notification sent"

    monkeypatch.setattr("app.routers.users.send_ntfy_message", fake_send)
    res = client.post(f"/api/users/{user['id']}/test-notification")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["topic"] == "family-alice"
