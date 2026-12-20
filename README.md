<div align="center">
  <img src="docs/assets/logo.svg" alt="Home Tools Logo" width="72" height="72" />
  <h1>Home Tools（家庭小工具）</h1>
  <p>
    <strong>Self-hosted, phone-first family laundry scheduler &amp; dishwashing rotation manager.</strong><br />
    Built with FastAPI, React, Tailwind CSS, PostgreSQL, and self-hosted <code>ntfy</code> push notifications.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12" />
    <img src="https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black" alt="React + TypeScript" />
    <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
    <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker Compose" />
    <img src="https://img.shields.io/badge/Language-繁體中文%20%7C%20EN-blue" alt="Traditional Chinese and English" />
  </p>
</div>

---

## Screenshots

<div align="center">
  <table>
    <tr>
      <td align="center" valign="top">
        <strong>Desktop Calendar View (Always-On Dark Theme)</strong><br /><br />
        <img src="docs/assets/laundry-desktop.png" alt="Desktop Laundry Calendar" width="460" />
      </td>
      <td align="center" valign="top">
        <strong>Phone-First Layout</strong><br /><br />
        <img src="docs/assets/laundry-mobile.png" alt="Mobile Laundry Calendar" width="240" />
      </td>
    </tr>
  </table>
</div>

---

## Features

### 👕 Laundry Scheduler（洗衣排班）
- **One-Tap Booking & Completion**: Large thumb-friendly buttons per family member—no login screen or profile switching required.
- **Fair Conflict Arbitration**: When multiple members want the same date, the member who has waited the **longest since their last washed date** (never washed = highest priority) automatically gets the slot.
- **Automatic +2-Day Cascading Reschedule**: Marking a date as **Washed** enforces at least **1 rest day** (`+2 days` spacing) across consecutive upcoming schedules, automatically delaying affected appointments and pushing Traditional Chinese `ntfy` notices with the new date and days from today. Past schedules (`< today`) are never touched, and undo/re-mark is idempotent.
- **Smart Earliest Open Date**: Automatically selects the earliest conflict-free bookable date on load, with quick **`最快可預約 (N天後)`** and **`今天`** shortcut chips.
- **Flexible `ntfy` Reminders**: Defaults to **`07:00` on the washing day**, with 1-tap multi-select presets and custom day/time pickers for **before-day** heads-up notices and **same-day follow-up** nudges if not yet marked washed (automatically stops once marked washed).

### 🍽️ Dishwashing Rotation（洗碗輪班）
- **Separate Lunch & Dinner Tracking**: Lunch and Dinner counts and rotations are completely independent.
- **Fair Next-Dishwasher Algorithm**:
  1. Lowest effective wash count goes next.
  2. Tie-breaker: longest time since last washing **the same meal**.
- **Late-Joiner Fairness**: Joining or rejoining a meal rotation automatically sets a count offset matching the current active group minimum.
- **One-Tap Logging**: Tap any family member's button directly on the Lunch or Dinner card to log today's wash.

### 📱 Designed for Family Phones
- **Always-On Dark Theme**: High-contrast dark charcoal palette with sharp solid colors for confirmed washes and subtle dashed pills for pending schedules.
- **Bilingual UI**: **Traditional Chinese (`繁體中文`)** by default, with 1-tap switching to **English**.
- **Clean 4-Tab Layout**: **洗衣 (Laundry)**, **洗碗 (Dishes)**, **紀錄 (History)**, and **設定 (Settings)**—plus a bottom **Debug Mode** toggle that reveals calculation details and `ntfy` diagnostics only when needed.

---

## Project Structure

```text
home-tools/
├── backend/                  # FastAPI backend + SQLAlchemy + pytest suite
│   ├── app/
│   │   ├── routers/          # REST endpoints (users, laundry, dishes)
│   │   ├── services/         # Fairness algorithms, cascading delay & ntfy scheduler
│   │   ├── config.py         # Environment configuration
│   │   ├── database.py       # SQLAlchemy engine & session setup
│   │   ├── main.py           # FastAPI app, startup schema sync & SPA serving
│   │   ├── models.py         # ORM models
│   │   └── schemas.py        # Pydantic request/response schemas
│   └── tests/                # Automated pytest test suite
├── frontend/                 # React + TypeScript + Vite + Tailwind CSS
│   ├── public/
│   │   └── favicon.svg       # Browser tab logo
│   └── src/
│       ├── api/              # Typed REST client
│       ├── components/       # LaundryView, DishesView, HistoryView, SettingsView
│       ├── i18n.tsx          # Traditional Chinese (default) & English dictionary
│       └── App.tsx           # App shell, navigation & Debug Mode toggle
├── ntfy/                     # Standalone self-hosted ntfy Docker Compose stack
│   ├── docker-compose.yml
│   └── README.md
├── docs/
│   └── assets/               # README logo & screenshots
├── Dockerfile                # Multi-stage Node 22 + Python 3.12 production image
├── docker-compose.yml        # Main stack (hometool + postgres:16-alpine)
└── .env.example              # Environment variable template
```

---

## Quick Start (Docker Compose)

### 1. Start Self-Hosted `ntfy` *(Optional Separate Stack)*
```bash
cd ntfy
docker compose up -d
cd ..
```

### 2. Configure & Launch Home Tools (`hometool` + `postgres`)
```bash
cp .env.example .env
# Edit .env if needed (TZ, NTFY_BASE_URL, ports, credentials)
docker compose up -d --build
```

Open **`http://<your-server-ip>:8080`** on your phone or browser.  
Interactive OpenAPI / Swagger docs are available at **`http://<your-server-ip>:8080/docs`**.

---

## Configuration (`.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HOMETOOL_PORT` | `8085` | Host port exposing the web UI and REST API |
| `TZ` | `Asia/Hong_Kong` | Local timezone used for calendar dates and `ntfy` reminder times |
| `POSTGRES_USER` | `hometools` | PostgreSQL username |
| `POSTGRES_PASSWORD` | `hometools` | PostgreSQL password |
| `POSTGRES_DB` | `hometools` | PostgreSQL database name |
| `NTFY_BASE_URL` | `http://host.docker.internal:8090` | Base URL of your self-hosted `ntfy` instance (or `https://ntfy.sh`) |
| `NTFY_TOKEN` | *(empty)* | Optional Bearer token if your `ntfy` server requires auth |
| `NOTIFICATION_POLL_SECONDS` | `60` | Background reminder check interval in seconds |

---

## Running Tests

Run the automated backend `pytest` suite inside the running container:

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

## Home Assistant Integration

All state is exposed over clean JSON REST endpoints (documented at `/docs`), making it easy to wire up Home Assistant `rest` sensors or embed the app as a sidebar panel:

- `GET /api/dishes/overview` → `lunch.next_dishwasher.user.name`, `dinner.next_dishwasher.user.name`
- `GET /api/laundry/day/YYYY-MM-DD` → `winner.user.name`, `state`, `has_conflict`
