"""
Security utilities — password hashing AND JWT tokens.

Password hashing uses bcrypt directly (not via passlib) to avoid the
compatibility warning between passlib 1.7 and bcrypt 5.x.

JWT tokens use python-jose. The token is signed with our JWT_SECRET so
clients can read it but cannot forge a new one.
"""

from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
from jose import jwt, JWTError

from app.config import settings


# ============================================================
# Password hashing
# ============================================================

def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using bcrypt with a fresh salt."""
    salt = bcrypt.gensalt()  # default cost factor of 12
    hashed_bytes = bcrypt.hashpw(plain_password.encode("utf-8"), salt)
    return hashed_bytes.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Check a plaintext password against a stored bcrypt hash."""
    return bcrypt.checkpw(
        plain_password.encode("utf-8"),
        hashed_password.encode("utf-8"),
    )


# ============================================================
# JWT tokens
# ============================================================

def create_access_token(data: dict[str, Any]) -> str:
    """
    Create a signed JWT access token.

    The `data` dict typically contains:
      - "sub": the user's id (string)
      - "role": the user's role
    We add an "exp" (expiration) claim automatically.
    """
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    to_encode["exp"] = expire
    return jwt.encode(
        to_encode,
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALGORITHM,
    )


def decode_access_token(token: str) -> dict[str, Any]:
    """
    Verify and decode a JWT.

    Raises JWTError if the signature is invalid or the token is expired.
    Caller is expected to translate that into a 401 HTTPException.
    """
    return jwt.decode(
        token,
        settings.JWT_SECRET,
        algorithms=[settings.JWT_ALGORITHM],
    )
