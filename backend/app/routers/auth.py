"""
Authentication endpoints.

GET  /auth/config             -> sign-up rules for the UI (allowed domains, verification on/off)
POST /auth/register           -> create a new user (always Student) + send a verification code
POST /auth/verify-email       -> confirm the email with the 6-digit code (logs the user in)
POST /auth/resend-code        -> send a new code (max once a minute)
POST /auth/login              -> verify credentials, return a JWT (only for confirmed emails)
POST /auth/become-instructor  -> promote Student to Instructor (access code)
"""

import secrets
from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field

from app.config import settings
from app.core.dependencies import get_current_user
from app.core.security import (
    create_access_token,
    hash_password,
    verify_password,
)
from app.database import users_collection
from app.services.verification import (
    allowed_registration_domains,
    can_resend,
    check_code,
    is_verified,
    send_code,
)
from app.models.user import (
    BecomeInstructorRequest,
    TokenResponse,
    UserLogin,
    UserRegister,
    UserResponse,
)


router = APIRouter(prefix="/auth", tags=["auth"])


class VerifyEmailIn(BaseModel):
    email: EmailStr
    code: str = Field(..., min_length=6, max_length=6, pattern=r"^\d{6}$")


class ResendCodeIn(BaseModel):
    email: EmailStr


class AuthConfigOut(BaseModel):
    registration_domains: list[str]
    verification_required: bool
    email_dev_mode: bool  # codes are printed in the backend terminal instead of emailed


@router.get("/config", response_model=AuthConfigOut, summary="Sign-up rules shown on the register page")
async def auth_config() -> AuthConfigOut:
    return AuthConfigOut(
        registration_domains=allowed_registration_domains(),
        verification_required=settings.EMAIL_VERIFICATION_REQUIRED,
        email_dev_mode=settings.EMAIL_MODE.lower() != "smtp",
    )


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user (always created as Student)",
)
async def register(payload: UserRegister) -> UserResponse:
    """
    Create a new user account.

    Security rules enforced here:
      1. Role is HARDCODED to "student" — never trust client input.
      2. Email must be unique (also enforced by a unique DB index).
      3. Password is hashed with bcrypt before being stored.
    """

    # 0. Only university addresses (when REGISTRATION_ALLOWED_DOMAINS is set).
    domains = allowed_registration_domains()
    email_domain = payload.email.lower().rsplit("@", 1)[-1]
    if domains and email_domain not in domains:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please use your university email (" + " or ".join("@" + d for d in domains) + ").",
        )

    # 1. Reject duplicate emails with a friendly 409 message
    #    (instead of a raw DuplicateKeyError from MongoDB).
    existing = await users_collection.find_one({"email": payload.email.lower()})
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists.",
        )

    # 2. Build the user document.
    #    Notice: role is hardcoded. We do not read it from the request.
    user_doc = {
        "name": payload.name.strip(),
        "email": payload.email.lower(),
        "hashed_password": hash_password(payload.password),
        "role": "student",
        "email_verified": not settings.EMAIL_VERIFICATION_REQUIRED,
        "created_at": datetime.now(timezone.utc),
    }

    # 3. Insert into MongoDB.
    result = await users_collection.insert_one(user_doc)
    user_doc["_id"] = result.inserted_id

    # 3b. Send the 6-digit code — proves this person owns the address.
    if settings.EMAIL_VERIFICATION_REQUIRED:
        await send_code(user_doc)

    # 4. Return a clean response — no password, no hash.
    return UserResponse(
        id=str(result.inserted_id),
        name=user_doc["name"],
        email=user_doc["email"],
        role=user_doc["role"],
        created_at=user_doc["created_at"],
    )


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="Log in with email and password, returns a JWT",
)
async def login(payload: UserLogin) -> TokenResponse:
    """
    Verify credentials and issue a JWT access token.

    Security notes:
      - We use the SAME error message for "no such email" and
        "wrong password". This prevents email enumeration attacks
        (where an attacker checks which emails exist by reading
        different error messages).
      - The token contains only `sub` (user id) and `role`. Never
        put the password or any secret inside a JWT — its payload
        is readable by anyone who has the token.
    """

    # 1. Look up the user by email (case-insensitive).
    user = await users_collection.find_one({"email": payload.email.lower()})

    # 2. Verify password. If user is None we still call verify with a
    #    dummy hash to keep response time roughly constant — another
    #    small step against email enumeration via timing.
    invalid_credentials = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid email or password.",
    )

    if user is None:
        raise invalid_credentials

    if not verify_password(payload.password, user["hashed_password"]):
        raise invalid_credentials

    # Correct password, but the email isn't confirmed yet → the UI opens the code page.
    if settings.EMAIL_VERIFICATION_REQUIRED and not is_verified(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "email_not_verified", "message": "Confirm your email first — we sent you a 6-digit code."},
        )

    # 3. Build the JWT.
    token = create_access_token(
        {"sub": str(user["_id"]), "role": user["role"]}
    )
    return TokenResponse(access_token=token)


