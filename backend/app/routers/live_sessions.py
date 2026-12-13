"""
Live session endpoints.

POST   /courses/{course_id}/live-sessions    -> schedule a session (owning instructor)
GET    /courses/{course_id}/live-sessions    -> list (enrolled + instructor + admin)
GET    /live-sessions/{id}                   -> single session
PATCH  /live-sessions/{id}                   -> update (owning instructor)
POST   /live-sessions/{id}/new-link          -> generate a fresh meeting link (owning instructor)
DELETE /live-sessions/{id}                   -> delete (owning instructor)

Sessions are online (auto-generated Jitsi link, or the teacher's own link)
or in person (a location). No video processing happens here.

Link privacy: students receive the meeting link ONLY from 10 minutes before the
start until the end. Before that the API sends no link at all, so the teacher
(who always has it) can join first and become the host.
"""

from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Optional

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
    JoinInfo,
    LiveSessionCreate,
    LiveSessionResponse,
    LiveSessionUpdate,
    detect_provider,
)
from app.config import settings
from app.services.meetings import generate_meeting, jaas_enabled, jaas_room, make_jaas_token
from app.services.reminders import already_passed, broadcast
from app.services.term import campus_tz, get_policy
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


JOIN_EARLY_MINUTES = 10


def _ended_at(s: dict[str, Any]) -> Optional[datetime]:
    e = s.get("ended_at")
    return e.replace(tzinfo=timezone.utc) if e is not None and e.tzinfo is None else e


def _can_see_link(s: dict[str, Any], user: dict[str, Any], start: datetime) -> bool:
    """The teacher and the admin always; students only inside the join window
    — and never after the teacher ended the class."""
    if user["role"] == "admin" or s["instructor_id"] == user["_id"]:
        return True
    if _ended_at(s):
        return False
    now = datetime.now(timezone.utc)
    end = start + timedelta(minutes=s["duration_minutes"])
    return start - timedelta(minutes=JOIN_EARLY_MINUTES) <= now < end


