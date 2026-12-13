"""
Course CRUD endpoints.

POST   /courses          -> create a new course (instructor only) — multipart, optional thumbnail
GET    /courses          -> list all courses (any logged-in user)
GET    /courses/{id}     -> get a single course (any logged-in user)
PATCH  /courses/{id}     -> edit a course (owning instructor only)
PUT    /courses/{id}/thumbnail  -> change the picture  ·  DELETE → remove it
POST   /courses/{id}/archive    -> read-only, hidden from the catalogue  ·  /unarchive
DELETE /courses/{id}     -> move to the TRASH (restorable — nothing is lost)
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
from app.database import (
    assignments_collection,
    courses_collection,
    enrollments_collection,
    project_submissions_collection,
    projects_collection,
    submissions_collection,
)
from app.services.trash import move_to_trash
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

def thumbnail_url(course: dict[str, Any]) -> Optional[str]:
    """The ONE place that turns the stored file name into a URL (used by every page)."""
    return f"/static/thumbnails/{course['thumbnail_path']}" if course.get("thumbnail_path") else None


def _course_doc_to_response(course: dict[str, Any]) -> CourseResponse:
    archived = course.get("archived_at")
    if archived is not None and archived.tzinfo is None:
        archived = archived.replace(tzinfo=timezone.utc)
    return CourseResponse(
        id=str(course["_id"]),
        title=course["title"],
        description=course["description"],
        instructor_id=str(course["instructor_id"]),
        category=course.get("category"),
        thumbnail_url=thumbnail_url(course),
        archived_at=archived,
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
    user: Annotated[dict[str, Any], Depends(get_current_user)],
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
    # Archived courses leave the catalogue; their teacher (and the admin) still see them.
    docs = [c for c in docs if not c.get("archived_at") or user["role"] == "admin" or c["instructor_id"] == user["_id"]]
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


async def _owned_course(course_id: str, instructor: dict[str, Any]) -> dict[str, Any]:
    course = await courses_collection.find_one({"_id": _parse_object_id(course_id, "course id")})
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    if course["instructor_id"] != instructor["_id"] and instructor["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change courses you own.")
    return course


@router.put("/{course_id}/thumbnail", response_model=CourseResponse, summary="Change the course picture (owner)")
async def change_thumbnail(
    course_id: str,
    thumbnail: Annotated[UploadFile, File()],
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> CourseResponse:
    course = await _owned_course(course_id, instructor)
    new_name = await _save_thumbnail_or_none(thumbnail)   # validated: type, extension, size
    if not new_name:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose an image.")
    await courses_collection.update_one({"_id": course["_id"]}, {"$set": {"thumbnail_path": new_name}})
    _remove_thumbnail_file(course.get("thumbnail_path"))
    course["thumbnail_path"] = new_name
    return _course_doc_to_response(course)


@router.delete("/{course_id}/thumbnail", response_model=CourseResponse, summary="Remove the course picture (owner)")
async def remove_thumbnail(course_id: str, instructor: Annotated[dict[str, Any], Depends(require_instructor)]) -> CourseResponse:
    course = await _owned_course(course_id, instructor)
    await courses_collection.update_one({"_id": course["_id"]}, {"$set": {"thumbnail_path": None}})
    _remove_thumbnail_file(course.get("thumbnail_path"))
    course["thumbnail_path"] = None
    return _course_doc_to_response(course)


def _remove_thumbnail_file(name: Optional[str]) -> None:
    if not name:
        return
    try:
        full = os.path.join(settings.THUMBNAIL_DIR, name)
        if os.path.exists(full):
            os.remove(full)
    except OSError:
        pass


@router.post("/{course_id}/archive", response_model=CourseResponse, summary="Archive: read-only, hidden from the catalogue")
async def archive_course(course_id: str, instructor: Annotated[dict[str, Any], Depends(require_instructor)]) -> CourseResponse:
    """End of semester: students keep seeing the course and their grades, but nothing new can be
    submitted and nobody new can enrol. Undo with /unarchive."""
    course = await _owned_course(course_id, instructor)
    if not course.get("archived_at"):
        course["archived_at"] = datetime.now(timezone.utc)
        await courses_collection.update_one({"_id": course["_id"]}, {"$set": {"archived_at": course["archived_at"]}})
    return _course_doc_to_response(course)


@router.post("/{course_id}/unarchive", response_model=CourseResponse, summary="Make an archived course active again")
async def unarchive_course(course_id: str, instructor: Annotated[dict[str, Any], Depends(require_instructor)]) -> CourseResponse:
    course = await _owned_course(course_id, instructor)
    await courses_collection.update_one({"_id": course["_id"]}, {"$set": {"archived_at": None}})
    course["archived_at"] = None
    return _course_doc_to_response(course)


@router.delete(
    "/{course_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Move a course to the trash (owner) — restorable, nothing is lost",
)
async def delete_course(
    course_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    """
    The course leaves every list and page, but NOTHING is erased: enrolments,
    submissions, grades, projects... all stay and come back with "Restore".
    Only an admin can delete it forever from the trash.
    """
    course = await _owned_course(course_id, instructor)
    cid = course["_id"]
    students = await enrollments_collection.count_documents({"course_id": cid})
    a_ids = [a["_id"] async for a in assignments_collection.find({"course_id": cid}, {"_id": 1})]
    p_ids = [p["_id"] async for p in projects_collection.find({"course_id": cid}, {"_id": 1})]
    work = (await submissions_collection.count_documents({"assignment_id": {"$in": a_ids}})
            + await project_submissions_collection.count_documents({"project_id": {"$in": p_ids}}))
    await move_to_trash("course", course, instructor, course_id=cid, title=course["title"],
                        owner_id=course["instructor_id"], summary=f"{students} students · {work} submissions")
    return None
