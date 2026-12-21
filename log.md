# Home Tools — Project Log

## 2026-12-20 — First Plan & Tech Stack

### What We Wanted to Build
A simple self-hosted family app running in **Docker Compose** with two tools:
1. **Laundry Scheduler**:
   - Family members pick dates they want to wash clothes.
   - If two people pick the same date, the person who waited the longest since their last wash wins.
   - When done, they mark the date as **washed**.
   - Send reminder notifications before their washing day.
2. **Dishwashing Tracker**:
   - Count **Lunch** and **Dinner** separately.
   - The person with the fewest washes goes next.
   - If tied, the person who waited the longest since last washing that same meal goes next.

### Why We Built It From Scratch
- We checked open-source tools like Donetick, Grocy, and `bombsimon/laundry`.
- None of them matched our exact laundry conflict rules or separate Lunch/Dinner rules without heavy changes.
- Building from scratch gives us a clean, fast, phone-friendly app.

### Final Tech Stack
- **Backend**: Python 3.12 + FastAPI + SQLAlchemy + `pytest`
- **Database**: PostgreSQL 16 (`postgres:16-alpine`)
- **Frontend**: React + TypeScript + Vite + Tailwind CSS (served by FastAPI in one container)
- **Notifications**: Self-hosted `ntfy` in its own separate `ntfy/docker-compose.yml`
- **Service Name**: `hometool` (with port env `HOMETOOL_PORT`)

---

## 2026-12-20 — Dark Theme, Language & Phone-First One-Tap UI

### Changes Made
- **Always-On Dark Theme**: Used the dark charcoal theme everywhere and removed the theme switch.
- **Language Setting**: Added **Traditional Chinese** (default) and **English** support, with a toggle in Settings and the top bar.
- **No User Switcher**: Removed the top-right profile switcher and the startup profile picker screen.
- **Big Buttons for Phones**: Added large one-tap buttons for each family member on both the Laundry and Dishes tabs.

---

## 2026-12-20 — Cleaner Layout & New History Tab

### Changes Made
- **Laundry Tab**: Removed the top priority banner and verbose queue list. Added a clear card at the top showing who should wash or who already washed.
- **Dishes Tab**: Removed the rotation standings list and inline history so the page stays simple.
- **New History Tab**: Moved Recent Laundry History and Recent Dishwashing History into a new **History** tab (4 tabs total: Laundry, Dishes, History, Settings).

---

## 2026-12-20 — Cascading Reschedule & Laundry Debug

### Changes Made
- **Removed「想洗的人」Row**: Kept only the clear winner / washed status card.
- **Auto Delay With 1 Rest Day (+2 Days)**:
  - When someone marks a date as washed, all consecutive upcoming schedules shift forward so there is at least 1 rest day between washes (for example: A1 washes Dec 2 → A2 moves Dec 3 to Dec 4, A3 moves Dec 5 to Dec 6, A4 moves Dec 7 to Dec 8).
  - Affected users receive an `ntfy` push telling them their new washing date.
  - **Safe Undo/Re-mark**: Undoing and marking the same date washed again will not shift schedules a second time.
  - **Past Dates Stay Safe**: Old schedules before today are never moved or notified.
- **Calculation Debug**: Added a debug section showing how the laundry priority winner is calculated.

---

## 2026-12-20 — Calendar Polish, Mobile UX & Favicon

### Changes Made
- **Clear Calendar Colors**:
  - **Washed**: Bright solid user color + green checkmark.
  - **Scheduled**: Deep muted color with dashed border and thin left color bar.
  - **Selected & Today**: Clean white/gray highlights that do not clash with user colors.
- **Full Names on Phones**: Let names wrap inside mobile calendar cells and listed all requesting users instead of `+1`.
- **Calendar on Top (Phone)**: Put the calendar at the top on mobile, with auto-scroll down to the action panel when tapping a date.
- **Earliest Bookable Date**: Auto-select the earliest open date on load, with **`最快可預約 (N天後)`** and **`今天`** quick buttons.
- **Cleaner「已洗完」Buttons**: Changed unpressed washed buttons to dark outlined cards with a green checkmark so they do not look already selected.
- **Delete Popup**: Added a dark confirmation modal before deleting a user in Settings.
- **Browser Tab Icon**: Added `frontend/public/favicon.svg` matching the blue home logo.

---

## 2026-12-21 — Flexible Reminders, Debug Toggle, Colors & README Polish

