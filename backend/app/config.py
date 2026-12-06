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

    # Online sessions: base URL for auto-generated meeting rooms.
    # Public Jitsi by default; a university can point this at its own Jitsi server.
    JITSI_BASE_URL: str = "https://meet.jit.si"

    # JaaS (Jitsi as a Service, by 8x8). When all three are set, generated rooms
    # use JaaS: the meeting opens inside the LMS, only enrolled students get in,
    # names come from their accounts and the teacher is always the moderator.
    # Empty = fall back to public Jitsi (JITSI_BASE_URL).
    JAAS_APP_ID: str = ""                 # vpaas-magic-cookie-...
    JAAS_KID: str = ""                    # vpaas-magic-cookie-.../abc123  (API key id)
    JAAS_PRIVATE_KEY_PATH: str = "jaas_private.pem"  # NEVER commit this file
    JAAS_DOMAIN: str = "8x8.vc"
    # Attendance: the signing secret of the webhook endpoint (JaaS console → Webhooks → Reveal secret).
    # Empty = webhooks are refused (nobody can post fake attendance).
    JAAS_WEBHOOK_SECRET: str = ""

    # Email
    #   console = print emails in the terminal (development, nothing is sent)
    #   smtp    = really send them (Gmail with an App Password, Brevo, ...)
    EMAIL_MODE: str = "console"
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""          # Gmail: a 16-character App Password, never your real password
    EMAIL_FROM_NAME: str = "Online LMS"
    # Safety net: real emails go ONLY to these domains (comma separated). Others are skipped.
    EMAIL_ALLOWED_DOMAINS: str = "gmail.com,final.edu.tr"
    # Used for the buttons inside emails ("Open the course").
    FRONTEND_URL: str = "http://localhost:5173"

    # Registration
    #   Only these email domains can sign up (comma separated). Empty = any domain
    #   (development). A real university sets e.g. "final.edu.tr".
    REGISTRATION_ALLOWED_DOMAINS: str = ""
    #   New accounts must confirm their email with a 6-digit code before logging in.
    EMAIL_VERIFICATION_REQUIRED: bool = True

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
