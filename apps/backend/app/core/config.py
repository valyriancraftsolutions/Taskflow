from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "TaskFlow API"
    api_v1_prefix: str = "/api/v1"
    database_url: str = (
        "postgresql+psycopg://taskflow:taskflow-local-only@localhost:5432/taskflow"
    )
    cors_origins: str = "http://localhost:3000"
    session_cookie_name: str = "taskflow_session"
    csrf_cookie_name: str = "taskflow_csrf"
    session_ttl_hours: int = 24
    cookie_secure: bool | None = None
    auth_rate_limit: int = 20
    auth_rate_window_seconds: int = 60
    app_environment: str = "development"
    frontend_base_url: str = "http://localhost:3000"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    email_from: str = "TaskFlow <no-reply@localhost>"
    smtp_starttls: bool = True

    model_config = SettingsConfigDict(
        env_file=".env",
        env_ignore_empty=True,
        extra="ignore",
    )

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def use_secure_cookies(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.app_environment.lower() not in {"development", "test"}


@lru_cache
def get_settings() -> Settings:
    return Settings()
