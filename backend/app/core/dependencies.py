"""
FastAPI dependencies — reusable building blocks for routes.

The most important one is `get_current_user`. Add it to any route
that requires authentication and FastAPI will:
  1. Extract the Bearer token from the Authorization header
  2. Verify and decode the JWT
  3. Look up the user in MongoDB
  4. Inject the user document into your endpoint function

If anything goes wrong, FastAPI returns 401 automatically.
"""

from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError

from app.core.security import decode_access_token
from app.database import users_collection


# Clients send `Authorization: Bearer <token>`. FastAPI extracts the token
# for us, and the Swagger UI gets a green "Authorize" button for free.
bearer_scheme = HTTPBearer(auto_error=True)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer_scheme)],
) -> dict[str, Any]:
    """Decode the JWT and return the current user's MongoDB document."""

    invalid = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired token.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    # 1. Verify and decode the JWT (signature + expiration).
    try:
        payload = decode_access_token(credentials.credentials)
    except JWTError:
        raise invalid

    # 2. Pull the user id out of the `sub` claim.
    user_id_str = payload.get("sub")
    if not user_id_str:
        raise invalid

    # 3. Convert the id string back into an ObjectId for the DB query.
    try:
        user_oid = ObjectId(user_id_str)
    except (InvalidId, TypeError):
        raise invalid

    # 4. Fetch the user. They might have been deleted while their token is
    #    still technically valid — handle that gracefully.
    user = await users_collection.find_one({"_id": user_oid})
    if user is None:
        raise invalid

    return user


# ============================================================
# Role-based access control
# ============================================================

def require_role(*allowed_roles: str):
    """
    Factory that builds a dependency requiring the user to have one of the
    given roles. Use it like this:

        require_admin = require_role("admin")
        require_instructor_or_admin = require_role("instructor", "admin")

        @router.get("/users")
        async def list_users(_: Annotated[dict, Depends(require_admin)]):
            ...

    The `*allowed_roles` syntax means it accepts ANY number of role strings.
    """

    async def dependency(
        current_user: Annotated[dict[str, Any], Depends(get_current_user)],
    ) -> dict[str, Any]:
        if current_user["role"] not in allowed_roles:
            roles_str = ", ".join(allowed_roles)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"This action requires one of these roles: {roles_str}.",
            )
        return current_user

    return dependency


# Concrete dependencies you import elsewhere:
require_admin = require_role("admin")
require_instructor = require_role("instructor", "admin")
# (Admins are allowed wherever instructors are allowed, by convention.)