### Changes Made
- **Flexible Day/Time Laundry Reminders**:
  - Switched from "hours before midnight" to exact **day + clock time** slots (for example: `前一天 20:00`, `當天 07:00`, `當天 18:00`, `當天 21:00`).
  - Default reminder is **`07:00` on the washing day**.
  - Supports multiple reminders before or on the washing day, including follow-up pushes if the user has not marked washed yet (stops automatically once marked washed).
  - Easy 1-tap preset chips plus a custom day + time picker in Settings.
- **Traditional Chinese `ntfy` Messages**:
  - Changed all `ntfy` push titles and messages to Traditional Chinese only (with UTF-8 header encoding).
  - Reschedule pushes now also state how many days from today the new washing date is (e.g., `2 天後`).
- **Global Debug Mode Toggle**:
  - Added a **Debug Mode** toggle button at the bottom of the app (off by default).
  - Moved **ntfy Push & Schedule Info** to the bottom of Settings. Both debug sections only show when Debug Mode is turned on.
- **High-Contrast User Colors**:
  - Updated the user color picker and default palette to 6 clearly different colors (blue, green, amber, red, purple, cyan).
- **Polished `README.md` & Assets**:
  - Added `docs/assets/` with the app logo and desktop/mobile screenshots (sized to `460px` and `240px` width).
  - Updated `README.md` with badges, screenshots, feature list, folder structure, setup steps, `.env` table, and test commands.

### Verification
- Frontend production build (`tsc --noEmit && vite build`): passed.
- Backend `pytest -v` in Docker: **12/12 passed**.


---

## 2026-12-21 — Dishwashing Calendar, Simpler Dishes UX & Android PWA Support

### Changes Made
- **One Washer per Meal per Day**:
  - Backend now allows only 1 person per `(date, meal)` for Lunch or Dinner; tapping someone else replaces the selection, and tapping the same person again removes it.
- **Cleaner Dishes Tab**:
  - Changed「下一位洗碗」to「今日負責洗碗」and removed the count/last-washed line from the hero card.
  - Replaced bright orange Lunch background with a calmer dark charcoal + warm amber tint.
  - Replaced trophy/crown icons with fork-and-knife (Dishes) and shirt (Laundry) icons, and removed the blue「優先」badge in Laundry.
  - Filtered Lunch/Dinner buttons so each meal only shows members who joined that meal in Settings.
  - Added a primary **`[Name] 洗完了`** button inside the hero card, a collapsible **`其他人洗了？`** drawer, and a confirmation toast with 1-tap **Undo**.
- **Dishwashing Calendar & Removed History Tab**:
  - Removed the separate **History** tab (back to 3 tabs: Laundry, Dishes, Settings) and removed the separate manual dish form.
  - Added a phone-friendly monthly Dishwashing Calendar at the bottom of the Dishes tab with inline 1-tap Lunch/Dinner editing for any date.
  - Added optional `start_date` and `end_date` filters to `GET /api/dishes/logs`.
- **Plain-Language Debug Sections**:
  - Added a Dishes Debug section (shown when bottom Debug Mode is ON) explaining why today's dishwasher was picked.
  - Rewrote both Laundry and Dishes debug descriptions in simple, everyday language.
- **Android Chrome Standalone App (PWA)**:
  - Added `manifest.webmanifest` (`display: standalone`), `icon-192.png`, `icon-512.png`, and `sw.js` so Android Chrome can install the app without showing the URL bar.

### Verification
- Frontend production build (`tsc --noEmit && vite build`): passed.
- Backend `pytest -v` in Docker: **13/13 passed**.


---

## 2026-12-21 — Code Review Fixes, Server Timezone, Backup/Restore & More Colors

### Changes Made
- **Code Review Fixes & Edge-Case Tests**:
  - Fixed before-day laundry reminders (`day_offset < 0`) so they stop at `00:00` of the washing day and never send a "tomorrow" notice on the washing day itself.
  - Lowered `ntfy` HTTP timeout from `10s` to `4s` so an offline `ntfy` server does not stall the app.
  - Added ORM cascade delete for `laundry_notifications` when a user is deleted.
  - Added edge-case tests across `test_laundry.py`, `test_dishes.py`, `test_users.py`, and `test_backup.py`.
- **Always Use Server Timezone**:
  - Frontend now reads today's date from the server (`GET /api/info` and `GET /api/dishes/overview`) so every phone uses the server's `TZ` even when traveling.
- **Past Dish Delete Warning**:
  - Deleting a dishwashing record from a past date (`< today`) now pops up a warning modal before deleting.
