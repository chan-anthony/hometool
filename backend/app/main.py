import asyncio
import logging
import time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text

from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.routers import backup, dishes, laundry, users
from app.schemas import AppInfoResponse
from app.services.notifications import check_and_send_due_laundry_notifications

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


async def _notification_loop() -> None:
    settings = get_settings()
    interval = max(settings.notification_poll_seconds, 15)
    logger.info("Starting laundry notification loop (every %ss, TZ=%s)", interval, settings.tz)
    while True:
        try:
            with SessionLocal() as db:
                await asyncio.to_thread(check_and_send_due_laundry_notifications, db)
        except Exception:
            logger.exception("Error while checking due laundry notifications")
        await asyncio.sleep(interval)


def _ensure_schema_columns() -> None:
    inspector = inspect(engine)
    if "users" in inspector.get_table_names():
        existing_cols = {c["name"] for c in inspector.get_columns("users")}
        if "notify_lead_hours_list" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN notify_lead_hours_list VARCHAR(200)"))
            logger.info("Added missing column users.notify_lead_hours_list")
        if "notify_reminders" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN notify_reminders TEXT"))
            logger.info("Added missing column users.notify_reminders")
        if "collect_reminders" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN collect_reminders TEXT"))
            logger.info("Added missing column users.collect_reminders")
        if "booking_reminder_days" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN booking_reminder_days INTEGER"))
            logger.info("Added missing column users.booking_reminder_days")
        if "booking_reminder_repeat_days" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN booking_reminder_repeat_days INTEGER"))
            logger.info("Added missing column users.booking_reminder_repeat_days")
        if "booking_reminder_time" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE users ADD COLUMN booking_reminder_time VARCHAR(5) NOT NULL DEFAULT '00:00'")
                )
            logger.info("Added missing column users.booking_reminder_time")
        if "notify_when_next_to_book" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE users ADD COLUMN notify_when_next_to_book BOOLEAN NOT NULL DEFAULT FALSE")
                )
            logger.info("Added missing column users.notify_when_next_to_book")
        if "notify_when_next_to_book_repeat_daily" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN notify_when_next_to_book_repeat_daily BOOLEAN NOT NULL DEFAULT FALSE"
                    )
                )
            logger.info("Added missing column users.notify_when_next_to_book_repeat_daily")
        if "include_in_laundry_next_ranking" not in existing_cols:
            with engine.begin() as conn:
                conn.execute(
                    text("ALTER TABLE users ADD COLUMN include_in_laundry_next_ranking BOOLEAN NOT NULL DEFAULT TRUE")
                )
            logger.info("Added missing column users.include_in_laundry_next_ranking")


def _init_db_with_retry(max_attempts: int = 10, delay_seconds: float = 1.5) -> None:
    for attempt in range(1, max_attempts + 1):
        try:
            Base.metadata.create_all(bind=engine)
            _ensure_schema_columns()
            return
        except Exception as exc:
            if attempt == max_attempts:
                raise
            logger.warning("Database not ready (attempt %d/%d): %s", attempt, max_attempts, exc)
            time.sleep(delay_seconds)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _init_db_with_retry()
    settings = get_settings()
    task = None
    if settings.enable_scheduler:
        task = asyncio.create_task(_notification_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title="Home Tools API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(users.router)
app.include_router(laundry.router)
app.include_router(dishes.router)
app.include_router(backup.router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/info", response_model=AppInfoResponse)
def app_info() -> AppInfoResponse:
    settings = get_settings()
    now_local = datetime.now(settings.zoneinfo)
    return AppInfoResponse(
        timezone=settings.tz,
        ntfy_base_url=settings.ntfy_base_url,
        current_local_time=now_local.isoformat(timespec="seconds"),
    )


# Serve built React frontend in production if present
_frontend_dir = Path(get_settings().frontend_dist_dir)
if _frontend_dir.is_dir():
    _assets_dir = _frontend_dir / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        requested = (_frontend_dir / full_path).resolve()
        try:
            requested.relative_to(_frontend_dir.resolve())
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="Not found") from exc
        if requested.is_file():
            return FileResponse(str(requested))
        index_file = _frontend_dir / "index.html"
        if index_file.is_file():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend not built")
