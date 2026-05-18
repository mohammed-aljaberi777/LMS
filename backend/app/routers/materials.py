"""
Material endpoints.

POST /courses/{course_id}/materials/file     -> upload a document (PDF/Word/PowerPoint/Excel)
POST /courses/{course_id}/materials/video    -> add a video link
GET  /courses/{course_id}/materials          -> list materials (instructor + enrolled + admin)
GET  /materials/{material_id}/download       -> download a document file (same access rules)

The "file" endpoint accepts a small whitelist of common document MIME types.
We validate BOTH the Content-Type AND the filename extension to make spoofing
harder. See ALLOWED_DOCUMENT_TYPES below.
"""

import os
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any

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
from fastapi.responses import FileResponse

from app.config import settings
from app.core.dependencies import get_current_user, require_instructor
from app.database import (
    courses_collection,
    enrollments_collection,
    materials_collection,
)
from app.models.material import MaterialResponse, VideoMaterialCreate
from app.services.notifications import notify_course_students


router = APIRouter(tags=["materials"])


# ============================================================
# Whitelist of allowed document file types
# ============================================================
# Each MIME type maps to the file extensions that are valid for it.
# To support a new format (e.g. .epub, .zip), just add it here.
ALLOWED_DOCUMENT_TYPES: dict[str, list[str]] = {
    "application/pdf": [".pdf"],
    "application/msword": [".doc"],
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
    "application/vnd.ms-powerpoint": [".ppt"],
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
    "application/vnd.ms-excel": [".xls"],
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
}


# ============================================================
# Helpers
# ============================================================

def _parse_object_id(raw: str, field_name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field_name} format.",
        )


def _material_doc_to_response(m: dict[str, Any]) -> MaterialResponse:
    return MaterialResponse(
        id=str(m["_id"]),
        course_id=str(m["course_id"]),
        title=m["title"],
        type=m["type"],
        mime_type=m.get("mime_type"),
        original_filename=m.get("original_filename"),
        file_path=m.get("file_path"),
        video_url=m.get("video_url"),
        uploaded_at=m["uploaded_at"],
    )


async def _get_owned_course_or_403(
    course_oid: ObjectId, instructor: dict[str, Any]
) -> dict[str, Any]:
    """Fetch course; 404 if missing, 403 if caller doesn't own it."""
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )
    if course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only add materials to courses you own.",
        )
    return course


async def _user_can_view_course(course_oid: ObjectId, user: dict[str, Any]) -> bool:
    """A user can view a course's materials if they are:
       - an admin, OR
       - the owning instructor, OR
       - enrolled in the course.
    """
    if user["role"] == "admin":
        return True
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        return False
    if course["instructor_id"] == user["_id"]:
        return True
    enrollment = await enrollments_collection.find_one(
        {"course_id": course_oid, "student_id": user["_id"]}
    )
    return enrollment is not None


# ============================================================
# Endpoints
# ============================================================

@router.post(
    "/courses/{course_id}/materials/file",
    response_model=MaterialResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a document file (PDF/Word/PowerPoint/Excel) — owning instructor only",
)
async def upload_document_material(
    course_id: str,
    title: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> MaterialResponse:
    course_oid = _parse_object_id(course_id, "course id")
    await _get_owned_course_or_403(course_oid, instructor)

    # Title sanity check (Form() doesn't run Pydantic validators by default).
    title_clean = title.strip()
    if not (2 <= len(title_clean) <= 120):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="title must be between 2 and 120 characters.",
        )

    # Validate content type against the whitelist.
    if file.content_type not in ALLOWED_DOCUMENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Unsupported file type. Allowed: PDF, Word (.doc/.docx), "
                "PowerPoint (.ppt/.pptx), Excel (.xls/.xlsx)."
            ),
        )

    # Validate the filename extension matches the content type — defends
    # against attacks like renaming evil.exe to evil.pdf with a spoofed type.
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_DOCUMENT_TYPES[file.content_type]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Filename extension '{ext or '(none)'}' does not match the "
                f"declared content type '{file.content_type}'."
            ),
        )

    # Read bytes and enforce the size cap.
    contents = await file.read()
    if len(contents) > settings.MAX_UPLOAD_BYTES:
        max_mb = settings.MAX_UPLOAD_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File too large. Max {max_mb} MB.",
        )

    # Save with a UUID filename (preserving the original extension) so users
    # can't guess paths and can't collide with each other.
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{ext}"
    full_path = os.path.join(settings.UPLOAD_DIR, stored_name)
    with open(full_path, "wb") as out:
        out.write(contents)

    doc: dict[str, Any] = {
        "course_id": course_oid,
        "title": title_clean,
        "type": "document",
        "mime_type": file.content_type,
        "original_filename": file.filename,
        "file_path": stored_name,
        "video_url": None,
        "uploaded_at": datetime.now(timezone.utc),
    }
    result = await materials_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Notify every enrolled student.
    await notify_course_students(
        course_oid,
        "new_material",
        f"New material added: {title_clean}",
    )

    return _material_doc_to_response(doc)