def _session_to_response(s: dict[str, Any], user: dict[str, Any]) -> LiveSessionResponse:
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
        mode=s.get("mode", "online"),
        link_mode=s.get("link_mode", "custom"),
        meeting_url=s.get("meeting_url") if _can_see_link(s, user, start_time) else None,
        link_hidden=bool(s.get("meeting_url")) and not _can_see_link(s, user, start_time),
        meeting_provider=s.get("meeting_provider"),
        location=s.get("location"),
        reminders=s.get("reminders", []),
        ended_at=_ended_at(s),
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

    if payload.mode == "in_person":
        meeting_url, provider = None, None
    elif payload.link_mode == "auto":
        meeting_url, provider = generate_meeting(course["title"], payload.title)
    else:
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
        "mode": payload.mode,
        "link_mode": payload.link_mode if payload.mode == "online" else "custom",
        "meeting_url": meeting_url,
        "meeting_provider": provider,
        "location": payload.location,
        "reminders": payload.reminders,
        # reminders whose time is already past (e.g. "1 day before" for a class tomorrow morning)
        "reminders_sent": already_passed(start, payload.reminders),
        "created_at": datetime.now(timezone.utc),
    }
    result = await live_sessions_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Notify every enrolled student.
    where = f" · {payload.location}" if payload.mode == "in_person" else " · online"
    await notify_course_students(
        course_oid,
        "new_lecture",
        f"New {'class' if payload.mode == 'in_person' else 'live lecture'} scheduled: "
        f"{payload.title.strip()} — {_format_human_time(start)}{where}",
    )

    return _session_to_response(doc, instructor)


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
    return [_session_to_response(s, current_user) for s in docs]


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
    return _session_to_response(s, current_user)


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
    if payload.reminders is not None:
        update["reminders"] = payload.reminders
    # ---- where the class happens ----
    old_mode, old_location = s.get("mode", "online"), s.get("location")
    mode = payload.mode or s.get("mode", "online")
    link_mode = payload.link_mode or s.get("link_mode", "custom")
    if mode == "in_person":
        location = (payload.location if payload.location is not None else s.get("location")) or ""
        location = " ".join(location.split())
        if not location:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add the location (building / room) for an in-person session.")
        update.update({"mode": "in_person", "location": location, "meeting_url": None, "meeting_provider": None})
    elif link_mode == "custom":
        new_url = str(payload.meeting_url) if payload.meeting_url is not None else (
            s.get("meeting_url") if s.get("link_mode", "custom") == "custom" and s.get("mode", "online") == "online" else None)
        if not new_url:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Paste your meeting link, or let the system generate one.")
        update.update({"mode": "online", "link_mode": "custom", "location": None,
                       "meeting_url": new_url, "meeting_provider": detect_provider(new_url)})
    else:  # online + auto: keep the generated room, or create one when switching to auto
        keep = s.get("mode", "online") == "online" and s.get("link_mode") == "auto" and s.get("meeting_url")
        if not keep:
            course = await courses_collection.find_one({"_id": s["course_id"]}, {"title": 1})
            update["meeting_url"], update["meeting_provider"] = generate_meeting(
                (course or {}).get("title", ""), update.get("title", s["title"]))
        update.update({"mode": "online", "link_mode": "auto", "location": None})

    old_start = s["start_time"].replace(tzinfo=timezone.utc) if s["start_time"].tzinfo is None else s["start_time"]
    new_start = update.get("start_time", old_start)
    moved = "start_time" in update and new_start != old_start
    went_online = update.get("mode") == "online" and old_mode != "online"
    went_in_person = update.get("mode") == "in_person" and old_mode != "in_person"
    room_changed = update.get("mode") == "in_person" and old_mode == "in_person" and update.get("location") != old_location
    # A class that suddenly becomes online gets the FULL reminders (1 day, 3 h, 10 min) unless the
    # teacher picked others; reminders whose time has already passed are skipped below.
    if went_online and payload.reminders is None:
        update["reminders"] = [1440, 180, 10]
    if s.get("from_schedule"):
        update["customized"] = True  # saving the weekly timetable again must NOT undo this change
    if moved or "reminders" in update:
        # recompute which reminders are still ahead
        update["reminders_sent"] = already_passed(new_start, update.get("reminders", s.get("reminders", [])))

    if update:
        await live_sessions_collection.update_one(
            {"_id": s_oid}, {"$set": update}
        )
        s.update(update)
    if moved or went_online or went_in_person or room_changed:
        course = await courses_collection.find_one({"_id": s["course_id"]}, {"title": 1})
        if course:
            p = await get_policy()
            local = new_start.astimezone(campus_tz(p))
            when = f"{local:%A %d %B, %H:%M} ({s['duration_minutes']} minutes)"
            lines = [f"When: {when}" + (" — new time" if moved else "")]
            if went_online:
                title = f"Class moved ONLINE: {s['title']}"
                lines.append("Don't go to the classroom. Join from the course page — the Join button opens 10 minutes before the start.")
            elif went_in_person or room_changed:
                title = f"Class {'moved to the classroom' if went_in_person else 'room changed'}: {s['title']}"
                lines.append(f"Where: {s['location']}")
            else:
                title = f"Class rescheduled: {s['title']}"
            await broadcast(s, course, "session_changed", title, lines)
    return _session_to_response(s, instructor)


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
    start = s["start_time"].replace(tzinfo=timezone.utc) if s["start_time"].tzinfo is None else s["start_time"]
    if start > datetime.now(timezone.utc):  # only tell people about classes that hadn't happened yet
        course = await courses_collection.find_one({"_id": s["course_id"]}, {"title": 1})
        if course:
            await broadcast(s, course, "session_changed", f"Class cancelled: {s['title']}",
                            [f"The class planned for {start.strftime('%A %d %B, %H:%M UTC')} has been cancelled."])
    return None