- **JSON Dump Backup & Restore (Settings Debug)**:
  - Added `GET /api/backup/export` and `POST /api/backup/restore` (atomic transaction + PostgreSQL ID sequence reset).
  - Added Download Backup and Restore from File buttons (with confirmation modal) inside the Settings Debug section.
- **More User Colors**:
  - Expanded user color options to 10 distinct colors, including bright yellow (`#eab308`).

### Verification
- Frontend production build (`tsc --noEmit && vite build`): passed.
- Backend `pytest -v` in Docker: **24/24 passed**.

---

## 2026-12-21 — Laundry UX Order & Hide Future Mark-Washed Section

### Changes Made
- **Hide「已洗完」for Future Dates**:
  - When the selected date is after today (`selectedDate > today`), hid the **`[Name] 已洗完`** button, the **`其他人洗了？`** drawer, and the **`已洗完（點名字標記完成）`** section.
- **Smart Default Date on Open**:
  - If someone is scheduled to wash today and has not marked it washed yet, the Laundry tab now opens on **Today** so they can mark it washed right away.
  - Otherwise, it still opens on the earliest bookable date.
- **Better Mobile & Panel Section Order**:
  - Moved the **Selected Date Action Panel** above the **Monthly Calendar** on phones (desktop stays Calendar on the left, Action Panel on the right).
  - Moved the **`今天`** and **`最快可預約`** quick buttons to the very top of the Action Panel.
  - When today or a past date has a scheduled winner, placed **`其他人洗了？`** directly under the winner card and moved **`想洗衫`** below it.

---

## 2026-12-21 — `ntfy` Authentication, Local Folders & Setup Guides

### Changes Made
- **Enabled `ntfy` Authentication (`ntfy/config/server.yml`)**:
  - Added `ntfy/config/server.yml` with `auth-file` (`/var/lib/ntfy/user.db`), `auth-default-access: "deny-all"`, `enable-login: true`, and `enable-signup: false`.
  - Added 24-hour message cache, `45s` keepalive for phones, reverse-proxy option, and an optional iOS upstream note.
- **Local Folders & `.env.example` for `ntfy`**:
  - Switched `ntfy/docker-compose.yml` from Docker named volumes to local folders (`./ntfy_cache` and `./ntfy_lib`).
  - Added `ntfy/.env.example` for `NTFY_PORT`, `TZ`, and `NTFY_PUBLIC_URL`.
  - Updated `.gitignore` so `ntfy/config/server.yml` is tracked while `ntfy/ntfy_cache/`, `ntfy/ntfy_lib/`, and `*.db` files stay ignored.
- **Updated Setup Guides (`README.md` & `ntfy/README.md`)**:
  - Added step-by-step instructions to create a `hometools` publisher user + `NTFY_TOKEN`, a shared `family` user for the Phone App and Web App (with optional per-person accounts), and common user/token commands.

---

## 2026-12-21 — PWA MIME Fixes, Past Laundry Dates & Rest-Day Booking Warning

### Changes Made
- **PWA Manifest & Service Worker Fixes**:
  - Updated FastAPI (`backend/app/main.py`) to serve `/manifest.webmanifest` as `application/manifest+json` and `/sw.js` as `application/javascript` with `Cache-Control: no-cache`.
  - Updated `frontend/public/manifest.webmanifest` with `"id": "/"` and separate `"any"` / `"maskable"` PNG icon entries.
- **Hide Laundry Appointments for Past Dates**:
  - When the selected date is before today (`selectedDate < today`), hid the **`想洗衫（點名字預約 / 取消）`** section so past dates only show mark-washed / undo actions.
- **1-Rest-Day Booking Warning Popup**:
  - When booking a laundry date whose previous day or next day already has a wash or booking, a warning popup now asks for confirmation before booking.
  - Loaded 1 extra day before and after each calendar month so the check also works on the 1st and last day of the month.

---

## 2026-12-21 — Settings Page UX Cleanup

### Changes Made
- **Family Members First**:
  - Moved the **Family Members** list to the top of Settings and put **Add Family Member** behind a **`+ 新增成員`** toggle button (auto-open only when no members exist).
  - Moved the **Language** section to the bottom (above Debug tools).
- **Collapsible Member Cards**:
  - Each family member now shows as a compact summary row (name, reminder count, lunch/dinner status, and `ntfy` badge) and expands when tapped.
  - Tucked the 10 color swatches behind a **`換顏色`** button inside the expanded card.
