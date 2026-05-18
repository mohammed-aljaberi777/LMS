"""
Category endpoints.

GET    /categories          -> list all (any logged-in user)
POST   /categories          -> create (admin only)
PATCH  /categories/{id}     -> rename (admin only, also bulk-renames on courses)
DELETE /categories/{id}     -> delete (admin only, clears category on affected courses)
"""

from datetime import datetime, timezone
from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.errors import DuplicateKeyError

from app.core.dependencies import get_current_user, require_admin
from app.database import categories_collection, courses_collection
from app.models.category import (
    CategoryCreate,
    CategoryResponse,
    CategoryUpdate,
)


router = APIRouter(prefix="/categories", tags=["categories"])


def _to_response(c: dict[str, Any]) -> CategoryResponse:
    return CategoryResponse(
        id=str(c["_id"]),
        name=c["name"],
        created_at=c["created_at"],
    )


def _parse_object_id(raw: str) -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid category id format.",
        )


@router.get(
    "",
    response_model=list[CategoryResponse],
    summary="List all categories (any logged-in user)",
)
async def list_categories(
    _user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[CategoryResponse]:
    cursor = categories_collection.find({}).sort("name", 1)
    docs = await cursor.to_list(length=None)
    return [_to_response(c) for c in docs]


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new category (admin only)",
)
async def create_category(
    payload: CategoryCreate,
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> CategoryResponse:
    name_clean = payload.name.strip()
    doc = {
        "name": name_clean,
        "created_at": datetime.now(timezone.utc),
    }
    try:
        result = await categories_collection.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A category named '{name_clean}' already exists.",
        )
    doc["_id"] = result.inserted_id
    return _to_response(doc)


@router.patch(
    "/{category_id}",
    response_model=CategoryResponse,
    summary="Rename a category (admin only). Bulk-renames affected courses.",
)
async def rename_category(
    category_id: str,
    payload: CategoryUpdate,
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> CategoryResponse:
    cat_oid = _parse_object_id(category_id)
    cat = await categories_collection.find_one({"_id": cat_oid})
    if cat is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found.",
        )

    new_name = payload.name.strip()
    old_name = cat["name"]

    if new_name == old_name:
        return _to_response(cat)

    existing = await categories_collection.find_one({"name": new_name})
    if existing is not None and existing["_id"] != cat_oid:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A category named '{new_name}' already exists.",
        )

    # Rename the category.
    await categories_collection.update_one(
        {"_id": cat_oid},
        {"$set": {"name": new_name}},
    )
    # Bulk-rename on all courses using the old name.
    await courses_collection.update_many(
        {"category": old_name},
        {"$set": {"category": new_name}},
    )

    cat["name"] = new_name
    return _to_response(cat)


@router.delete(
    "/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a category (admin only). Affected courses' category becomes null.",
)
async def delete_category(
    category_id: str,
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> None:
    cat_oid = _parse_object_id(category_id)
    cat = await categories_collection.find_one({"_id": cat_oid})
    if cat is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found.",
        )

    name = cat["name"]
    # Orphan courses that used this category.
    await courses_collection.update_many(
        {"category": name},
        {"$set": {"category": None}},
    )
    await categories_collection.delete_one({"_id": cat_oid})
    return None
