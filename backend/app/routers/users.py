"""
User management endpoints.

GET   /users                 -> list all users (admin only)
GET   /users/me              -> current user's profile (any logged-in user)
PATCH /users/me              -> admin only: change own name (others get 403)
PATCH /users/{user_id}/name  -> change a user's name (admin only)
PATCH /users/{user_id}/role  -> change a user's role (admin only)

Why names are locked: a student could rename themselves to a classmate's name
and confuse the teacher when entering grades. Names are part of the identity,
so only the administration can correct them.
"""

from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status

from app.core.dependencies import get_current_user, require_admin
from app.core.security import hash_password, verify_password
from app.database import users_collection
from app.models.user import (
    ChangePasswordRequest,
    ProfileUpdateRequest,
    RoleUpdateRequest,
    UserResponse,
)


router = APIRouter(prefix="/users", tags=["users"])


def _user_doc_to_response(user: dict[str, Any]) -> UserResponse:
    """Convert a raw MongoDB user document into our public UserResponse."""
    return UserResponse(
        id=str(user["_id"]),
        name=user["name"],
        email=user["email"],
        role=user["role"],
        created_at=user["created_at"],
    )


@router.get(
    "/me",
    response_model=UserResponse,
    summary="Get the current user's profile",
)
async def get_my_profile(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> UserResponse:
    """
    Returns the profile of whoever is calling, based on their JWT.
    Frontend hits this right after login to know who's logged in.
    """
    return _user_doc_to_response(current_user)


@router.patch(
    "/me",
    response_model=UserResponse,
    summary="Update the current user's profile (name)",
)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> UserResponse:
    if current_user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your name is managed by the administration. Contact the admin to correct it.",
        )
    new_name = payload.name.strip()
    if not (2 <= len(new_name) <= 80):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Name must be 2-80 characters.",
        )
    await users_collection.update_one(
        {"_id": current_user["_id"]},
        {"$set": {"name": new_name}},
    )
    current_user["name"] = new_name
    return _user_doc_to_response(current_user)


@router.post(
    "/me/password",
    summary="Change my own password",
)
async def change_my_password(
    payload: ChangePasswordRequest,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> dict[str, str]:
    if not verify_password(
        payload.current_password, current_user["hashed_password"]
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from current password.",
        )
    new_hash = hash_password(payload.new_password)
    await users_collection.update_one(
        {"_id": current_user["_id"]},
        {"$set": {"hashed_password": new_hash}},
    )
    return {"message": "Password updated."}


@router.get(
    "",
    response_model=list[UserResponse],
    summary="List all users (admin only)",
)
async def list_users(
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> list[UserResponse]:
    cursor = users_collection.find({})
    docs = await cursor.to_list(length=None)
    return [_user_doc_to_response(u) for u in docs]


@router.patch(
    "/{user_id}/role",
    response_model=UserResponse,
    summary="Change a user's role (admin only)",
)
async def update_user_role(
    user_id: str,
    payload: RoleUpdateRequest,
    admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> UserResponse:
    """
    Promote a Student to Instructor or demote an Instructor back to Student.

    Security rules enforced:
      - Caller MUST be admin (handled by require_admin).
      - Cannot modify other admins through this endpoint.
      - Cannot demote yourself either (defensive — keeps at least one admin).
      - Cannot SET role to "admin" — Pydantic blocks that at the schema level.
    """

    # 1. Parse and validate the user id format.
    try:
        target_oid = ObjectId(user_id)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid user id format.",
        )

    # 2. Find the target user.
    target = await users_collection.find_one({"_id": target_oid})
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    # 3. Don't touch admin accounts here.
    if target["role"] == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin accounts cannot be modified through this endpoint.",
        )

    # 4. No-op shortcut.
    if target["role"] == payload.role:
        return _user_doc_to_response(target)

    # 5. Apply the change.
    await users_collection.update_one(
        {"_id": target_oid},
        {"$set": {"role": payload.role}},
    )

    target["role"] = payload.role
    return _user_doc_to_response(target)



@router.patch(
    "/{user_id}/name",
    response_model=UserResponse,
    summary="Correct a user's name (admin only)",
)
async def update_user_name(
    user_id: str,
    payload: ProfileUpdateRequest,
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> UserResponse:
    try:
        target_oid = ObjectId(user_id)
    except (InvalidId, TypeError):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid user id format.")
    new_name = " ".join(payload.name.split())
    if not (2 <= len(new_name) <= 80):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Name must be 2-80 characters.")
    target = await users_collection.find_one({"_id": target_oid})
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    await users_collection.update_one({"_id": target_oid}, {"$set": {"name": new_name}})
    target["name"] = new_name
    return _user_doc_to_response(target)
