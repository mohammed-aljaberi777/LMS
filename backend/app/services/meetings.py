"""
Meeting-link generation for online sessions.

We don't call any external API: Jitsi opens a room the first time someone
visits a new room URL. So the server only has to build a UNIQUE and
HARD-TO-GUESS room name:

    https://meet.jit.si/LMS-DatabaseSystems-Lecture1-k7Q2xM9pLwT4

  - readable part  → helps the teacher and students recognise the room
  - random part    → 14 lowercase letters/digits (~72 bits), so nobody can
                     guess the link and join a class they're not part of.
                     Lowercase on purpose: Jitsi splits room names at capital
                     letters for display, so a mixed-case token looked like
                     "C Uuuu Kh Zz H Jv…".
"""

import re
import secrets
import string

from app.config import settings

_ALPHABET = string.ascii_lowercase + string.digits


def _slug(text: str, limit: int) -> str:
    """'Database Systems — Lecture 1' -> 'DatabaseSystemsLecture1' (letters/digits only)."""
    words = re.findall(r"[A-Za-z0-9]+", text or "")
    return "".join(w[:1].upper() + w[1:] for w in words)[:limit] or "Class"


def generate_meeting_url(course_title: str, session_title: str) -> str:
    token = "".join(secrets.choice(_ALPHABET) for _ in range(14))
    room = f"LMS-{_slug(course_title, 24)}-{_slug(session_title, 24)}-{token}"
    return f"{settings.JITSI_BASE_URL.rstrip('/')}/{room}"
