"""
Meeting rooms for online sessions.

Two providers for auto-generated rooms:

1) JaaS (Jitsi as a Service, 8x8) — used when JAAS_* settings are present.
     https://8x8.vc/<app-id>/LMS-DatabaseSystems-Lecture1-k7q2xm9plwt4
   Nobody can enter with the link alone: the LMS signs a short-lived JWT for
   every person (RS256, with our private key). The token carries their real
   name and says whether they are the moderator (the teacher). The meeting is
   embedded inside the LMS page.

2) Public Jitsi (meet.jit.si) — the fallback. No API: Jitsi opens a room the
   first time someone visits a new URL, so we only build a UNIQUE,
   HARD-TO-GUESS room name.

The random part is 14 lowercase letters/digits (~72 bits). Lowercase on
purpose: Jitsi splits room names at capital letters for display.
"""

import re
import secrets
import string
import time
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

from jose import jwt

from app.config import settings

_ALPHABET = string.ascii_lowercase + string.digits


def _slug(text: str, limit: int) -> str:
    """'Database Systems — Lecture 1' -> 'DatabaseSystemsLecture1' (letters/digits only)."""
    words = re.findall(r"[A-Za-z0-9]+", text or "")
    return "".join(w[:1].upper() + w[1:] for w in words)[:limit] or "Class"


def _room_name(course_title: str, session_title: str) -> str:
    token = "".join(secrets.choice(_ALPHABET) for _ in range(14))
    return f"LMS-{_slug(course_title, 24)}-{_slug(session_title, 24)}-{token}"


# ------------------------------------------------------------------ JaaS

@lru_cache(maxsize=1)
def _private_key(path: str) -> Optional[str]:
    p = Path(path)
    return p.read_text(encoding="utf-8") if p.is_file() else None


def jaas_enabled() -> bool:
    return bool(settings.JAAS_APP_ID and settings.JAAS_KID and _private_key(settings.JAAS_PRIVATE_KEY_PATH))


def jaas_room(url: str) -> Optional[str]:
    """'https://8x8.vc/<app-id>/<room>' -> '<room>' (None if it isn't one of our JaaS rooms)."""
    prefix = f"https://{settings.JAAS_DOMAIN}/{settings.JAAS_APP_ID}/"
    if settings.JAAS_APP_ID and url and url.startswith(prefix):
        return url[len(prefix):].strip("/") or None
    return None


def make_jaas_token(*, user: dict[str, Any], room: str, moderator: bool, expires_at: float) -> str:
    """
    The "ticket" for ONE person to ONE room (format: developer.8x8.com/jaas/docs/api-keys-jwt).
    Signed with our private key; 8x8 checks it with the public key we uploaded.
    """
    now = int(time.time())
    payload = {
        "aud": "jitsi",
        "iss": "chat",
        "sub": settings.JAAS_APP_ID,
        "room": room,                      # this room only
        "nbf": now - 10,
        "exp": int(expires_at),
        "context": {
            "user": {
                "id": str(user["_id"]),
                "name": user.get("name") or "Student",
                "email": user.get("email") or "",
                "moderator": "true" if moderator else "false",
            },
            "features": {                  # nothing that costs money / needs extra setup
                "livestreaming": False, "recording": False, "transcription": False, "outbound-call": False,
            },
            "room": {"regex": False},
        },
    }
    key = _private_key(settings.JAAS_PRIVATE_KEY_PATH)
    return jwt.encode(payload, key, algorithm="RS256", headers={"kid": settings.JAAS_KID})


# ------------------------------------------------------------------ public

def generate_meeting(course_title: str, session_title: str) -> tuple[str, str]:
    """A fresh room -> (url, provider). JaaS when configured, public Jitsi otherwise."""
    room = _room_name(course_title, session_title)
    if jaas_enabled():
        return f"https://{settings.JAAS_DOMAIN}/{settings.JAAS_APP_ID}/{room}", "jaas"
    return f"{settings.JITSI_BASE_URL.rstrip('/')}/{room}", "jitsi"


def generate_meeting_url(course_title: str, session_title: str) -> str:
    return generate_meeting(course_title, session_title)[0]
