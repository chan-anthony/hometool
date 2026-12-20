def _create_user(client, name: str, lunch: bool = True, dinner: bool = True) -> dict:
    resp = client.post(
        "/api/users",
        json={
            "name": name,
            "in_lunch_rotation": lunch,
            "in_dinner_rotation": dinner,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _log_dish(client, user_id: int, wash_date: str, meal_type: str) -> dict:
    resp = client.post(
        "/api/dishes/logs",
        json={"user_id": user_id, "wash_date": wash_date, "meal_type": meal_type},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_dishes_lunch_and_dinner_counted_separately(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    # Alice washes Lunch 3 times, Bob washes Dinner 2 times
    _log_dish(client, alice["id"], "2026-12-10", "lunch")
    _log_dish(client, alice["id"], "2026-12-11", "lunch")
    _log_dish(client, alice["id"], "2026-12-12", "lunch")

    _log_dish(client, bob["id"], "2026-12-10", "dinner")
    _log_dish(client, bob["id"], "2026-12-11", "dinner")

    overview = client.get("/api/dishes/overview").json()
    assert overview["lunch"]["next_dishwasher"]["user"]["name"] == "Bob"
    assert overview["lunch"]["next_dishwasher"]["effective_count"] == 0
    assert overview["dinner"]["next_dishwasher"]["user"]["name"] == "Alice"
    assert overview["dinner"]["next_dishwasher"]["effective_count"] == 0


def test_dishes_same_meal_longest_idle_tie_breaker(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    # Both have 1 dinner wash; Alice's dinner wash was earlier (Dec 5 vs Dec 15)
    _log_dish(client, alice["id"], "2026-12-05", "dinner")
    _log_dish(client, bob["id"], "2026-12-15", "dinner")

    # Even if Alice washed LUNCH yesterday (Dec 19), dinner tie-break must use DINNER last wash only
    _log_dish(client, alice["id"], "2026-12-19", "lunch")

    overview = client.get("/api/dishes/overview").json()
    assert overview["dinner"]["next_dishwasher"]["user"]["name"] == "Alice"
    assert overview["dinner"]["next_dishwasher"]["last_washed_date"] == "2026-12-05"


def test_dishes_late_joiner_matches_current_group_minimum(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    # Alice washes dinner 5 times, Bob washes dinner 4 times -> group min is 4
    for d in range(1, 6):
        _log_dish(client, alice["id"], f"2026-12-0{d}", "dinner")
    for d in range(1, 5):
        _log_dish(client, bob["id"], f"2026-12-1{d}", "dinner")

    # Charlie joins later
    charlie = _create_user(client, "Charlie")
    assert charlie["dinner_count_offset"] == 4
    assert charlie["lunch_count_offset"] == 0

    overview = client.get("/api/dishes/overview").json()
    board = overview["dinner"]["leaderboard"]
    # Charlie has effective=4 (never washed -> goes first), Bob has effective=4, Alice has effective=5
    assert [m["user"]["name"] for m in board] == ["Charlie", "Bob", "Alice"]
    assert board[0]["effective_count"] == 4
    assert board[0]["actual_count"] == 0
    assert board[0]["count_offset"] == 4

    # Once Charlie washes dinner once, Charlie's effective becomes 5 -> Bob (4) is now next!
    _log_dish(client, charlie["id"], "2026-12-20", "dinner")
    overview_after = client.get("/api/dishes/overview").json()
    assert overview_after["dinner"]["next_dishwasher"]["user"]["name"] == "Bob"


def test_dishes_leave_and_rejoin_matches_minimum(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    _log_dish(client, alice["id"], "2026-12-01", "lunch")
    _log_dish(client, bob["id"], "2026-12-02", "lunch")

    # Bob leaves lunch rotation while Alice washes 4 more times (Alice = 5)
    assert client.patch(f"/api/users/{bob['id']}", json={"in_lunch_rotation": False}).status_code == 200
    for d in range(3, 7):
        _log_dish(client, alice["id"], f"2026-12-0{d}", "lunch")

    # Bob rejoins lunch rotation -> offset should bring Bob from 1 up to 5 (offset=4)
    resp = client.patch(f"/api/users/{bob['id']}", json={"in_lunch_rotation": True})
    assert resp.status_code == 200
    updated_bob = resp.json()
    assert updated_bob["lunch_count_offset"] == 4

    overview = client.get("/api/dishes/overview").json()
    board = overview["lunch"]["leaderboard"]
    assert board[0]["user"]["name"] == "Bob"
    assert board[0]["effective_count"] == 5
    assert board[1]["user"]["name"] == "Alice"
    assert board[1]["effective_count"] == 5


def test_dishes_only_one_person_per_meal_per_day_and_deselect(client):
    alice = _create_user(client, "Alice")
    bob = _create_user(client, "Bob")

    overview_initial = client.get("/api/dishes/overview").json()
    today = overview_initial["today"]

    # Alice washes today's lunch
    _log_dish(client, alice["id"], today, "lunch")
    ov1 = client.get("/api/dishes/overview").json()
    assert len(ov1["lunch"]["today_logged_by"]) == 1
    assert ov1["lunch"]["today_log"]["user"]["name"] == "Alice"

    # Bob is selected for today's lunch instead -> replaces Alice (still only 1 person)
    _log_dish(client, bob["id"], today, "lunch")
    ov2 = client.get("/api/dishes/overview").json()
    assert len(ov2["lunch"]["today_logged_by"]) == 1
    assert ov2["lunch"]["today_log"]["user"]["name"] == "Bob"

    # Deselect Bob by deleting today_log.id
    log_id = ov2["lunch"]["today_log"]["id"]
    assert client.delete(f"/api/dishes/logs/{log_id}").status_code == 200
    ov3 = client.get("/api/dishes/overview").json()
    assert ov3["lunch"]["today_log"] is None
    assert ov3["lunch"]["today_logged_by"] == []


def test_dish_logs_date_range_filtering_and_404_delete(client):
    alice = _create_user(client, "Alice")
    _log_dish(client, alice["id"], "2026-11-30", "lunch")
    _log_dish(client, alice["id"], "2026-12-05", "lunch")
    _log_dish(client, alice["id"], "2026-12-20", "dinner")
    _log_dish(client, alice["id"], "2027-01-02", "lunch")

    dec_logs = client.get("/api/dishes/logs?start_date=2026-12-01&end_date=2026-12-31").json()
    assert len(dec_logs) == 2
    assert {l["wash_date"] for l in dec_logs} == {"2026-12-05", "2026-12-20"}

    assert client.delete("/api/dishes/logs/999999").status_code == 404


def test_all_users_paused_returns_none_next_dishwasher(client):
    _create_user(client, "Alice", lunch=False, dinner=False)
    ov = client.get("/api/dishes/overview").json()
    assert ov["lunch"]["next_dishwasher"] is None
    assert ov["dinner"]["next_dishwasher"] is None
