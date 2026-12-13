"""
Assignment endpoints.

POST   /courses/{course_id}/assignments       -> create (multipart, optional file)
GET    /courses/{course_id}/assignments       -> list (enrolled + instructor + admin)
GET    /assignments/{id}                      -> get one (same access rules)
PATCH  /assignments/{id}                      -> edit text fields (owning instructor)
DELETE /assignments/{id}                      -> delete (owning instructor)
GET    /assignments/{id}/attachment/download  -> download the brief file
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
from fastapi.responses import FileResponse

from app.config import settings
from app.core.dependencies import get_current_user, require_instructor
from app.database import (
    assignments_collection,
    courses_collection,
    enrollments_collection,
    submissions_collection,
)
from app.models.assignment import AssignmentResponse, AssignmentUpdate
from app.routers.materials import ALLOWED_DOCUMENT_TYPES
from app.services.notifications import notify_course_students
from app.services.trash import linked_in_gradebook, move_to_trash


router = APIRouter(tags=["assignments"])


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


def _assignment_to_response(a: dict[str, Any]) -> AssignmentResponse:
    return AssignmentResponse(
        id=str(a["_id"]),
        course_id=str(a["course_id"]),
        title=a["title"],
        instructions=a.get("instructions"),
        due_date=a["due_date"],
        max_points=a.get("max_points", 100),
        allow_resubmission=a.get("allow_resubmission", True),
        file_path=a.get("file_path"),
        original_filename=a.get("original_filename"),
        mime_type=a.get("mime_type"),
        instructor_id=str(a["instructor_id"]),
        created_at=a["created_at"],
    )


async def _user_can_view_course(course_oid: ObjectId, user: dict[str, Any]) -> bool:
    """Caller can view the course if admin, owning instructor, or enrolled."""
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


async def _get_assignment_or_404(assignment_oid: ObjectId) -> dict[str, Any]:
    a = await assignments_collection.find_one({"_id": assignment_oid})
    if a is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found.",
        )
    return a


def _ensure_instructor_owns(
    assignment: dict[str, Any], instructor: dict[str, Any]
) -> None:
    if assignment["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only modify assignments you created.",
        )


def _parse_due_date(raw: str) -> datetime:
    """
    Parse an ISO-8601 datetime string from a Form field.
    Accepts '2026-05-20T23:59:00', '2026-05-20T23:59:00Z', or '2026-05-20T23:59:00+00:00'.
    """
    try:
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="due_date must be ISO-8601 (e.g. 2026-05-20T23:59:00).",
        )


# ============================================================
# Endpoints
# ============================================================

@router.post(
    "/courses/{course_id}/assignments",
    response_model=AssignmentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an assignment (owning instructor only)",
)
async def create_assignment(
    course_id: str,
    title: Annotated[str, Form()],
    due_date: Annotated[str, Form()],
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
    instructions: Annotated[Optional[str], Form()] = None,
    max_points: Annotated[int, Form()] = 100,
    allow_resubmission: Annotated[bool, Form()] = True,
    file: Annotated[Optional[UploadFile], File()] = None,
) -> AssignmentResponse:
    """
    Create a new assignment. The file attachment is optional — assignments
    can also be text-only.
    """
    course_oid = _parse_object_id(course_id, "course id")

    # Verify course exists & is owned by the caller.
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )
    if course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only add assignments to courses you own.",
        )

    # Title sanity check.
    title_clean = title.strip()
    if not (2 <= len(title_clean) <= 120):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="title must be between 2 and 120 characters.",
        )

    # Due date.
    due_dt = _parse_due_date(due_date)

    # Grading settings.
    if not (1 <= max_points <= 1000):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="max_points must be between 1 and 1000.",
        )

    # Optional file attachment.
    stored_file_path: Optional[str] = None
    stored_orig_name: Optional[str] = None
    stored_mime: Optional[str] = None

    if file is not None and file.filename:
        if file.content_type not in ALLOWED_DOCUMENT_TYPES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Unsupported attachment type. Allowed: PDF, Word (.doc/.docx), "
                    "PowerPoint (.ppt/.pptx), Excel (.xls/.xlsx)."
                ),
            )
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in ALLOWED_DOCUMENT_TYPES[file.content_type]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Filename extension '{ext or '(none)'}' does not match "
                    f"declared content type '{file.content_type}'."
                ),
            )
        contents = await file.read()
        if len(contents) > settings.MAX_UPLOAD_BYTES:
            max_mb = settings.MAX_UPLOAD_BYTES // (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File too large. Max {max_mb} MB.",
            )

        os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
        stored_name = f"{uuid.uuid4().hex}{ext}"
        full_path = os.path.join(settings.UPLOAD_DIR, stored_name)
        with open(full_path, "wb") as out:
            out.write(contents)

        stored_file_path = stored_name
        stored_orig_name = file.filename
        stored_mime = file.content_type

    instructions_clean = instructions.strip() if instructions else None

    doc: dict[str, Any] = {
        "course_id": course_oid,
        "title": title_clean,
        "instructions": instructions_clean,
        "due_date": due_dt,
        "max_points": max_points,
        "allow_resubmission": allow_resubmission,
        "file_path": stored_file_path,
        "original_filename": stored_orig_name,
        "mime_type": stored_mime,
        "instructor_id": instructor["_id"],
        "created_at": datetime.now(timezone.utc),
    }
    result = await assignments_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Notify every enrolled student.
    await notify_course_students(
        course_oid,
        "new_assignment",
        f"New assignment uploaded: {title_clean}",
    )

    return _assignment_to_response(doc)


@router.get(
    "/courses/{course_id}/assignments",
    response_model=list[AssignmentResponse],
    summary="List a course's assignments (instructor + enrolled + admin)",
)
async def list_course_assignments(
    course_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[AssignmentResponse]:
    course_oid = _parse_object_id(course_id, "course id")

    if not await _user_can_view_course(course_oid, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to view its assignments.",
        )

    docs = await assignments_collection.find(
        {"course_id": course_oid}
    ).sort("due_date", 1).to_list(length=None)

    return [_assignment_to_response(a) for a in docs]


@router.get(
    "/assignments/{assignment_id}",
    response_model=AssignmentResponse,
    summary="Get one assignment (instructor + enrolled + admin)",
)
async def get_assignment(
    assignment_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> AssignmentResponse:
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)

    if not await _user_can_view_course(assignment["course_id"], current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to view this assignment.",
        )

    return _assignment_to_response(assignment)


@router.patch(
    "/assignments/{assignment_id}",
    response_model=AssignmentResponse,
    summary="Edit an assignment's title/instructions/due_date (owning instructor)",
)
async def update_assignment(
    assignment_id: str,
    payload: AssignmentUpdate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> AssignmentResponse:
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)
    _ensure_instructor_owns(assignment, instructor)

    update_fields: dict[str, Any] = {}

    if payload.title is not None:
        title_clean = payload.title.strip()
        if not (2 <= len(title_clean) <= 120):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="title must be between 2 and 120 characters.",
            )
        update_fields["title"] = title_clean

    if payload.instructions is not None:
        update_fields["instructions"] = payload.instructions.strip() or None

    if payload.due_date is not None:
        dt = payload.due_date
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        update_fields["due_date"] = dt

    if payload.max_points is not None:
        update_fields["max_points"] = payload.max_points

    if payload.allow_resubmission is not None:
        update_fields["allow_resubmission"] = payload.allow_resubmission

    if update_fields:
        await assignments_collection.update_one(
            {"_id": a_oid},
            {"$set": update_fields},
        )
        assignment.update(update_fields)

    return _assignment_to_response(assignment)


@router.delete(
    "/assignments/{assignment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an assignment (owning instructor only)",
)
async def delete_assignment(
    assignment_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)
    _ensure_instructor_owns(assignment, instructor)

    # Moved to the TRASH: the brief file and every student submission stay and come back with Restore.
    used_by = await linked_in_gradebook(assignment["course_id"], assignment_id=str(a_oid))
    if used_by:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            f"The gradebook item \"{used_by}\" uses this assignment — unlink it in Grades first, otherwise final grades would change.")
    subs = await submissions_collection.count_documents({"assignment_id": a_oid})
    await move_to_trash("assignment", assignment, instructor, course_id=assignment["course_id"],
                        title=assignment["title"], owner_id=assignment["instructor_id"], summary=f"{subs} submissions")
    return None


@router.get(
    "/assignments/{assignment_id}/attachment/download",
    summary="Download the brief file of an assignment",
)
async def download_assignment_attachment(
    assignment_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> FileResponse:
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)

    if not await _user_can_view_course(assignment["course_id"], current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to access this file.",
        )

    if not assignment.get("file_path"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This assignment has no attached file.",
        )

    full_path = os.path.join(settings.UPLOAD_DIR, assignment["file_path"])
    if not os.path.exists(full_path):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="File missing on the server.",
        )

    return FileResponse(
        full_path,
        media_type=assignment.get("mime_type") or "application/octet-stream",
        filename=assignment.get("original_filename") or assignment["file_path"],
    )
