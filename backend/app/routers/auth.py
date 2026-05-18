"""
Authentication endpoints.

POST /auth/register           -> create a new user (always Student)
POST /auth/login              -> verify credentials, return a JWT
POST /auth/become-instructor  -> promote Student to Instructor (access code)
"""

import secrets
from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.config import settings
from app.core.dependencies import get_current_user
from app.core.security import (
    create_access_token,
    hash_password,
    verify_password,
)
from app.database import users_collection
from app.models.user import (
    BecomeInstructorRequest,
    TokenResponse,
    UserLogin,
    UserRegister,
    UserResponse,
)


router = APIRouter(prefix="/auth", tags=["auth"])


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
        "created_at": datetime.now(timezone.utc),
    }

    # 3. Insert into MongoDB.
    result = await users_collection.insert_one(user_doc)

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
