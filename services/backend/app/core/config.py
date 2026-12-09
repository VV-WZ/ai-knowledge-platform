from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(BASE_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # app
    app_env: str = "development"
    app_name: str = "knowledge-platform"
    app_version: str = "0.1.0"
    app_base_url: str = "http://localhost:3000"
    api_base_url: str = "http://localhost:8010"
    secret_key: str = "dev-only-change-me"
    cors_origins: str = "http://localhost:3000"

    # auth
    session_cookie_name: str = "sid"
    session_cookie_secure: bool = False
    session_ttl_days: int = 30

    # database
    database_url: str = "postgresql+psycopg://postgres@127.0.0.1:5432/kb"
    app_database_url: str = "postgresql+asyncpg://app_rw:app_rw_dev_password@127.0.0.1:5432/kb"
    app_db_password: str = "app_rw_dev_password"
    # Supabase/Supavisor: require TLS and disable asyncpg prepared-statement
    # caching when the connection goes through a transaction pooler.
    app_db_ssl: bool = False
    app_db_statement_cache_size: int = 0

    # redis
    redis_url: str = "redis://127.0.0.1:6379/0"

    # storage
    storage_backend: str = "local"
    storage_local_root: str = "var/storage"
    s3_endpoint: str = ""
    s3_bucket: str = ""
    s3_region: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_force_path_style: bool = False

    # ai gateway (OpenAI-compatible). AI_* is the canonical configuration.
    ai_base_url: str = ""
    ai_api_key: str = ""
    ai_model: str = ""
    ai_timeout_seconds: float = 40.0
    ai_max_retries: int = 1
    ai_retry_backoff_seconds: float = 0.5
    # External research/web fetch timeouts (Render's request budget is 100s).
    research_http_timeout_seconds: float = 8.0
    web_fetch_timeout_seconds: float = 25.0

    # legacy llm / embedding / search (kept for backwards compatibility)
    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""
    llm_max_output_tokens: int = 4096
    embedding_base_url: str = ""
    embedding_api_key: str = ""
    embedding_model: str = "bge-m3"
    embedding_dim: int = 1024
    search_provider: str = ""
    search_api_key: str = ""

    def model_post_init(self, __context: Any, /) -> None:
        # AI_* wins over the legacy LLM_* names; empty AI_* values keep the
        # legacy configuration working unchanged.
        if self.ai_base_url:
            self.llm_base_url = self.ai_base_url
        if self.ai_api_key:
            self.llm_api_key = self.ai_api_key
        if self.ai_model:
            self.llm_model = self.ai_model
        if not self.embedding_base_url and self.ai_base_url:
            self.embedding_base_url = self.ai_base_url
        if not self.embedding_api_key and self.ai_api_key:
            self.embedding_api_key = self.ai_api_key

    # limits
    max_upload_mb: int = 200
    workspace_quota_mb: int = 5120
    rate_limit_per_minute: int = 300

    # parse queue: None keeps inline fallback for development and disables it
    # in production, where a missing Worker must fail loudly instead of
    # parsing inside the API process.
    parse_inline_fallback: bool | None = None

    # evidence rendering (poppler pdftoppm). Empty means resolve from PATH.
    pdftoppm_path: str = ""

    # sandbox
    sandbox_enabled: bool = False
    sandbox_runtime: str = "docker"
    sandbox_network: str = "none"

    # observability
    log_level: str = "info"

    @property
    def cors_origins_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def storage_root(self) -> Path:
        root = Path(self.storage_local_root)
        return root if root.is_absolute() else BASE_DIR / root

    @property
    def llm_configured(self) -> bool:
        return bool(self.llm_base_url and self.llm_api_key and self.llm_model)

    @property
    def embedding_configured(self) -> bool:
        return bool(self.embedding_base_url and self.embedding_api_key and self.embedding_model)

    @property
    def search_configured(self) -> bool:
        return bool(self.search_provider and self.search_api_key)

    @property
    def inline_parse_fallback_enabled(self) -> bool:
        if self.parse_inline_fallback is None:
            return self.app_env != "production"
        return self.parse_inline_fallback

    def ensure_runtime_dirs(self) -> None:
        for path in (
            self.storage_root,
            BASE_DIR / "var" / "uploads-tmp",
            BASE_DIR / "var" / "logs",
            BASE_DIR / "var" / "test-reports",
        ):
            path.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
