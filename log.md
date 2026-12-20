# Home Tools — Planning & Discussion Log

## 2026-12-20 — Initial Requirements, Open-Source Evaluation & Architecture Plan

### 1. User Objectives
Build/host a family home-tools service deployed via **Docker Compose** covering two core features:

1. **Laundry (Clothes Washing) Scheduler**
   - Family members can mark/request dates they want to wash their clothes.
   - **Conflict Resolution**: If multiple users mark the same date, the user who has waited the **longest since their previous washed date** gets priority for that date.
   - **Completion**: Once a user finishes washing, they mark that date as **washed** (which updates their last-washed date for future priority calculations).
   - **Notifications**: Send a reminder notification to the assigned user at a configurable interval before their scheduled washing date.

2. **Dishwashing Rotation Tracker**
   - Family members can join a **group** to participate in the dishwashing rotation.
   - Every time someone washes dishes, they mark it on that date as **Lunch** or **Dinner**.
   - **Lunch and Dinner are counted separately.**
   - **Next Dishwasher Selection** (computed independently for Lunch and Dinner):
     1. Count total washes per participating member — the member with the **fewest** washes is next.
     2. **Tie-breaker**: If counts are equal, the member who has gone the **longest time without washing dishes** is next.

---

### 2. Open-Source Project Evaluation

| Project | Stack / Docker | Objective 1 (Laundry Priority Booking) | Objective 2 (Dishwashing Least-Count + Tie-Break) | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Donetick** (`donetick/donetick`) | Go + React + SQLite, Docker | Not supported (recurring task manager, not multi-user date claiming with longest-idle arbitration) | Partial (has "Least Completed" assignee rotation, but separate Lunch/Dinner group pools & custom tie-break rules are awkward) | Heavy to fork/bend for Objective 1; breaks upstream updates |
| **Grocy** (`grocy/grocy`) | PHP + SQLite, Docker | Not supported | Weak (rigid chore scheduling, lacks custom fairness tie-breakers) | Overkill ERP; poor UX for simple family use |
| **bombsimon/laundry** | Go + React, Docker Compose | Partial (first-come-first-served slot booking + reminders, no longest-since-last-wash priority arbitration) | Not supported | Missing core conflict rule & entire Objective 2 |
| **LenoreChore / ChoreQuest / FamilyOS** | Node/Python/Docker | Not supported | Partial (generic chore lists / points / round-robin) | Does not match exact rules |

#### Conclusion: **Build from Scratch**
- Neither objective is a standard generic chore list—both rely on **specific, lightweight fairness algorithms** (priority date arbitration by longest idle time; separate Lunch/Dinner least-count + longest-idle tie-breaker).
- Forking a large codebase like Donetick or Grocy would require more work to strip/bend existing abstractions than building a clean, purpose-built app.
- Building from scratch yields a fast, mobile-friendly, zero-bloat UI tailored specifically to the family, packaged cleanly in a single `docker-compose.yml`.

---

### 3. Proposed Plan (Build from Scratch)

#### A. Recommended Architecture & Tech Stack
- **Architecture**: Single lightweight Docker container (with optional notification sidecar like `ntfy` if desired) managed via `docker-compose.yml`.
- **Backend**: Python (**FastAPI**) or Node.js (**TypeScript + Express/Hono**) with **SQLite** (persisted via Docker volume `./data:/app/data`) + built-in background job scheduler for laundry reminder notifications.
- **Frontend**: **React + Vite + Tailwind CSS** (responsive mobile-first web app / PWA, served directly by the backend so only 1 port & 1 container is needed).
- **Auth**: Simple family login (username + password/PIN or quick user-switcher with optional PIN for trusted home LAN).

#### B. Core Data Model (Draft)
- `users`: `id`, `name`, `username`, `password_hash`, `notify_channel`, `notify_target`, `notify_lead_hours` (configurable reminder interval), `created_at`
- `laundry_requests`: `id`, `user_id`, `target_date`, `status` (`requested` | `assigned` | `washed` | `cancelled`), `created_at`, `washed_at`
- `laundry_notifications`: `id`, `request_id`, `scheduled_for`, `sent_at`, `status`
- `dish_groups`: `id`, `name`, `created_at`
- `dish_group_members`: `group_id`, `user_id`, `meal_scope` (`both` | `lunch` | `dinner` or per-group), `active`, `joined_at`, `count_offset_lunch`, `count_offset_dinner`
- `dish_logs`: `id`, `group_id`, `user_id`, `wash_date`, `meal_type` (`lunch` | `dinner`), `created_at`

