from functools import lru_cache
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql+psycopg://hometools:hometools@postgres:5432/hometools"
    tz: str = "Asia/Hong_Kong"
    ntfy_base_url: str = "http://host.docker.internal:8090"
    ntfy_token: str = ""
    notification_poll_seconds: int = 60
    enable_scheduler: bool = True
    frontend_dist_dir: str = "/app/frontend_dist"

    @property
    def zoneinfo(self) -> ZoneInfo:
        return ZoneInfo(self.tz)


@lru_cache
def get_settings() -> Settings:
    return Settings()
