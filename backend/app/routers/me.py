"""
Aggregator endpoints for the current user — used by the Dashboard.

GET /me/assignments           -> assignments from courses I'm enrolled in OR teach
GET /me/instructor-stats      -> instructor's total students + recent submissions
"""

from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from bson import ObjectId
from fastapi import APIRouter, Depends

from app.core.dependencies import get_current_user
from app.database import (
    assignments_collection,
    courses_collection,
    enrollments_collection,
    live_sessions_collection,
    submissions_collection,
)
from app.models.assignment import AssignmentResponse
from app.models.live_session import LiveSessionResponse


router = APIRouter(prefix="/me", tags=["me"])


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


def _session_to_response(s: dict[str, Any]) -> LiveSessionResponse:
    return LiveSessionResponse(
        id=str(s["_id"]),
        course_id=str(s["course_id"]),
        instructor_id=str(s["instructor_id"]),
        title=s["title"],
        description=s.get("description"),
        start_time=s["start_time"],
        duration_minutes=s["duration_minutes"],
        meeting_url=s["meeting_url"],
        meeting_provider=s["meeting_provider"],
        created_at=s["created_at"],
    )


async def _course_ids_for_user(current_user: dict[str, Any]) -> list[ObjectId]:
    """Helper: course ids relevant to the caller based on role."""
    role = current_user["role"]
    user_id = current_user["_id"]
    if role == "admin":
        return [
            c["_id"]
            async for c in courses_collection.find({}, {"_id": 1})
        ]
    if role == "instructor":
        return [
            c["_id"]
            async for c in courses_collection.find(
                {"instructor_id": user_id}, {"_id": 1}
            )
        ]
    return [
        e["course_id"]
        async for e in enrollments_collection.find(
            {"student_id": user_id}, {"course_id": 1}
        )
    ]


@router.get(
    "/assignments",
    response_model=list[AssignmentResponse],
    summary="List assignments relevant to me (enrolled or teaching)",
)
async def my_assignments(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[AssignmentResponse]:
    """
    For students: assignments from courses they're enrolled in.
    For instructors: assignments from courses they teach.
    For admins: all assignments.
    Sorted ascending by due_date.
    """
    role = current_user["role"]
    user_id = current_user["_id"]

    if role == "admin":
        course_ids = [
            c["_id"]
            async for c in courses_collection.find({}, {"_id": 1})
        ]
    elif role == "instructor":
        course_ids = [
            c["_id"]
            async for c in courses_collection.find(
                {"instructor_id": user_id}, {"_id": 1}
            )
        ]
    else:  # student
        course_ids = [
            e["course_id"]
            async for e in enrollments_collection.find(
                {"student_id": user_id}, {"course_id": 1}
            )
        ]

    if not course_ids:
        return []

    docs = await assignments_collection.find(
        {"course_id": {"$in": course_ids}}
    ).sort("due_date", 1).to_list(length=None)

    return [_assignment_to_response(a) for a in docs]


@router.get(
    "/live-sessions",
    response_model=list[LiveSessionResponse],
    summary="List live sessions relevant to me (enrolled or teaching)",
)
async def my_live_sessions(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[LiveSessionResponse]:
    course_ids = await _course_ids_for_user(current_user)
    if not course_ids:
        return []
    docs = await live_sessions_collection.find(
        {"course_id": {"$in": course_ids}}
    ).sort("start_time", 1).to_list(length=None)
    return [_session_to_response(s) for s in docs]


@router.get(
    "/instructor-stats",
    summary="Instructor's dashboard stats (total students, recent submissions)",
)
async def instructor_stats(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> dict[str, int]:
    """
    Returns 0 for non-instructor callers (still a valid response — avoids 403
    so the dashboard can call this for everyone without branching).
    """
    if current_user["role"] not in ("instructor", "admin"):
        return {"total_students": 0, "recent_submissions": 0}

    user_id = current_user["_id"]

    # Course ids the caller teaches.
    if current_user["role"] == "admin":
        course_ids = [
            c["_id"]
            async for c in courses_collection.find({}, {"_id": 1})
        ]
    else:
        course_ids = [
            c["_id"]
            async for c in courses_collection.find(
                {"instructor_id": user_id}, {"_id": 1}
            )
        ]

    if not course_ids:
        return {"total_students": 0, "recent_submissions": 0}

    # Unique student count across all owned courses.
    distinct_students = await enrollments_collection.distinct(
        "student_id", {"course_id": {"$in": course_ids}}
    )

    # Submissions in the last 7 days for owned assignments.
    assignment_ids = [
        a["_id"]
        async for a in assignments_collection.find(
            {"course_id": {"$in": course_ids}}, {"_id": 1}
        )
    ]
    recent_submissions = 0
    if assignment_ids:
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        recent_submissions = await submissions_collection.count_documents(
            {"assignment_id": {"$in": assignment_ids}, "submitted_at": {"$gte": cutoff}}
        )

    return {
        "total_students": len(distinct_students),
        "recent_submissions": recent_submissions,
    }