#### C. Core Algorithms (Draft)
1. **Laundry Date Arbitration (for a given `target_date`)**:
   - Gather all active requests for `target_date`.
   - For each requesting user, look up their most recent `washed` date strictly before `target_date` (if never washed, treat as `-infinity` / highest priority).
   - Rank candidates by:
     1. Oldest `last_washed_date` first (longest time without washing).
     2. Tie-breaker: earliest request timestamp (`created_at`), then `user_id`.
   - The top-ranked user holds the date; other requesters are marked as waitlisted/bumped (and optionally notified).
   - When the winning user marks the date as **washed**, their `last_washed_date` updates and future pending dates automatically re-evaluate if needed.
   - A background worker checks upcoming assigned dates every few minutes and sends a reminder when `now >= washing_date_start - user.notify_lead_hours` (sent once per assignment).

2. **Dishwashing Next-Up Algorithm (for a `group` + `meal_type` in `{lunch, dinner}`)**:
   - Filter to active members of the group participating in that meal.
   - For each member:
     - `count` = total `dish_logs` for `(group_id, user_id, meal_type)` (+ optional offset if joining late).
     - `last_washed` = most recent `wash_date` / `created_at` (to clarify: for that specific meal type or across both meals).
   - Sort ascending by:
     1. `count` (fewest washes first).
     2. `last_washed` (oldest / `NULL` first = longest time without washing).
     3. `joined_at` (deterministic final tie-breaker).
   - Rank #1 is displayed clearly as **"Next Dishwasher"** (with full leaderboard/transparency below).

#### D. Implementation Phases
1. **Phase 1 — Design Confirmation**: Confirm open questions below (notifications, auth, tie-break edge cases, tech stack).
2. **Phase 2 — Project Scaffold & DB Schema**: Set up backend, SQLite schema/migrations, and unit tests for both fairness algorithms.
3. **Phase 3 — Backend API & Notification Scheduler**: Implement Laundry API, Dishwashing API, user/group management, and reminder job.
4. **Phase 4 — Mobile-Friendly Frontend UI**: Calendar view for Laundry (mark date, see conflicts/priority, mark washed, configure reminder interval) + Dishes dashboard (next up for Lunch & Dinner, 1-tap log wash, group membership, history).
5. **Phase 5 — Dockerization & Verification**: Multi-stage `Dockerfile`, `docker-compose.yml`, end-to-end testing, and README.

---

### 4. Open Questions to Confirm Before Implementation
1. **Notification channel**: How should laundry reminders be delivered? (e.g., Telegram Bot, `ntfy` push app, Email/SMTP, Discord/LINE webhook, or Web Push)
2. **Authentication style**: Simple shared family home LAN mode (pick your profile / optional PIN) or full username + password accounts?
3. **Laundry details**:
   - Should "washing date" have a default start time (e.g., 09:00) so the reminder interval (e.g., 12 hours / 1 day before) calculates from a known time, or should users pick an interval in hours/days before midnight/morning?
   - Can a user request multiple upcoming dates at once, or only 1 pending date at a time?
4. **Dishwashing details**:
   - For the tie-breaker ("longer time which did not wash dishes"), should it check the last time they washed **that specific meal** (e.g., last Lunch wash for Lunch tie-break), or **any dish wash** (Lunch or Dinner combined)?
   - What does "join as a group" look like—one family group where members can join/leave (or opt in separately to Lunch vs Dinner), or multiple independent groups?
   - When a new member joins later, should their count start at `0` or match the current group minimum so they don't get stuck washing many days in a row?
5. **Preferred tech stack** (if any): e.g., Python (FastAPI) + React, or TypeScript (Node.js) + React, or Go + React?

---

## 2026-12-20 — Requirements Confirmed & Tech Stack / Database Discussion

