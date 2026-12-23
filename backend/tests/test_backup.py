def test_backup_export_and_restore_roundtrip(client):
    alice = client.post(
        "/api/users",
        json={
            "name": "Alice",
            "ntfy_topic": "family-alice",
            "notify_reminders": [
                {"day_offset": -1, "time": "20:00"},
                {"day_offset": 0, "time": "07:00"},
            ],
            "collect_reminders": [
                {"day_offset": 1, "time": "18:00"},
                {"day_offset": 1, "time": "21:00"},
            ],
        },
    ).json()
    bob = client.post("/api/users", json={"name": "Bob"}).json()

    client.post("/api/laundry/mark-washed", json={"user_id": alice["id"], "target_date": "2026-12-10"})
    client.post("/api/laundry/requests", json={"user_id": bob["id"], "target_date": "2026-12-25"})
    client.post(
        "/api/dishes/logs",
        json={"user_id": alice["id"], "wash_date": "2026-12-20", "meal_type": "lunch"},
    )

    # Export backup
    export_resp = client.get("/api/backup/export")
    assert export_resp.status_code == 200
    assert "attachment;" in export_resp.headers.get("content-disposition", "")
    dump = export_resp.json()
    assert dump["version"] == 1
    assert len(dump["users"]) == 2
    assert len(dump["laundry_requests"]) == 2
    assert len(dump["dish_logs"]) == 1

    # Wipe everything and add a different user
    client.delete(f"/api/users/{alice['id']}")
    client.delete(f"/api/users/{bob['id']}")
    client.post("/api/users", json={"name": "TempUser"})
    assert [u["name"] for u in client.get("/api/users").json()] == ["TempUser"]

    # Restore backup
    restore_resp = client.post("/api/backup/restore", json=dump)
    assert restore_resp.status_code == 200
    assert restore_resp.json()["restored"] is True
    assert restore_resp.json()["counts"]["users"] == 2
    assert restore_resp.json()["counts"]["laundry_requests"] == 2
    assert restore_resp.json()["counts"]["dish_logs"] == 1

    # Verify restored state
    users_after = client.get("/api/users").json()
    assert [u["name"] for u in users_after] == ["Alice", "Bob"]
    assert users_after[0]["notify_reminders"] == [
        {"day_offset": -1, "time": "20:00"},
        {"day_offset": 0, "time": "07:00"},
    ]
    assert users_after[0]["collect_reminders"] == [
        {"day_offset": 1, "time": "18:00"},
        {"day_offset": 1, "time": "21:00"},
    ]
    assert client.get("/api/laundry/day/2026-12-10").json()["state"] == "washed"
    assert client.get("/api/laundry/day/2026-12-25").json()["winner"]["user"]["name"] == "Bob"
    assert len(client.get("/api/dishes/logs").json()) == 1

    # Verify creating a new user after restore works cleanly
    charlie = client.post("/api/users", json={"name": "Charlie"})
    assert charlie.status_code == 201


def test_restore_invalid_backup_does_not_wipe_existing_data(client):
    client.post("/api/users", json={"name": "Alice"})

    # Unknown user_id in laundry_requests must fail with 400 and leave Alice intact
    bad_payload = {
        "version": 1,
        "users": [],
        "laundry_requests": [
            {
                "id": 1,
                "user_id": 999,
                "target_date": "2026-12-25",
                "status": "active",
                "created_at": "2026-12-20T00:00:00Z",
            }
        ],
        "laundry_notifications": [],
        "dish_logs": [],
    }
    resp = client.post("/api/backup/restore", json=bad_payload)
    assert resp.status_code == 400
    assert [u["name"] for u in client.get("/api/users").json()] == ["Alice"]