- **Safer Editing & Saving**:
  - Added an **Unsaved (`未儲存`)** badge and highlighted the **Save** button whenever a member has unsaved edits.
  - Moved **Delete** to the bottom-left and **Save** to the bottom-right of each expanded card to prevent accidental taps.

---

## 2026-12-21 — Bigger Mobile Buttons for Laundry Date Controls

### Changes Made
- **Bigger Quick-Jump Buttons (`LaundryView.tsx`)**:
  - Made **`今天`** and **`最快可預約 (N天後)`** a full-width 2-column row (`46px` tall, larger bold text) so they are easy to tap with one thumb on phones.
- **Bigger Day Step Buttons**:
  - Enlarged the `<` and `>` previous/next day buttons to `38×38px` for easier tapping on mobile.

---

## 2026-12-21 — Cleaner Laundry Panel & Past Unwashed Booking Fix

### Changes Made
- **Removed Selected Date Header (`LaundryView.tsx`)**:
  - Removed the **`已選日期`** label, `< date >` stepper buttons, and status pill from the laundry action panel since users can pick dates directly on the calendar or use the quick Today / Earliest Open buttons.
  - Cleaned up the unused `stepSelectedDate` helper and `selectedDate` translation key.
- **Ignore Past Unwashed Bookings for Earliest Open & Rest-Day Warning**:
  - Updated `findEarliestBookableDate` and the 1-rest-day booking warning so past bookings that were never marked washed (`target_date < today`) no longer block today or the earliest bookable date.
  - Actual past washed days and today/future bookings still keep the 1-rest-day gap.
- **Updated Debug Rules (`i18n.tsx`)**:
  - Added a simple rule #5 in both Traditional Chinese and English explaining that past unwashed bookings do not count or block today / the earliest open date.


---

## 2026-12-21 — Calendar on Top & Clearer Laundry Booking Flow

### Changes Made
- **Calendar First on Mobile (`LaundryView.tsx`)**:
  - Moved the monthly calendar to the top on mobile (and kept it on the left on desktop), with the action panel below it so users check the full schedule first, then tap a date, Today, or Earliest Open to book or mark washed.
- **Selected Date Header in Action Panel**:
  - Added the selected date with weekday, `<` / `>` day step buttons, and status badge (`Open` / `Scheduled` / `Washed`) below the Today and Earliest Open buttons so the active date is always clear after scrolling down.
- **Earliest Open Highlight & Sticky Toast**:
  - Added a subtle blue highlight on the earliest open date cell in the calendar.
  - Made the confirmation/undo toast sticky at the top so it stays visible when acting from the lower panel on phones.

---

## 2026-12-21 — Hide Duplicate Today Button When Earliest Open Is Today

### Changes Made
- **Single Quick-Jump Button When Today Is Open (`LaundryView.tsx`)**:
  - Hid the separate **Today** button in the laundry action panel when the earliest bookable date is already today, making **Earliest Open (Today)** span the full width.
  - Kept both **Today** and **Earliest Open (in N days)** side-by-side whenever the earliest bookable date is after today.

---

## 2026-12-21 — Dim Past Unwashed Bookings on Laundry Calendar

### Changes Made
- **Dimmed Expired Bookings (`LaundryView.tsx`)**:
  - Made unwashed booking badges before today dimmer (`opacity-35 saturate-50`) so outdated bookings do not distract from completed washes and upcoming schedules.
  - Hid the amber conflict warning icon on past unwashed dates.

---

## 2026-12-21 — Simpler Laundry Layout & Compact Calendar

### Changes Made
- **Simpler Booking & Today-Washed Flow (`LaundryView.tsx`, `i18n.tsx`)**:
  - Always defaults to the earliest open date so booking takes one tap on your name (or tap any date on the calendar, then tap your name).
  - Removed extra controls (day `<` `>` buttons, duplicate Today button, status pill, and empty placeholder box), leaving a compact 1-line date header with a small jump-back pill when viewing another date.
  - Added a direct **Today Has Washed** bar below the booking card when today is not yet washed: 1-tap **`[Name] 今天已洗完`** if someone is scheduled today, or a collapsible **`標記今天已洗`** drawer if today is open.
- **More Compact Calendar (`LaundryView.tsx`)**:
  - Reduced minimum day cell height (`42px` on mobile, `64px` on desktop) and tightened header, legend, and grid spacing so both the calendar and actions fit on screen with less scrolling.
  - Kept cells auto-expanding so dates with one or multiple names always display every name clearly.