### 1. Confirmed Decisions
- **Notifications**: `ntfy` push app (HTTP POST to configured ntfy server/topic — works with `ntfy.sh` or an optional self-hosted `ntfy` container in `docker-compose.yml`).
- **Authentication**: Simple home-LAN profile picker, **no PIN required** (remembers selected user in browser, easy user switching).
- **Laundry Reminder Anchor Time**: Default washing date start time set to **`00:00`** (local timezone configured via `TZ`). Configurable notification interval before `00:00` of the washing date.
- **Dishwashing Rules**:
  - **No separate groups needed** — single household user list; users can opt in/out of the **Lunch** and **Dinner** rotations independently.
  - **Lunch and Dinner tracked completely separately**.
  - **Tie-breaker**: Longest time since last washing **the same meal** (Lunch tie-break uses last Lunch wash; Dinner tie-break uses last Dinner wash).
  - **Late joiner fairness**: When a user joins (or rejoins) a meal rotation, their count offset is initialized/adjusted to match the **current minimum effective count** among active participants for that meal, preventing consecutive washes.

### 2. Tech Stack Comparison

#### Option A: Python (FastAPI) + React (Vite + Tailwind)
- **Advantages**:
  - Clean, readable backend logic; Python's standard `datetime` + `zoneinfo` makes date/timezone math (like `00:00` local anchors and `ntfy` intervals) straightforward and less error-prone.
  - Built-in interactive OpenAPI/Swagger UI (`/docs`) for testing and debugging.
  - Mature database/migration tooling (`SQLAlchemy` + `Alembic`) and great testing (`pytest`).
  - Strong fit if `home-tools` later expands into home-lab scripts or Home Assistant integrations.
- **Trade-offs**:
  - Two languages in the repository (Python backend + TypeScript frontend).

#### Option B: TypeScript (Node.js — Hono/Express or Fastify) + React (Vite + Tailwind)
- **Advantages**:
  - Single language (TypeScript) across backend and frontend, enabling shared types and validation schemas (e.g. `Zod`).
  - Unified toolchain (`npm`/`pnpm`) and end-to-end type safety with modern ORMs (`Drizzle` or `Prisma`).
  - Lightweight runtime with fast startup.
- **Trade-offs**:
  - JS `Date`/timezone handling requires extra care (e.g. using `luxon` or `date-fns-tz`).

### 3. Database Comparison: PostgreSQL vs. SQLite
- **PostgreSQL (Recommended given Docker Compose)**:
  - Native concurrency (no SQLite lock issues between web requests and the background `ntfy` scheduler).
  - Native `DATE`, `TIMESTAMPTZ`, and strict constraints/indexes.
  - Future-proof foundation if more tools are added to `home-tools`.
  - Minimal overhead in Docker Compose (`postgres:16-alpine` adds ~12 lines of YAML and ~40–60 MB RAM).
- **SQLite**:
  - Single container, zero DB server memory overhead, single-file backup.
  - Less ideal for concurrent background jobs or multi-service expansion.

### 4. Next Decision Needed
- Confirm choice of **Backend stack** (Python/FastAPI vs. TypeScript/Node.js) and **Database** (PostgreSQL confirmed?), plus whether to include a self-hosted `ntfy` container in `docker-compose.yml` or just point to `https://ntfy.sh` / an existing ntfy URL via env var.

---

## 2026-12-20 — Home Assistant Integration Notes & Separate Self-Hosted ntfy Compose

### 1. Why Python + React Helps for Future Home Assistant Integration (and Where Stack Doesn't Matter)
- **When stack doesn't matter**: Basic integrations via Home Assistant `rest` sensors, `rest_command`, webhooks, or embedding the web UI as an HA sidebar panel work identically with Python or TypeScript (both expose standard HTTP REST APIs).
- **Where Python has a real edge**:
  1. **Native HA `custom_components`**: Home Assistant itself is written in Python. If we later build a native HA integration (e.g., `sensor.next_lunch_dishwasher`, `sensor.next_dinner_dishwasher`, `calendar.family_laundry`), keeping the backend and HA client in Python avoids context-switching and allows sharing schemas/logic.
  2. **MQTT Discovery & Home-Lab Ecosystem**: Python has mature libraries (`paho-mqtt`, `aiomqtt`, `AppDaemon`) commonly used in HA setups if we later push live states into Home Assistant via MQTT auto-discovery.
  3. **FastAPI OpenAPI (`/docs`)**: Auto-generated OpenAPI schema makes wiring up HA `rest` sensors and `rest_command` calls effortless.
