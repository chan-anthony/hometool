<div align="center">
  <img src="docs/assets/logo.svg" alt="Home Tools Logo" width="72" height="72" />
  <h1>Home Tools（家庭小工具）</h1>
  <p>
    <strong>A simple, phone-friendly family web app for laundry and dishwashing.</strong><br />
    Runs on your own server with Docker Compose and sends push alerts with <code>ntfy</code>.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12" />
    <img src="https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black" alt="React + TypeScript" />
    <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
    <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker Compose" />
    <img src="https://img.shields.io/badge/PWA-Phone%20App-6366f1" alt="PWA Phone App" />
    <img src="https://img.shields.io/badge/Language-繁體中文%20%7C%20EN-blue" alt="Traditional Chinese and English" />
  </p>
</div>

---

## Screenshots

<div align="center">
  <table>
    <tr>
      <td align="center" valign="top">
        <strong>Desktop View (Dark Theme)</strong><br /><br />
        <img src="docs/assets/laundry-desktop.png" alt="Desktop Laundry Calendar" width="460" />
      </td>
      <td align="center" valign="top">
        <strong>Phone View</strong><br /><br />
        <img src="docs/assets/laundry-mobile.png" alt="Mobile Laundry Calendar" width="240" />
      </td>
    </tr>
  </table>
</div>

---

## Key Features

| Feature | What It Does |
| :--- | :--- |
| 👕 **Laundry** | 1-tap booking &amp; mark-washed calendar, fair priority rules, and automatic +1 rest-day rescheduling |
| 🍽️ **Dishes** | Counts Lunch and Dinner separately, highlights who washes today, and includes a 1-tap calendar |
| 🔔 **Push Alerts** | Traditional Chinese `ntfy` alerts for wash-day, collect-clothes, reschedule, and opt-in booking reminders |
| 📱 **Made for Phones** | Dark theme, big 1-tap buttons, Traditional Chinese (default) or English, and PWA phone app support |
| 🛠️ **Debug &amp; Backup** | Optional Debug Mode for priority explanations, member `ntfy` setup/testing, and JSON backup/restore |

---

### 👕 Laundry（洗衣）
- **1-Tap Booking &amp; Mark Washed**: Pick any date on the calendar and tap a member to book/cancel or mark/undo washed.
- **Fair Turn Rule**: If more than one person wants the same day, whoever waited the longest since their last wash goes first, with a confirmation popup when taking top priority.
- **Auto Delay With 1 Rest Day**: Keeps at least 1 rest day (`+2 days`) between upcoming washes—later bookings shift forward automatically and send an `ntfy` notice with the new date.
- **Smart Push Reminders (`ntfy`)**:
  - **Wash-day reminders**: Configurable day-before alerts, wash-day reminders, and same-day follow-ups until marked washed.
  - **Collect-clothes reminders**: Optional post-wash reminders to take down dried clothes.
  - **Booking reminders** *(opt-in per member, off by default)*: Notify at `00:00` after **N idle days** without a wash/booking (with optional repeat), or when no future booking exists and you have **top wash priority** (with optional daily repeat, broadcasting to other opted-in members if left unbooked).

