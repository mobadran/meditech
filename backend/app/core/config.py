from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    app_name: str = "MediTech API"
    api_prefix: str = "/api/v1"
    database_url: str = "postgresql+psycopg://meditech:meditech_local@localhost:5432/meditech"
    session_token_pepper: str = ""
    admin_bootstrap_token: str = ""
    cookie_secure: bool = True
    cors_origins: str = ""
    r2_account_id: str = ""
    r2_bucket: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_region: str = "auto"
    r2_endpoint_url: str = ""
    max_upload_bytes: int = 104857600
    ai_provider: str = "groq"
    ai_model: str = "openai/gpt-oss-20b"
    ai_api_key: str = ""
    ai_base_url: str = ""
    hf_token: str = ""
    hf_model: str = "openai/gpt-oss-20b"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def r2_configured(self) -> bool:
        return all((self.r2_endpoint_url or self.r2_account_id, self.r2_bucket,
                    self.r2_access_key_id, self.r2_secret_access_key))


@lru_cache
def get_settings() -> Settings:
    return Settings()