- **Note**: If future HA usage is strictly REST/iframe and single-language simplicity is preferred, TypeScript (Node.js) + React remains equally viable.

### 2. Confirmed `ntfy` Deployment Structure
- Self-hosted `binwiederhier/ntfy` will live in its **own separate Docker Compose file** (e.g., `ntfy/docker-compose.yml`), independent from the main `home-tools` `docker-compose.yml` (`app` + `postgres`).
- The main app will read `NTFY_BASE_URL` (and optional `NTFY_TOKEN`) from environment variables so it can target the self-hosted `ntfy` instance over LAN or a shared Docker network.

---

## 2026-12-20 — Final Stack Confirmed & Implementation Started

### Confirmed Final Stack
- **Backend**: Python 3.12 + FastAPI + SQLAlchemy 2 + Alembic + psycopg3 + httpx + APScheduler (or lightweight asyncio reminder loop)
- **Database**: PostgreSQL 16 (`postgres:16-alpine`)
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS (built and served statically by FastAPI in production for a single app container)
- **Notifications**: Self-hosted `binwiederhier/ntfy` in `ntfy/docker-compose.yml`, integrated via HTTP POST (`NTFY_BASE_URL` + per-user `ntfy_topic` + optional `NTFY_TOKEN`)
- **Deployment**:
  - `docker-compose.yml` (`app` + `postgres`)
  - `ntfy/docker-compose.yml` (standalone self-hosted `ntfy`)

### Implementation Summary (Completed)
- **Backend (`backend/app/`)**:
  - SQLAlchemy 2 models (`User`, `LaundryRequest`, `LaundryNotification`, `DishLog`) targeting PostgreSQL 16.
  - Laundry arbitration service (`services/laundry.py`): dynamically ranks conflicting requests by oldest `prev_washed_date` (never washed = highest priority), with tie-breaking by request time, and automatically re-evaluates upcoming dates when washes are marked.
  - Dishwashing rotation service (`services/dishes.py`): independent Lunch & Dinner tracking, lowest effective count -> longest idle since last **same-meal** wash, and late-joiner/rejoiner offset matching the current active group minimum.
  - `ntfy` scheduler (`services/notifications.py`): background poll anchored at `00:00` local timezone (`TZ`), deduplicated per `(target_date, user_id)` so priority flips still notify the new winner, plus per-user test notification endpoint.
  - Automated `pytest` suite in `backend/tests/test_laundry.py` and `backend/tests/test_dishes.py`.
- **Frontend (`frontend/src/`)**:
  - Mobile-first React + TypeScript + Tailwind UI with home-LAN profile picker (no PIN), Laundry calendar + priority queue, separate Lunch & Dinner dishwashing cards/leaderboards, and Family & `ntfy` settings.
- **Docker Compose**:
  - `Dockerfile` (multi-stage Node + Python 3.12) & `docker-compose.yml` (`app` + `postgres:16-alpine`).
  - `ntfy/docker-compose.yml` (standalone self-hosted `binwiederhier/ntfy`) + `ntfy/README.md`.
- **Verification Note**: Local Windows host does not have Python, Node.js, or Docker installed on PATH; run `docker compose up -d --build` and `docker compose exec app pytest -v` on the Docker host to build and verify.

---

## 2026-12-20 — Service Naming Update
- Renamed the Docker Compose service and container from `app` / `home-tools-app` to **`hometool`** (and port variable `APP_PORT` -> `HOMETOOL_PORT`) in `docker-compose.yml`, `.env.example`, and `README.md`.


---

## 2026-12-20 — Always-Dark Theme, Traditional Chinese i18n & Phone-First One-Tap UI

### 1. User Requirements
1. **Always-on Dark Theme**: Permanently use the dark charcoal/slate theme matching the attached reference screenshot; no light/dark theme toggle needed.
2. **Language Setting**: Support **Traditional Chinese (`zh-Hant`)** and **English (`en`)**, defaulting to **Traditional Chinese**.
3. **No Top-Right User Switcher**: Remove the top-right profile switcher and blocking profile-picker wall.
4. **Phone-First One-Tap Actions**: Make clicking easy for every family member on a phone (e.g., large per-user buttons to mark wanting to wash clothes or logging a wash directly).

