"""
Application settings.

We load values from the .env file using pydantic-settings.
This keeps secrets (like JWT_SECRET) OUT of the source code.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # MongoDB
    MONGO_URI: str = "mongodb://localhost:27017"
    DATABASE_NAME: str = "lms_db"

    # JWT
    JWT_SECRET: str = "change_me"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    # Role escalation
    INSTRUCTOR_ACCESS_CODE: str = "TEACH2026"

    # File uploads
    UPLOAD_DIR: str = "uploads"
    THUMBNAIL_DIR: str = "uploads/thumbnails"
    MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024  # 10 MB cap on document uploads
    MAX_THUMBNAIL_BYTES: int = 3 * 1024 * 1024  # 3 MB cap on thumbnails

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
    )


# Single shared instance — import this everywhere we need settings.
settings = Settings()
