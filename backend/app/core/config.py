from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # App
    app_env: str = "development"
    app_name: str = "admission-shorts-studio"
    cors_origins: str = "http://localhost:3000"

    # Security / JWT
    jwt_secret_key: str = "dev-secret-change-me"
    jwt_algorithm: str = "HS256"
    jwt_access_expire_minutes: int = 30
    jwt_refresh_expire_days: int = 7
    login_max_attempts: int = 5

    # Database
    database_url: str = "postgresql+psycopg://shorts_user:shorts_password@localhost:5432/admission_shorts"

    # Object Storage (S3 compatible)
    s3_endpoint_url: str = "http://localhost:9000"
    s3_public_endpoint_url: str = "http://localhost:9000"
    s3_access_key: str = "minioadmin"
    s3_secret_key: str = "minioadmin"
    s3_bucket_name: str = "admission-shorts"
    s3_region: str = "ap-northeast-2"

    # External AI APIs
    fal_key: str = ""
    llm_provider: str = "openai"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"
    tts_provider: str = "google_chirp3"

    # Cost & AI Basic Act defaults
    default_cost_limit_usd: float = 10.00
    default_ai_watermark_enabled: bool = True
    default_ai_watermark_text: str = "본 영상은 AI 기술을 활용하여 제작되었습니다"

    # Worker
    worker_poll_interval_sec: int = 3
    worker_max_auto_retries: int = 1

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