### 2. Implementation Summary
- **Dark Theme (`frontend/index.html`, `frontend/src/index.css`, all components)**:
  - Set `class="dark"` and `color-scheme: dark` with `#14171c` background, `#161a21` cards, `#262d3a` borders, and high-contrast blue/emerald action buttons; removed any theme setting.
- **Internationalization (`frontend/src/i18n.tsx`, `frontend/src/main.tsx`, `frontend/src/components/SettingsView.tsx`, `frontend/src/App.tsx`)**:
  - Added `LanguageProvider` and `useI18n` hook with full Traditional Chinese (default) and English translations persisted in `localStorage` (`home_tools_language`).
  - Added a language selector in Settings (`繁體中文` / `English`) and a compact `EN / 繁中` toggle in the top header.
- **Direct Access Without User Switcher (`frontend/src/App.tsx`)**:
  - Removed the top-right profile switcher and deleted unused `frontend/src/components/ProfilePicker.tsx`.
  - App now opens straight into the schedule (with an inline first-member prompt only if 0 family members exist).
- **Phone-First Per-User Big Buttons**:
  - **Laundry (`frontend/src/components/LaundryView.tsx`)**: Placed the selected date panel above the calendar on mobile with `<` / `>` day-step controls, large thumb-friendly per-user **"想洗衫" / "Want to Wash"** toggle buttons (`min-h-[68px]`, one tap to request, tap again to cancel), and large per-user **"標記已洗" / "Mark Washed"** emerald buttons.
  - **Dishes (`frontend/src/components/DishesView.tsx`)**: Added large per-user 1-tap quick-log buttons on both Lunch and Dinner cards so any member can record washing today's meal in one tap.

### 3. Verification
- Verified production frontend build via `docker build --target frontend-builder .` (`tsc --noEmit && vite build` passed with exit code 0).


---

## 2026-12-20 — Simplified Layout, Key Laundry Status Card & Dedicated History Tab

### 1. User Requirements
1. **Remove「洗衣優先順序」section** from the Laundry view.
2. **Make key laundry info immediately obvious** for any selected date: who wants to wash, who should wash (priority winner), and who has washed.
3. **Move「最近洗衣紀錄」and「最近洗碗紀錄」to a dedicated「紀錄 / History」tab**, and **remove「輪班順序」** from the Dishes view.
4. **Overall goal**: Keep the web layout simple, clean, easy to use, and easy to understand.

### 2. Implementation Summary
- **Laundry (`frontend/src/components/LaundryView.tsx`)**:
  - Removed the top「洗衣優先順序」banner, verbose priority queue, and inline history card.
  - Added a clear at-a-glance status card at the top of the selected date panel showing **已洗完 (Washed By)**, **應該由誰洗 (Should Wash)**, and **想洗的人 (Want to Wash)**, right above the big one-tap per-user action buttons.
  - Added subtle emerald highlighting for washed dates on the calendar grid.
- **Dishes (`frontend/src/components/DishesView.tsx`)**:
  - Removed「輪班順序」(Rotation Standings) and inline「最近洗碗紀錄」, leaving only the Lunch/Dinner next-dishwasher cards with 1-tap per-user buttons and the compact manual log form.
- **New History Tab (`frontend/src/components/HistoryView.tsx`, `frontend/src/App.tsx`, `frontend/src/i18n.tsx`)**:
  - Created `HistoryView.tsx` combining **最近洗衣紀錄** and **最近洗碗紀錄** (with 全部 / 午餐 / 晚餐 filter and delete button).
  - Updated desktop and mobile bottom navigation to 4 tabs: **洗衣**, **洗碗**, **紀錄**, **設定**.

### 3. Verification
- Verified production frontend build via `docker build --target frontend-builder .` (`tsc --noEmit && vite build` passed with exit code 0).


---

## 2026-12-20 — Laundry Calculation Debug, Cleaner Status Card & Idempotent +2-Day Cascading Reschedule

