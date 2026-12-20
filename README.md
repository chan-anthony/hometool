# Home Tools — Family Laundry & Dishwashing Manager

Self-hosted family web app built with **Python (FastAPI) + React (TypeScript/Tailwind) + PostgreSQL**, paired with a standalone self-hosted **`ntfy`** push notification stack.

## Features

### 1. Laundry Scheduler
- Family members mark dates they want to wash clothes on a shared calendar.
- **Automatic Conflict Resolution**: If multiple members mark the same date, the member who has gone the **longest since their previous washed date** (never washed = highest priority) automatically gets the date.
- **Dynamic Re-Evaluation**: Marking any date as **Washed** immediately updates that member's last-washed date and re-evaluates upcoming contested dates.
- **Configurable `ntfy` Reminders**: Each member sets their own `ntfy` topic and lead time (in hours before `00:00` local time of their assigned washing date).

### 2. Dishwashing Rotation (Lunch & Dinner Separate)
- **Separate Tracking**: Lunch and Dinner counts and rotations are completely independent.
- **Fair Next-Dishwasher Algorithm**:
  1. Lowest effective wash count goes next.
  2. Tie-breaker: longest time since last washing **the same meal**.
- **Flexible Participation**: Each family member can join or pause Lunch and Dinner rotations independently.
- **Fair Late-Joiner Offset**: Joining (or rejoining) a meal rotation automatically sets a count offset to match the current active group minimum so newcomers aren't forced to wash consecutively.

### 3. Home-LAN Friendly
- Simple **profile picker (no PIN)** remembered per browser/phone, with 1-tap switching.

---

## Quick Start (Docker Compose)

### Step 1: Start Self-Hosted `ntfy` (Separate Compose Stack)
```bash
cd ntfy
docker compose up -d
cd ..
```

### Step 2: Configure & Start Home Tools (`hometool` + `postgres`)
```bash
cp .env.example .env
# Edit .env if needed (TZ, NTFY_BASE_URL, ports)
docker compose up -d --build
```

Open **`http://<your-server-ip>:8080`** in your browser or phone!
Interactive FastAPI Swagger docs are available at **`http://<your-server-ip>:8080/docs`**.

---

## Running Automated Tests

You can run the backend unit & API test suite right inside the `hometool` container:

```bash
docker compose exec hometool pytest -v
```

Or locally with Python 3.12:

```bash
cd backend
pip install -r requirements.txt
pytest -v
```

---

## Future Home Assistant Integration

Because all state is exposed via clean JSON endpoints (documented at `/docs`), you can pull live data into Home Assistant with standard `rest` sensors, e.g.:
- `GET /api/dishes/overview` -> `lunch.next_dishwasher.user.name`, `dinner.next_dishwasher.user.name`
- `GET /api/laundry/day/YYYY-MM-DD` -> `winner.user.name`, `state`, `has_conflict`
