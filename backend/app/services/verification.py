"""
Email verification codes.

  - 6 random digits, valid for 15 minutes
  - stored HASHED (HMAC-SHA256 with the server secret) — a database leak
    doesn't reveal valid codes
  - max 5 wrong attempts per code, then the user must request a new one
  - a new code can be requested at most once a minute
"""

import asyncio
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import settings
from app.database import users_collection
from app.services.email import process_outbox, queue_email, render

CODE_TTL = timedelta(minutes=15)
MAX_ATTEMPTS = 5
RESEND_COOLDOWN = timedelta(seconds=60)


def _hash(code: str) -> str:
    return hmac.new(settings.JWT_SECRET.encode(), code.encode(), hashlib.sha256).hexdigest()


def _utc(dt):
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def allowed_registration_domains() -> list[str]:
    return [d.strip().lower() for d in settings.REGISTRATION_ALLOWED_DOMAINS.split(",") if d.strip()]


def is_verified(user: dict[str, Any]) -> bool:
    """Accounts created before verification existed (no field) count as verified."""
    return user.get("email_verified", True) is not False


async def send_code(user: dict[str, Any]) -> None:
    code = f"{secrets.randbelow(1_000_000):06d}"
    now = datetime.now(timezone.utc)
    await users_collection.update_one(
        {"_id": user["_id"]},
        {"$set": {"verification": {"code_hash": _hash(code), "expires_at": now + CODE_TTL,
                                    "attempts": 0, "sent_at": now}}},
    )
    html_body, text = render(
        f"Your verification code: {code}",
        [f"Hi {user.get('name', '')},",
         f"Enter this code to confirm your email for {settings.EMAIL_FROM_NAME}:",
         code,
         "The code expires in 15 minutes. If you didn't create an account, ignore this email."],
        footer="This is an automatic message — please don't reply.",
    )
    await queue_email(user["email"], f"{code} is your {settings.EMAIL_FROM_NAME} verification code",
                      html_body, text, kind="verification")
    # Don't wait for the 30-second worker cycle: deliver right away in the background.
    asyncio.create_task(process_outbox(5))


def can_resend(user: dict[str, Any]) -> bool:
    sent = _utc((user.get("verification") or {}).get("sent_at"))
    return sent is None or datetime.now(timezone.utc) - sent >= RESEND_COOLDOWN


async def check_code(user: dict[str, Any], code: str) -> str:
    """Returns 'ok' | 'wrong' | 'expired' | 'locked' | 'none'."""
    v = user.get("verification")
    if not v:
        return "none"
    if v.get("attempts", 0) >= MAX_ATTEMPTS:
        return "locked"
    if _utc(v["expires_at"]) < datetime.now(timezone.utc):
        return "expired"
    if not hmac.compare_digest(v["code_hash"], _hash(code.strip())):
        await users_collection.update_one({"_id": user["_id"]}, {"$inc": {"verification.attempts": 1}})
        return "wrong"
    await users_collection.update_one(
        {"_id": user["_id"]}, {"$set": {"email_verified": True, "verified_at": datetime.now(timezone.utc)},
                               "$unset": {"verification": ""}}
    )
    return "ok"