### 1. User Requirements
1. **Remove「想洗的人」section** from the Laundry selected date card.
2. **Add a Calculation Debug section** in Laundry showing how "who should wash" is calculated.
3. **Cascading Laundry Delay + `ntfy` Reschedule Push**:
   - When someone marks a date as washed, enforce at least **1 rest day (`+2 days` spacing)** across all consecutive following pending schedules (e.g., if A2=Dec 3, A3=Dec 5, A4=Dec 7 and A1 marks Dec 2 washed → A2 moves to Dec 4, A3 → Dec 6, A4 → Dec 8).
   - Push an `ntfy` notification to every affected user with their new washing date.
   - **Idempotency edge case**: Undoing washed and re-marking the same date must not repeatedly shift already-valid schedules by `+1` or send duplicate notifications.

### 2. Implementation Summary
- **Backend (`backend/app/services/laundry.py`, `backend/app/services/notifications.py`)**:
  - Updated `_delay_pending_schedules_after_wash` to enforce `min_next_date = washed_date + 2 days` and advance `min_next_date = new_date + 2 days` across consecutive pending requests (stopping as soon as an appointment already satisfies `>= min_next_date` and skipping future washed dates `W` / `W+1`).
  - Added `send_laundry_rescheduled_notification` to push bilingual (Traditional Chinese + English) `ntfy` notifications with ASCII HTTP `Title` headers and `reschedule_sent`/`reschedule_failed` logging (so pre-wash reminders for the new date are never suppressed).
- **Frontend (`frontend/src/components/LaundryView.tsx`, `frontend/src/i18n.tsx`)**:
  - Removed the「想洗的人」row from the selected date status card.
  - Added a collapsible **計算詳情 (Debug) / Calculation Debug** section at the bottom of the Laundry page showing priority rules, live ranked breakdown for the selected date (`prev_washed_date`, `days_since_prev_wash`, `requested_at`), and all members' last washed dates.
- **Tests (`backend/tests/test_laundry.py`)**:
  - Added tests for multi-user consecutive cascading (`A1/A2/A3/A4`), `ntfy` reschedule push payloads, skipping already-washed future dates, non-suppression of regular reminders, and undo/re-mark idempotency.

### 3. Verification
- Frontend production build (`docker build --target frontend-builder .`) passed cleanly.
- Backend `pytest -v` in Docker: **10/10 passed**.


---

## 2026-12-20 — Laundry Mobile Polish, Calendar Visual Hierarchy, Past-Date Protection & Favicon

### 1. User Requirements & Refinements
1. **Calendar Color Hierarchy**:
   - **已洗完 (Washed)**: Sharp, vibrant solid user-color pill + emerald `✓` in the top-right corner.
   - **已預約 (Scheduled)**: Deep, muted dark-tinted pill with subtle dashed outline and solid left user-color accent bar.
   - **Selected Date & Today**: Neutral crisp white/slate highlights so they never clash with user colors.
2. **Full Names & All Candidates Visible on Phone**:
   - Show full wrapping user names inside mobile calendar cells (no `De...` / `An...` truncation) and list **all** requesting users stacked in priority order instead of `+1 人候補` / `+1`.
   - Remove repeated `空閒` text inside empty cells and place the **Monthly Calendar at the top** on phone layout (with smooth auto-scroll to the action panel when tapping a date).
3. **Laundry Phone UX & Button Styling**:
   - Auto-select the **earliest open bookable date** (`>= today`, respecting 1-rest-day spacing) on initial load, with quick **`最快可預約 (N天後)`** and **`今天`** shortcut chips.
   - Use **Option A** dark-outlined charcoal buttons (`border-emerald-700/60`) with emerald `✓` for unpressed **已洗完** actions so they never look pre-selected; show a single primary winner button + collapsible **`其他人洗了？`** drawer on scheduled dates.
   - Add action confirmation toasts with 1-tap **撤銷 (Undo)** for washed actions.
4. **Settings Delete Confirmation Modal**:
   - Replaced `window.confirm` with a custom dark-themed confirmation modal popup before deleting a family member.
5. **Past-Date Reschedule Protection**:
   - Only reschedule pending schedules with `target_date >= today`; schedules strictly before today are already in the past and are never moved or notified.
6. **Browser Tab Favicon**:
   - Added `frontend/public/favicon.svg` (matching the `#2563eb` rounded-square white home logo) and linked it in `frontend/index.html`.

### 2. Verification
- Frontend production build (`docker build --target frontend-builder .`) passed cleanly.
- Backend `pytest -v` in Docker: **11/11 passed** (including `test_mark_washed_does_not_reschedule_past_schedules_before_today`).
