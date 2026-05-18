"""
Live session endpoints.

POST   /courses/{course_id}/live-sessions    -> schedule a session (owning instructor)
GET    /courses/{course_id}/live-sessions    -> list (enrolled + instructor + admin)
GET    /live-sessions/{id}                   -> single session
PATCH  /live-sessions/{id}                   -> update (owning instructor)
DELETE /live-sessions/{id}                   -> delete (owning instructor)

No video processing happens here. We only store a URL and notify students.
"""

from datetime import datetime, timezone
from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status

from app.core.dependencies import get_current_user, require_instructor
from app.database import (
    courses_collection,
    enrollments_collection,
    live_sessions_collection,
)
from app.models.live_session import (
    LiveSessionCreate,
    LiveSessionResponse,
    LiveSessionUpdate,
    detect_provider,
)
from app.services.notifications import notify_course_students


router = APIRouter(tags=["live-sessions"])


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


def _session_to_response(s: dict[str, Any]) -> LiveSessionResponse:
    start_time = s["start_time"]
    created_at = s["created_at"]

    # MongoDB strips timezone info from datetimes.
    # Reattach UTC timezone if missing.
    if start_time.tzinfo is None:
        start_time = start_time.replace(tzinfo=timezone.utc)

    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)

    return LiveSessionResponse(
        id=str(s["_id"]),
        course_id=str(s["course_id"]),
        instructor_id=str(s["instructor_id"]),
        title=s["title"],
        description=s.get("description"),
        start_time=start_time,
        duration_minutes=s["duration_minutes"],
        meeting_url=s["meeting_url"],
        meeting_provider=s["meeting_provider"],
        created_at=created_at,
    )


async def _user_can_view_course(course_oid: ObjectId, user: dict[str, Any]) -> bool:
    """Admin, owning instructor, or enrolled student can view."""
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


def _format_human_time(dt: datetime) -> str:
    local_dt = dt.astimezone()
    return local_dt.strftime("%a, %b %d at %I:%M %p")

# ============================================================
# Endpoints
# ============================================================

@router.post(
    "/courses/{course_id}/live-sessions",
    response_model=LiveSessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Schedule a live session (owning instructor only)",
)
async def create_live_session(
    course_id: str,
    payload: LiveSessionCreate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> LiveSessionResponse:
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
            detail="You can only schedule sessions for courses you own.",
        )

    # Normalize start_time to be timezone-aware (UTC).
    start = payload.start_time
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)

    meeting_url = str(payload.meeting_url)
    provider = detect_provider(meeting_url)

    doc: dict[str, Any] = {
        "course_id": course_oid,
        "instructor_id": instructor["_id"],
        "title": payload.title.strip(),
        "description": (
            payload.description.strip() if payload.description else None
        ),
        "start_time": start,
        "duration_minutes": payload.duration_minutes,
        "meeting_url": meeting_url,
        "meeting_provider": provider,
        "created_at": datetime.now(timezone.utc),
    }
    result = await live_sessions_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Notify every enrolled student.
    await notify_course_students(
        course_oid,
        "new_lecture",
        f"New live lecture scheduled: {payload.title.strip()} — {_format_human_time(start)}",
    )

    return _session_to_response(doc)


@router.get(
    "/courses/{course_id}/live-sessions",
    response_model=list[LiveSessionResponse],
    summary="List live sessions for a course (enrolled + instructor + admin)",
)
async def list_course_live_sessions(
    course_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[LiveSessionResponse]:
    course_oid = _parse_object_id(course_id, "course id")
    if not await _user_can_view_course(course_oid, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to view its live sessions.",
        )
    docs = await live_sessions_collection.find(
        {"course_id": course_oid}
    ).sort("start_time", 1).to_list(length=None)
    return [_session_to_response(s) for s in docs]


@router.get(
    "/live-sessions/{session_id}",
    response_model=LiveSessionResponse,
    summary="Get one live session",
)
async def get_live_session(
    session_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> LiveSessionResponse:
    s_oid = _parse_object_id(session_id, "session id")
    s = await live_sessions_collection.find_one({"_id": s_oid})
    if s is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Live session not found.",
        )
    if not await _user_can_view_course(s["course_id"], current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to view this session.",
        )
    return _session_to_response(s)


@router.patch(
    "/live-sessions/{session_id}",
    response_model=LiveSessionResponse,
    summary="Update a live session (owning instructor)",
)
async def update_live_session(
    session_id: str,
    payload: LiveSessionUpdate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> LiveSessionResponse:
    s_oid = _parse_object_id(session_id, "session id")
    s = await live_sessions_collection.find_one({"_id": s_oid})
    if s is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Live session not found.",
        )
    if s["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit your own sessions.",
        )

    update: dict[str, Any] = {}
    if payload.title is not None:
        update["title"] = payload.title.strip()
    if payload.description is not None:
        update["description"] = payload.description.strip() or None
    if payload.start_time is not None:
        dt = payload.start_time
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        update["start_time"] = dt
    if payload.duration_minutes is not None:
        update["duration_minutes"] = payload.duration_minutes
    if payload.meeting_url is not None:
        new_url = str(payload.meeting_url)
        update["meeting_url"] = new_url
        update["meeting_provider"] = detect_provider(new_url)

    if update:
        await live_sessions_collection.update_one(
            {"_id": s_oid}, {"$set": update}
        )
        s.update(update)
    return _session_to_response(s)


@router.delete(
    "/live-sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a live session (owning instructor)",
)
async def delete_live_session(
    session_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    s_oid = _parse_object_id(session_id, "session id")
    s = await live_sessions_collection.find_one({"_id": s_oid})
    if s is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Live session not found.",
        )
    if s["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own sessions.",
        )
    await live_sessions_collection.delete_one({"_id": s_oid})
    return None
