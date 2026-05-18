"""
Course CRUD endpoints.

POST   /courses          -> create a new course (instructor only) — multipart, optional thumbnail
GET    /courses          -> list all courses (any logged-in user)
GET    /courses/{id}     -> get a single course (any logged-in user)
PATCH  /courses/{id}     -> edit a course (owning instructor only)
DELETE /courses/{id}     -> delete a course (owning instructor only)
"""

import os
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    status,
)

from app.config import settings
from app.core.dependencies import get_current_user, require_instructor
from app.database import courses_collection
from app.models.course import CourseResponse, CourseUpdate


router = APIRouter(prefix="/courses", tags=["courses"])


ALLOWED_THUMBNAIL_TYPES: dict[str, list[str]] = {
    "image/jpeg": [".jpg", ".jpeg"],
    "image/png": [".png"],
    "image/webp": [".webp"],
}


# ============================================================
# Helpers
# ============================================================

def _course_doc_to_response(course: dict[str, Any]) -> CourseResponse:
    return CourseResponse(
        id=str(course["_id"]),
        title=course["title"],
        description=course["description"],
        instructor_id=str(course["instructor_id"]),
        category=course.get("category"),
        thumbnail_url=(
            f"/static/thumbnails/{course['thumbnail_path']}"
            if course.get("thumbnail_path")
            else None
        ),
        created_at=course["created_at"],
    )


def _parse_object_id(raw: str, field_name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field_name} format.",
        )


async def _save_thumbnail_or_none(file: Optional[UploadFile]) -> Optional[str]:
    """Validate & save an uploaded thumbnail. Returns the stored filename or None."""
    if file is None or not file.filename:
        return None

    if file.content_type not in ALLOWED_THUMBNAIL_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Thumbnail must be JPEG, PNG, or WebP.",
        )
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_THUMBNAIL_TYPES[file.content_type]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Filename extension '{ext}' doesn't match content type '{file.content_type}'.",
        )
    contents = await file.read()
    if len(contents) > settings.MAX_THUMBNAIL_BYTES:
        max_mb = settings.MAX_THUMBNAIL_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Thumbnail too large. Max {max_mb} MB.",
        )

    os.makedirs(settings.THUMBNAIL_DIR, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{ext}"
    full_path = os.path.join(settings.THUMBNAIL_DIR, stored_name)
    with open(full_path, "wb") as out:
        out.write(contents)
    return stored_name


# ============================================================
# Endpoints
# ============================================================

@router.post(
    "",
    response_model=CourseResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new course (instructor only) — multipart with optional thumbnail",
)
async def create_course(
    title: Annotated[str, Form()],
    description: Annotated[str, Form()],
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
    category: Annotated[Optional[str], Form()] = None,
    thumbnail: Annotated[Optional[UploadFile], File()] = None,
) -> CourseResponse:
    """The course is automatically owned by the calling instructor."""

    title_clean = title.strip()
    if not (3 <= len(title_clean) <= 120):
        raise HTTPException(400, "title must be 3-120 characters.")
    desc_clean = description.strip()
    if not (10 <= len(desc_clean) <= 2000):
        raise HTTPException(400, "description must be 10-2000 characters.")

    thumbnail_path = await _save_thumbnail_or_none(thumbnail)

    doc: dict[str, Any] = {
        "title": title_clean,
        "description": desc_clean,
        "instructor_id": instructor["_id"],
        "category": category.strip() if category and category.strip() else None,
        "thumbnail_path": thumbnail_path,
        "created_at": datetime.now(timezone.utc),
    }
    result = await courses_collection.insert_one(doc)
    doc["_id"] = result.inserted_id
    return _course_doc_to_response(doc)


@router.get(
    "",
    response_model=list[CourseResponse],
    summary="List courses with optional search and category filter",
)
async def list_courses(
    _user: Annotated[dict[str, Any], Depends(get_current_user)],
    search: Optional[str] = None,
    category: Optional[str] = None,
) -> list[CourseResponse]:
    """
    Optional query params:
      - search:   case-insensitive substring match on title OR description
      - category: exact match on the course's category name
    """
    query: dict[str, Any] = {}

    if search and search.strip():
        # Escape regex special characters so the user's input is treated literally.
        import re

        safe = re.escape(search.strip())
        query["$or"] = [
            {"title": {"$regex": safe, "$options": "i"}},
            {"description": {"$regex": safe, "$options": "i"}},
        ]

    if category and category.strip():
        query["category"] = category.strip()

    cursor = courses_collection.find(query).sort("created_at", -1)
    docs = await cursor.to_list(length=None)
    return [_course_doc_to_response(c) for c in docs]


@router.get(
    "/{course_id}",
    response_model=CourseResponse,
    summary="Get a single course (any logged-in user)",
)
async def get_course(
    course_id: str,
    _user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> CourseResponse:
    course_oid = _parse_object_id(course_id, "course id")
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )
    return _course_doc_to_response(course)


@router.patch(
    "/{course_id}",
    response_model=CourseResponse,
    summary="Update a course (owning instructor only)",
)
async def update_course(
    course_id: str,
    payload: CourseUpdate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> CourseResponse:
    course_oid = _parse_object_id(course_id, "course id")
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )

    if course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit courses you own.",
        )

    update_fields: dict[str, Any] = {}
    if payload.title is not None:
        update_fields["title"] = payload.title.strip()
    if payload.description is not None:
        update_fields["description"] = payload.description.strip()
    if payload.category is not None:
        update_fields["category"] = payload.category.strip() or None

    if not update_fields:
        return _course_doc_to_response(course)

    await courses_collection.update_one(
        {"_id": course_oid},
        {"$set": update_fields},
    )
    course.update(update_fields)
    return _course_doc_to_response(course)


@router.delete(
    "/{course_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a course (owning instructor only)",
)
async def delete_course(
    course_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    course_oid = _parse_object_id(course_id, "course id")
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )
    if course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete courses you own.",
        )

    # Best-effort thumbnail cleanup.
    if course.get("thumbnail_path"):
        try:
            full_path = os.path.join(
                settings.THUMBNAIL_DIR, course["thumbnail_path"]
            )
            if os.path.exists(full_path):
                os.remove(full_path)
        except OSError:
            pass

    await courses_collection.delete_one({"_id": course_oid})
    return None
