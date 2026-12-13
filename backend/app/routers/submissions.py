"""
Submission endpoints.

POST  /assignments/{assignment_id}/submit           -> student uploads
                                                       (re-submit only if the assignment allows it)
GET   /assignments/{assignment_id}/submissions      -> instructor lists ALL submissions (with student names)
GET   /assignments/{assignment_id}/submissions/mine -> student sees their own (incl. grade + feedback)
GET   /submissions/{submission_id}/download         -> instructor OR submitter
PATCH /submissions/{submission_id}/grade            -> owning instructor grades + gives feedback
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
    users_collection,
)
from app.models.submission import GradeRequest, SubmissionResponse
from app.routers.materials import ALLOWED_DOCUMENT_TYPES
from app.services.notifications import notify_user


router = APIRouter(tags=["submissions"])


# ============================================================
# Whitelist: submissions accept the same documents AS materials, plus .zip
# ============================================================
ALLOWED_SUBMISSION_TYPES: dict[str, list[str]] = {
    **ALLOWED_DOCUMENT_TYPES,
    "application/zip": [".zip"],
    "application/x-zip-compressed": [".zip"],  # Windows sometimes reports this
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


def _submission_to_response(
    s: dict[str, Any], student: Optional[dict[str, Any]] = None
) -> SubmissionResponse:
    return SubmissionResponse(
        id=str(s["_id"]),
        assignment_id=str(s["assignment_id"]),
        student_id=str(s["student_id"]),
        student_name=student.get("name") if student else None,
        student_email=student.get("email") if student else None,
        file_path=s["file_path"],
        original_filename=s["original_filename"],
        mime_type=s["mime_type"],
        submitted_at=s["submitted_at"],
        is_late=s["is_late"],
        grade=s.get("grade"),
        feedback=s.get("feedback"),
        graded_at=s.get("graded_at"),
    )


async def _get_assignment_or_404(assignment_oid: ObjectId) -> dict[str, Any]:
    a = await assignments_collection.find_one({"_id": assignment_oid})
    if a is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assignment not found.",
        )
    return a


async def _is_enrolled(course_oid: ObjectId, user_oid: ObjectId) -> bool:
    enrollment = await enrollments_collection.find_one(
        {"course_id": course_oid, "student_id": user_oid}
    )
    return enrollment is not None


def _format_points(value: float) -> str:
    """85.0 -> '85', 87.5 -> '87.5'"""
    return str(int(value)) if float(value).is_integer() else str(value)


# ============================================================
# Endpoints
# ============================================================

@router.post(
    "/assignments/{assignment_id}/submit",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit (or re-submit, if allowed) a file for an assignment — enrolled students",
)
async def submit_assignment(
    assignment_id: str,
    file: Annotated[UploadFile, File()],
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> SubmissionResponse:
    """
    Rules:
      - Caller must be enrolled in the course (and not its instructor).
      - If the assignment has allow_resubmission = false, a second submission
        is rejected with 409.
      - If re-submission is allowed, the new file REPLACES the old one and any
        previous grade/feedback is cleared (the work changed, so it needs re-grading).
      - Submissions after the due_date are accepted but marked is_late = true.
    """
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)
    course_oid = assignment["course_id"]

    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course for this assignment is missing.",
        )
    if course["instructor_id"] == current_user["_id"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Instructors cannot submit to their own assignment.",
        )
    if course.get("archived_at"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This course is archived — it's read-only now.")
    if not await _is_enrolled(course_oid, current_user["_id"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to submit.",
        )

    # Re-submission rule — checked BEFORE we touch the disk.
    existing = await submissions_collection.find_one(
        {"assignment_id": a_oid, "student_id": current_user["_id"]}
    )
    if existing is not None and not assignment.get("allow_resubmission", True):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Resubmission is not allowed for this assignment.",
        )

    # Validate file.
    if file.content_type not in ALLOWED_SUBMISSION_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Unsupported submission file type. Allowed: PDF, Word, "
                "PowerPoint, Excel, ZIP."
            ),
        )
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_SUBMISSION_TYPES[file.content_type]:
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

    # Save new file on disk with a UUID name.
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}{ext}"
    full_path = os.path.join(settings.UPLOAD_DIR, stored_name)
    with open(full_path, "wb") as out:
        out.write(contents)

    now = datetime.now(timezone.utc)
    due = assignment["due_date"]
    if isinstance(due, datetime) and due.tzinfo is None:
        due = due.replace(tzinfo=timezone.utc)
    is_late = now > due

    if existing is not None:
        # Delete the previous file from disk (best effort).
        old_path = os.path.join(settings.UPLOAD_DIR, existing["file_path"])
        try:
            if os.path.exists(old_path):
                os.remove(old_path)
        except OSError:
            pass

        await submissions_collection.update_one(
            {"_id": existing["_id"]},
            {"$set": {
                "file_path": stored_name,
                "original_filename": file.filename,
                "mime_type": file.content_type,
                "submitted_at": now,
                "is_late": is_late,
                # New work → previous grade no longer applies.
                "grade": None,
                "feedback": None,
                "graded_at": None,
            }},
        )
        doc = await submissions_collection.find_one({"_id": existing["_id"]})
        return _submission_to_response(doc)

    doc: dict[str, Any] = {
        "assignment_id": a_oid,
        "student_id": current_user["_id"],
        "file_path": stored_name,
        "original_filename": file.filename,
        "mime_type": file.content_type,
        "submitted_at": now,
        "is_late": is_late,
        "grade": None,
        "feedback": None,
        "graded_at": None,
    }
    result = await submissions_collection.insert_one(doc)
    doc["_id"] = result.inserted_id
    return _submission_to_response(doc)


@router.get(
    "/assignments/{assignment_id}/submissions",
    response_model=list[SubmissionResponse],
    summary="List all submissions for an assignment (owning instructor only)",
)
async def list_assignment_submissions(
    assignment_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[SubmissionResponse]:
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)

    course = await courses_collection.find_one({"_id": assignment["course_id"]})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course for this assignment is missing.",
        )

    is_owner = course["instructor_id"] == current_user["_id"]
    is_admin = current_user["role"] == "admin"
    if not (is_owner or is_admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the course's instructor can view all submissions.",
        )

    docs = await submissions_collection.find(
        {"assignment_id": a_oid}
    ).sort("submitted_at", -1).to_list(length=None)

    # Look up all students in ONE query (no N+1) so the UI can show names.
    student_ids = list({s["student_id"] for s in docs})
    students = await users_collection.find(
        {"_id": {"$in": student_ids}}, {"name": 1, "email": 1}
    ).to_list(length=None)
    by_id = {u["_id"]: u for u in students}

    return [_submission_to_response(s, by_id.get(s["student_id"])) for s in docs]


@router.get(
    "/assignments/{assignment_id}/submissions/mine",
    response_model=Optional[SubmissionResponse],
    summary="Get my submission for this assignment (enrolled students)",
)
async def get_my_submission(
    assignment_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> Optional[SubmissionResponse]:
    a_oid = _parse_object_id(assignment_id, "assignment id")
    assignment = await _get_assignment_or_404(a_oid)

    if not await _is_enrolled(assignment["course_id"], current_user["_id"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course.",
        )

    s = await submissions_collection.find_one(
        {"assignment_id": a_oid, "student_id": current_user["_id"]}
    )
    if s is None:
        return None
    return _submission_to_response(s)


@router.patch(
    "/submissions/{submission_id}/grade",
    response_model=SubmissionResponse,
    summary="Grade a submission and leave feedback (owning instructor only)",
)
async def grade_submission(
    submission_id: str,
    payload: GradeRequest,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> SubmissionResponse:
    """
    Security rules:
      - Only the instructor who OWNS the course can grade (ownership check).
      - Grade must be between 0 and the assignment's max_points.
      - The student gets a single notification (not a course-wide fan-out).
    Re-grading is allowed — calling this again simply overwrites the grade.
    """
    s_oid = _parse_object_id(submission_id, "submission id")
    submission = await submissions_collection.find_one({"_id": s_oid})
    if submission is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Submission not found.",
        )

    assignment = await _get_assignment_or_404(submission["assignment_id"])
    course = await courses_collection.find_one({"_id": assignment["course_id"]})
    if course is None or course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only grade submissions in courses you own.",
        )

    max_points = assignment.get("max_points", 100)
    if payload.grade > max_points:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Grade cannot exceed the maximum of {max_points} points.",
        )

    feedback_clean = payload.feedback.strip() if payload.feedback else None
    now = datetime.now(timezone.utc)

    await submissions_collection.update_one(
        {"_id": s_oid},
        {"$set": {
            "grade": payload.grade,
            "feedback": feedback_clean or None,
            "graded_at": now,
        }},
    )
    submission.update(
        {"grade": payload.grade, "feedback": feedback_clean or None, "graded_at": now}
    )

    # Tell only this student.
    await notify_user(
        submission["student_id"],
        "grade_posted",
        f"Your submission for '{assignment['title']}' was graded: "
        f"{_format_points(payload.grade)}/{max_points}",
        course_id=course["_id"],
    )

    student = await users_collection.find_one(
        {"_id": submission["student_id"]}, {"name": 1, "email": 1}
    )
    return _submission_to_response(submission, student)


@router.get(
    "/submissions/{submission_id}/download",
    summary="Download a submission file (course instructor OR the submitter)",
)
async def download_submission(
    submission_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> FileResponse:
    s_oid = _parse_object_id(submission_id, "submission id")
    submission = await submissions_collection.find_one({"_id": s_oid})
    if submission is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Submission not found.",
        )

    # Permission: the submitter themselves, OR the course's instructor, OR admin.
    is_submitter = submission["student_id"] == current_user["_id"]
    allowed = is_submitter or current_user["role"] == "admin"

    if not allowed:
        assignment = await assignments_collection.find_one(
            {"_id": submission["assignment_id"]}
        )
        if assignment is not None:
            course = await courses_collection.find_one({"_id": assignment["course_id"]})
            if course is not None and course["instructor_id"] == current_user["_id"]:
                allowed = True

    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You don't have access to this submission.",
        )

    full_path = os.path.join(settings.UPLOAD_DIR, submission["file_path"])
    if not os.path.exists(full_path):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="File missing on the server.",
        )

    return FileResponse(
        full_path,
        media_type=submission.get("mime_type") or "application/octet-stream",
        filename=submission.get("original_filename") or submission["file_path"],
    )