### 🍽️ Dishes（洗碗）
- **Lunch &amp; Dinner Counted Separately**: Each person can join or pause Lunch and Dinner on their own in Settings.
- **Fair Rotation**: Whoever washed the fewest times goes first (ties broken by longest wait). Joining members start at the group's lowest count so it stays fair.
- **1-Tap Calendar Logging**: Pick any date on the calendar and tap a member in Lunch or Dinner to log or undo (today's next-up person is highlighted), with a warning before deleting past records.

### 📱 Easy for Everyone at Home
- **No Login Needed**: Open the page and tap right away. Clean 3-tab layout (**洗衣**, **洗碗**, **設定**) with 10 user colors.
- **Install on Your Phone (PWA)**: Add to your phone home screen on Android Chrome or iOS Safari to open full-screen with no URL bar.
- **Server Timezone**: Always uses the server's timezone (`TZ`), even when someone is traveling.
- **Debug &amp; Backup**: Turn on **Debug 模式** at the bottom to inspect priority calculations, configure/test member `ntfy` topics, adjust the laundry next-to-book ranking pool, or **download / restore** a full JSON backup.

---

## Quick Start (Docker Compose)

### 1. Start `ntfy` & Set Up Auth *(Optional — for Push Alerts)*

`ntfy` ships with authentication enabled by default (`ntfy/config/server.yml`, `auth-default-access: "deny-all"`).

```bash
cd ntfy
cp .env.example .env
# Edit .env to set NTFY_PORT, TZ, and NTFY_PUBLIC_URL if needed
docker compose up -d

# 1. Create a user & access token for home-tools
docker compose exec -it ntfy ntfy user add hometools
docker compose exec ntfy ntfy access hometools 'home-laundry-*' write-only
docker compose exec ntfy ntfy token add --label="home-tools" hometools

# 2. Create one shared family user (for both Phone App and Web App)
docker compose exec -it ntfy ntfy user add family
docker compose exec ntfy ntfy access family 'home-laundry-*' read-only
cd ..
```

- **Home Tools**: Copy the generated `tk_...` token into `NTFY_TOKEN` in `.env`.
- **Phone App (Android / iOS)**: In the **ntfy** app, open **Settings → Manage users → Add new user** (server URL + `family` username/password), then tap **+ → Use another server** and subscribe to your own topic (e.g. `home-laundry-anthony`).
- **Web App (Browser)**: Open `http://<your-server-ip>:8090`, click **Sign in** with `family`, and subscribe to your own topic.

See [ntfy/README.md](ntfy/README.md) for the full guide (admin user, token management, reverse proxy, and iOS tips).

### 2. Start Home Tools
```bash
cp .env.example .env
# Edit .env to set NTFY_TOKEN (and port, timezone, or ntfy URL if needed)
docker compose up -d --build
```

Open **`http://<your-server-ip>:8085`** on your phone or computer.  
API docs are at **`http://<your-server-ip>:8085/docs`**.

---

## Settings in `.env`

| Setting | Default | What It Means |
| :--- | :--- | :--- |
| `HOMETOOL_PORT` | `8085` | Port for the web app |
| `TZ` | `Asia/Hong_Kong` | Timezone for dates and reminders |
| `POSTGRES_USER` | `hometools` | Database username |
| `POSTGRES_PASSWORD` | `hometools` | Database password |
| `POSTGRES_DB` | `hometools` | Database name |
| `NTFY_BASE_URL` | `http://host.docker.internal:8090` | Your `ntfy` server address (or `https://ntfy.sh`) |
| `NTFY_TOKEN` | *(empty)* | Optional password token for `ntfy` |
| `NOTIFICATION_POLL_SECONDS` | `60` | How often (in seconds) to check for due reminders |

---

## Folder Structure

```text
home-tools/
├── backend/                  # Python FastAPI server + automated tests
│   ├── app/
│   │   ├── routers/          # API routes (users, laundry, dishes, backup)
│   │   ├── services/         # Rules for laundry, dishes, and ntfy alerts
│   │   ├── main.py           # App startup and web file serving
│   │   ├── models.py         # Database tables
│   │   └── schemas.py        # Request and response formats
│   └── tests/                # Automated tests
├── frontend/                 # React + TypeScript + Tailwind web UI
│   ├── public/               # App icons, PWA manifest, service worker
│   └── src/
│       ├── api/              # API helper
│       ├── components/       # Laundry, Dishes, Settings, ConfirmModal, AutoFitText
│       ├── utils/            # Date helpers
│       ├── i18n.tsx          # Traditional Chinese & English text
│       └── App.tsx           # Main 3-tab layout & Debug Mode switch
├── ntfy/                     # Separate Docker Compose setup for ntfy
│   ├── config/server.yml     # ntfy auth, cache & keepalive configuration
│   ├── .env.example          # Example ntfy settings (port, timezone, public URL)
│   ├── docker-compose.yml
│   └── README.md             # Full ntfy user, phone, web app & token guide
├── docs/assets/              # Logo and screenshots for README
├── Dockerfile                # Builds both frontend and backend
├── docker-compose.yml        # Runs hometool + postgres
└── .env.example              # Example settings file
```

---

## Run Tests

```bash
# Inside Docker
docker compose exec hometool pytest -v

# Or locally with Python 3.12
cd backend
pip install -r requirements.txt
pytest -v
```

---

## Home Assistant (Optional)

All data is available as JSON (`/docs`), so you can read it in Home Assistant with `rest` sensors:

- `GET /api/dishes/overview` → who washes Lunch and Dinner today
- `GET /api/laundry/day/YYYY-MM-DD` → who washes clothes on a given date
