# Standalone Self-Hosted `ntfy` Service

This folder hosts your own private [`ntfy`](https://ntfy.sh/) push notification server in a separate Docker Compose stack.

## 1. Start `ntfy`

```bash
cd ntfy
docker compose up -d
```

By default it listens on port **`8090`** (`http://<your-server-lan-ip>:8090`).

You can override the port or public URL:

```bash
NTFY_PORT=8090 NTFY_PUBLIC_URL=http://192.168.1.50:8090 docker compose up -d
```

## 2. Connect `home-tools` to this `ntfy` Server

In the root `.env` file (copied from `.env.example`), set:

```env
NTFY_BASE_URL=http://host.docker.internal:8090
# Or your server's LAN IP:
# NTFY_BASE_URL=http://192.168.1.50:8090
```

## 3. Subscribe on Your Phone

1. Install the **ntfy** app (iOS App Store / Google Play / F-Droid).
2. In the app, tap **+** -> **Use another server** -> enter `http://<your-server-lan-ip>:8090` (or your HTTPS reverse proxy URL).
3. Enter your personal topic name (e.g., `home-laundry-anthony`) — the same topic you configure under **Family & ntfy** in Home Tools.
4. Tap **Test** next to your topic in Home Tools to confirm you receive a push notification.

> **iOS Tip**: Apple iOS push notifications for self-hosted `ntfy` require either keeping the app connected over LAN/WebSocket or configuring `upstream-base-url: "https://ntfy.sh"` in `ntfy/config/server.yml` so iOS wakes up reliably when backgrounded. Android works directly via WebSocket/UnifiedPush with no upstream needed.
