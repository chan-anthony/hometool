# Standalone Self-Hosted `ntfy` Service

This folder hosts your own private [`ntfy`](https://ntfy.sh/) push notification server in a separate Docker Compose stack, with **authentication enabled by default** via `config/server.yml`.

## 1. Start `ntfy`

```bash
cd ntfy
cp .env.example .env
# Edit .env to set NTFY_PORT, TZ, and NTFY_PUBLIC_URL
docker compose up -d
```

By default it listens on port **`8090`** (`http://<your-server-lan-ip>:8090`).

Configuration lives in [`config/server.yml`](./config/server.yml):
- `auth-file: "/var/lib/ntfy/user.db"` (persisted in `./ntfy_lib`, with cache in `./ntfy_cache`)
- `auth-default-access: "deny-all"` (no anonymous access)
- `enable-login: true` and `enable-signup: false`
- `cache-duration: "24h"` and `keepalive-interval: "45s"`
- Set `behind-proxy: true` if running behind Nginx, Caddy, Traefik, or Cloudflare Tunnel.

---

## 2. Create Users & Token

Run all commands below from the `ntfy/` directory while the container is running.

### A. Create an Admin User *(Optional)*

Useful if you want full access to all topics in the Web App or CLI:

```bash
docker compose exec -it ntfy ntfy user add --role=admin admin
```

### B. Create a User & Token for `home-tools`

Create a dedicated publisher account (e.g. `hometools`), allow it to publish to your laundry topics, and generate an access token:

```bash
# 1. Create the publisher user (you will be prompted for a password)
docker compose exec -it ntfy ntfy user add hometools

# 2. Allow it to publish to all home-laundry-* topics (or use '*' for any topic)
docker compose exec ntfy ntfy access hometools 'home-laundry-*' write-only

# 3. Generate a non-expiring access token for home-tools
docker compose exec ntfy ntfy token add --label="home-tools" hometools
```

Copy the generated token (looks like `tk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx`) into the **root `.env`** file:

```env
NTFY_BASE_URL=http://host.docker.internal:8090
# Or your server's LAN IP:
# NTFY_BASE_URL=http://192.168.1.50:8090
NTFY_TOKEN=tk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Then restart `hometool` from the project root so it loads the new token:

```bash
cd ..
docker compose up -d hometool
```

### C. Create a Shared Family User (Phone & Web App)

You only need **one shared account** (e.g. `family`) for everyone at home — each person logs in with the same account and subscribes only to **their own topic** (matching their **ntfy Topic** in Home Tools → Settings):

```bash
docker compose exec -it ntfy ntfy user add family
docker compose exec ntfy ntfy access family 'home-laundry-*' read-only
```

> Use `rw` instead of `read-only` if you also want family members to send test messages from the ntfy app or web UI.  
> **Optional (stricter per-person accounts):** If you want each person locked strictly to their own topic, create one user per person instead (e.g. `ntfy user add anthony` and `ntfy access anthony home-laundry-anthony read-only`).

---

## 3. Connect on Your Phone (Android / iOS)

1. Install the **ntfy** app (Google Play / F-Droid / iOS App Store).
2. Add your login first:
   - Open **Settings** → **Manage users** → **Add new user**.
   - **Service URL**: `http://<your-server-lan-ip>:8090` (or your HTTPS domain, e.g. `https://ntfy.yourdomain.com`).
   - **Username & Password**: the shared `family` account you created above.
3. Subscribe to your topic:
   - Tap **+** → **Use another server** → enter the same Service URL.
   - Enter your personal topic name (e.g. `home-laundry-anthony`).
4. In Home Tools → **設定 (Settings)**, tap **測試 (Test)** next to your topic to verify you receive the push notification.

> **iOS Tip**: Apple iOS push notifications for self-hosted `ntfy` require either keeping the app connected over LAN/WebSocket or uncommenting `upstream-base-url: "https://ntfy.sh"` in `ntfy/config/server.yml` so iOS wakes up reliably when backgrounded. Android works directly via WebSocket/UnifiedPush with no upstream needed.

---

## 4. Connect in the Web App (Browser)

1. Open `http://<your-server-lan-ip>:8090` (or your HTTPS domain) in any browser.
2. Click **Sign in** in the top-right corner and log in with `family` (or `admin`).
3. Click **Subscribe to topic** and enter your personal topic name (e.g. `home-laundry-anthony`).
4. Allow browser notifications when prompted if you want desktop popups.

---

## Useful Management Commands

```bash
# List all users and their topic permissions
docker compose exec ntfy ntfy user list

# List active tokens for a user
docker compose exec ntfy ntfy token list hometools

# Revoke a token
docker compose exec ntfy ntfy token remove hometools <token>

# Change a user's password
docker compose exec -it ntfy ntfy user change-pass family
```