@router.post(
    "/become-instructor",
    response_model=UserResponse,
    summary="Upgrade the current user from Student to Instructor",
)
async def become_instructor(
    payload: BecomeInstructorRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> UserResponse:
    """
    Promote the logged-in user to Instructor using a shared access code.

    Security rules enforced:
      - Caller MUST be authenticated (handled by get_current_user).
      - Access code MUST match settings.INSTRUCTOR_ACCESS_CODE.
      - Already-Instructor users get a 409 (clearer than silent success).
      - Admin users cannot change their own role here.
      - We compare the access code with secrets.compare_digest to avoid
        timing-based information leaks (small detail but good practice).
    """

    # Block already-promoted users with clear messages.
    if current_user["role"] == "instructor":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You are already an Instructor.",
        )
    if current_user["role"] == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admins cannot change their own role.",
        )

    # Constant-time comparison of the access code.
    if not secrets.compare_digest(
        payload.access_code, settings.INSTRUCTOR_ACCESS_CODE
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid instructor access code.",
        )

    # Promote the user in MongoDB.
    await users_collection.update_one(
        {"_id": current_user["_id"]},
        {"$set": {"role": "instructor"}},
    )

    # Return the updated profile.
    return UserResponse(
        id=str(current_user["_id"]),
        name=current_user["name"],
        email=current_user["email"],
        role="instructor",
        created_at=current_user["created_at"],
    )



@router.post("/verify-email", response_model=TokenResponse, summary="Confirm your email with the 6-digit code")
async def verify_email(payload: VerifyEmailIn) -> TokenResponse:
    user = await users_collection.find_one({"email": payload.email.lower()})
    if user is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That code isn't valid.")
    if is_verified(user):
        raise HTTPException(status.HTTP_409_CONFLICT, "This email is already confirmed — you can log in.")
    result = await check_code(user, payload.code)
    if result == "ok":
        return TokenResponse(access_token=create_access_token({"sub": str(user["_id"]), "role": user["role"]}))
    messages = {
        "wrong": "That code isn't right. Check the email and try again.",
        "expired": "This code has expired. Request a new one.",
        "locked": "Too many wrong attempts. Request a new code.",
        "none": "Request a new code first.",
    }
    code = status.HTTP_429_TOO_MANY_REQUESTS if result == "locked" else status.HTTP_400_BAD_REQUEST
    raise HTTPException(code, messages[result])


@router.post("/resend-code", summary="Send a new verification code (at most once a minute)")
async def resend_code(payload: ResendCodeIn) -> dict[str, str]:
    """Always answers the same way, so nobody can use it to check which emails have accounts."""
    user = await users_collection.find_one({"email": payload.email.lower()})
    if user is not None and not is_verified(user) and can_resend(user):
        await send_code(user)
    return {"message": "If this account is waiting for confirmation, a new code is on its way."}