@router.post(
    "/courses/{course_id}/materials/video",
    response_model=MaterialResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add a video link material (owning instructor only)",
)
async def add_video_material(
    course_id: str,
    payload: VideoMaterialCreate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> MaterialResponse:
    course_oid = _parse_object_id(course_id, "course id")
    await _get_owned_course_or_403(course_oid, instructor)

    doc: dict[str, Any] = {
        "course_id": course_oid,
        "title": payload.title.strip(),
        "type": "video_link",
        "file_path": None,
        "video_url": str(payload.video_url),
        "uploaded_at": datetime.now(timezone.utc),
    }
    result = await materials_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Notify every enrolled student.
    await notify_course_students(
        course_oid,
        "new_material",
        f"New material added: {payload.title.strip()}",
    )

    return _material_doc_to_response(doc)


@router.get(
    "/courses/{course_id}/materials",
    response_model=list[MaterialResponse],
    summary="List a course's materials (instructor + enrolled students + admin)",
)
async def list_course_materials(
    course_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[MaterialResponse]:
    course_oid = _parse_object_id(course_id, "course id")

    if not await _user_can_view_course(course_oid, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to view its materials.",
        )

    docs = await materials_collection.find(
        {"course_id": course_oid}
    ).sort("uploaded_at", 1).to_list(length=None)
    return [_material_doc_to_response(m) for m in docs]


@router.delete(
    "/materials/{material_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a material (owning instructor only)",
)
async def delete_material(
    material_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    """
    Remove a material. If it's a document, the file on disk is also deleted.
    Only the instructor who owns the parent course can delete.
    """
    mat_oid = _parse_object_id(material_id, "material id")
    material = await materials_collection.find_one({"_id": mat_oid})
    if material is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Material not found.",
        )

    course = await courses_collection.find_one({"_id": material["course_id"]})
    if course is None or course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete materials in courses you own.",
        )

    # Best-effort cleanup of the file on disk.
    if material.get("file_path"):
        try:
            full_path = os.path.join(settings.UPLOAD_DIR, material["file_path"])
            if os.path.exists(full_path):
                os.remove(full_path)
        except OSError:
            pass

    await materials_collection.delete_one({"_id": mat_oid})
    return None


@router.get(
    "/materials/{material_id}/download",
    summary="Download the document file of a material",
)
async def download_material_file(
    material_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> FileResponse:
    mat_oid = _parse_object_id(material_id, "material id")

    material = await materials_collection.find_one({"_id": mat_oid})
    if material is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Material not found.",
        )
    if material["type"] != "document":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This material has no downloadable file.",
        )

    if not await _user_can_view_course(material["course_id"], current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to download materials.",
        )

    full_path = os.path.join(settings.UPLOAD_DIR, material["file_path"])
    if not os.path.exists(full_path):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="File missing on the server.",
        )

    return FileResponse(
        full_path,
        media_type=material.get("mime_type") or "application/octet-stream",
        filename=material.get("original_filename") or material["file_path"],
    )