@router.post(
    "/live-sessions/{session_id}/new-link",
    response_model=LiveSessionResponse,
    summary="Generate a fresh meeting link (e.g. the old one was shared outside the class)",
)
async def regenerate_link(
    session_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> LiveSessionResponse:
    s_oid = _parse_object_id(session_id, "session id")
    s = await live_sessions_collection.find_one({"_id": s_oid})
    if s is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Live session not found.")
    if s["instructor_id"] != instructor["_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only edit your own sessions.")
    if s.get("mode", "online") != "online" or s.get("link_mode") != "auto":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Only sessions with an automatically generated link can get a new one.")
    course = await courses_collection.find_one({"_id": s["course_id"]}, {"title": 1})
    url, provider = generate_meeting((course or {}).get("title", ""), s["title"])
    await live_sessions_collection.update_one({"_id": s_oid}, {"$set": {"meeting_url": url, "meeting_provider": provider}})
    s["meeting_url"], s["meeting_provider"] = url, provider
    return _session_to_response(s, instructor)


@router.get(
    "/live-sessions/{session_id}/join",
    response_model=JoinInfo,
    summary="Join a class: a personal JaaS ticket (embedded meeting) or the external link",
)
async def join_live_session(
    session_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> JoinInfo:
    """
    Same rules as the link itself: teacher/admin any time, enrolled students
    from 10 minutes before the start until the end.
    For JaaS rooms the server signs a JWT for THIS user only:
      - their real name (they can't pretend to be someone else)
      - moderator = the course teacher, never a student
      - valid for this room only, and only until the class ends (+15 min)
    """
    s_oid = _parse_object_id(session_id, "session id")
    s = await live_sessions_collection.find_one({"_id": s_oid})
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Live session not found.")
    if not await _user_can_view_course(s["course_id"], current_user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You must be enrolled in this course to join.")
    if s.get("mode", "online") != "online" or not s.get("meeting_url"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This class has no online meeting.")
    start = s["start_time"].replace(tzinfo=timezone.utc) if s["start_time"].tzinfo is None else s["start_time"]
    end = start + timedelta(minutes=s["duration_minutes"])
    if _ended_at(s):
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "You ended this class — reopen it first." if s["instructor_id"] == current_user["_id"]
                            else "The teacher has ended this class.")
    if not _can_see_link(s, current_user, start):
        now = datetime.now(timezone.utc)
        msg = ("This class has ended." if now >= end else
               f"You can join from {JOIN_EARLY_MINUTES} minutes before the start.")
        raise HTTPException(status.HTTP_403_FORBIDDEN, msg)

    base = {"url": s["meeting_url"], "title": s["title"], "course_id": str(s["course_id"]), "ends_at": end}
    room = jaas_room(s["meeting_url"]) if s.get("meeting_provider") == "jaas" else None
    if room is None or not jaas_enabled():
        return JoinInfo(kind="external", **base)

    is_teacher = current_user["role"] == "admin" or s["instructor_id"] == current_user["_id"]
    # Students: valid until the class ends (+15 min). The teacher may open the room
    # early to prepare, so their ticket lasts at least 1 hour from now.
    expires = end.timestamp() + 15 * 60
    if is_teacher:
        expires = max(expires, datetime.now(timezone.utc).timestamp() + 3600)
    token = make_jaas_token(user=current_user, room=room, moderator=is_teacher, expires_at=expires)
    return JoinInfo(kind="jaas", domain=settings.JAAS_DOMAIN, app_id=settings.JAAS_APP_ID,
                    room=f"{settings.JAAS_APP_ID}/{room}", jwt=token, is_moderator=is_teacher, **base)


async def _own_online_session(session_id: str, user: dict[str, Any]) -> dict[str, Any]:
    s = await live_sessions_collection.find_one({"_id": _parse_object_id(session_id, "session id")})
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Live session not found.")
    if user["role"] != "admin" and s["instructor_id"] != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the teacher of this class can do that.")
    if s.get("mode", "online") != "online":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is an in-person class.")
    return s


@router.post("/live-sessions/{session_id}/end", response_model=LiveSessionResponse,
             summary="Teacher: end the class for everyone (students can't join any more)")
async def end_live_session(session_id: str, instructor: Annotated[dict[str, Any], Depends(require_instructor)]) -> LiveSessionResponse:
    """
    Locks the class on the SERVER: from now on /join refuses everyone, so no new
    ticket is issued (the meeting itself is closed by the teacher's browser with
    Jitsi's 'endConference'). Attendance uses this real end time.
    """
    s = await _own_online_session(session_id, instructor)
    now = datetime.now(timezone.utc)
    start = s["start_time"].replace(tzinfo=timezone.utc) if s["start_time"].tzinfo is None else s["start_time"]
    if now < start:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The class hasn't started yet — reschedule or delete it instead.")
    if now >= start + timedelta(minutes=s["duration_minutes"]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This class has already finished.")
    # set only once (two clicks / two tabs → the first time wins)
    await live_sessions_collection.update_one({"_id": s["_id"], "ended_at": None},
                                              {"$set": {"ended_at": now, "ended_by": instructor["_id"]}})
    s = await live_sessions_collection.find_one({"_id": s["_id"]})
    return _session_to_response(s, instructor)


@router.post("/live-sessions/{session_id}/reopen", response_model=LiveSessionResponse,
             summary="Teacher: reopen a class ended by mistake (before its planned end)")
async def reopen_live_session(session_id: str, instructor: Annotated[dict[str, Any], Depends(require_instructor)]) -> LiveSessionResponse:
    s = await _own_online_session(session_id, instructor)
    start = s["start_time"].replace(tzinfo=timezone.utc) if s["start_time"].tzinfo is None else s["start_time"]
    if datetime.now(timezone.utc) >= start + timedelta(minutes=s["duration_minutes"]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The planned time is over — schedule a new class instead.")
    await live_sessions_collection.update_one({"_id": s["_id"]}, {"$set": {"ended_at": None, "ended_by": None}})
    s["ended_at"] = None
    return _session_to_response(s, instructor)
