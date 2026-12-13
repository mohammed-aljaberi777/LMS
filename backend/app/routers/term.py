"""
Term settings + course timetables.

GET  /attendance/policy          -> everyone: the term + absence rules (students see them too)
PUT  /admin/attendance/policy    -> admin: change them (e.g. 30 % → 25 %)
GET  /courses/{id}/schedule      -> the weekly timetable + totals
PUT  /courses/{id}/schedule      -> teacher: save the timetable → every class of the term is created
                                    (midterm and final weeks are skipped). Saving again replaces the
                                    FUTURE classes that came from the timetable; past ones are kept.
"""

from datetime import datetime, timezone
from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status

from app.core.dependencies import get_current_user, require_admin, require_instructor
from app.database import attendance_events_collection, courses_collection, live_sessions_collection
from app.models.term import DAY_NAMES, AttendancePolicy, AttendancePolicyOut, CourseSchedule, ScheduleOut, ScheduleSlot
from app.services.meetings import generate_meeting
from app.services.notifications import notify_course_students
from app.services.reminders import already_passed
from app.services.term import allowed_absences, get_policy, occurrences, save_policy, teaching_weeks, term_end

router = APIRouter(tags=["term"])


def _policy_out(p: AttendancePolicy) -> AttendancePolicyOut:
    return AttendancePolicyOut(**p.model_dump(), teaching_weeks=teaching_weeks(p), term_end=term_end(p))


@router.get("/attendance/policy", response_model=AttendancePolicyOut, summary="Term dates and absence rules")
async def read_policy(_u: Annotated[dict[str, Any], Depends(get_current_user)]) -> AttendancePolicyOut:
    return _policy_out(await get_policy())


@router.put("/admin/attendance/policy", response_model=AttendancePolicyOut, summary="Admin: term dates and absence rules")
async def update_policy(payload: AttendancePolicy, _a: Annotated[dict[str, Any], Depends(require_admin)]) -> AttendancePolicyOut:
    await save_policy(payload)
    return _policy_out(payload)


async def _course(course_id: str) -> dict[str, Any]:
    try:
        oid = ObjectId(course_id)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid course id.")
    c = await courses_collection.find_one({"_id": oid})
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return c


def _schedule_out(course: dict[str, Any], p: AttendancePolicy, **extra: Any) -> ScheduleOut:
    slots = [ScheduleSlot(**s) for s in course.get("schedule", [])]
    total = len(slots) * len(teaching_weeks(p))
    return ScheduleOut(slots=slots, reminders=course.get("schedule_reminders", [10]), term_name=p.term_name, term_ready=bool(p.term_start),
                       total_classes=total, allowed_absences=allowed_absences(total, p), **extra)


@router.get("/courses/{course_id}/schedule", response_model=ScheduleOut, summary="The weekly timetable of a course")
async def read_schedule(course_id: str, _u: Annotated[dict[str, Any], Depends(get_current_user)]) -> ScheduleOut:
    return _schedule_out(await _course(course_id), await get_policy())


@router.put("/courses/{course_id}/schedule", response_model=ScheduleOut, summary="Teacher: save the timetable and create the term's classes")
async def save_schedule(course_id: str, payload: CourseSchedule,
                        user: Annotated[dict[str, Any], Depends(require_instructor)]) -> ScheduleOut:
    course = await _course(course_id)
    if course["instructor_id"] != user["_id"] and user["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the teacher of this course can change its timetable.")
    if course.get("archived_at"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This course is archived — it's read-only now.")
    p = await get_policy()
    slots = [s.model_dump() for s in payload.slots]
    now = datetime.now(timezone.utc)

    # 1) Replace the FUTURE classes that came from the old timetable (past ones are history).
    old = await live_sessions_collection.find(
        {"course_id": course["_id"], "from_schedule": True, "customized": {"$ne": True}, "start_time": {"$gt": now}},
        {"_id": 1}).to_list(None)
    old_ids = [o["_id"] for o in old]
    used = set(await attendance_events_collection.distinct("session_id", {"session_id": {"$in": old_ids}}))
    removable = [i for i in old_ids if i not in used]
    if removable:
        await live_sessions_collection.delete_many({"_id": {"$in": removable}})
    await courses_collection.update_one({"_id": course["_id"]},
                                        {"$set": {"schedule": slots, "schedule_reminders": payload.reminders}})
    course["schedule"], course["schedule_reminders"] = slots, payload.reminders

    if not p.term_start:
        return _schedule_out(course, p, removed=len(removable),
                             message="Timetable saved. Classes will be created once the admin sets the term start date.")

    # 2) Create every upcoming class of the term.
    kept = {(k["week"], k.get("slot_index")) for k in await live_sessions_collection.find(
        {"course_id": course["_id"], "from_schedule": True, "customized": True, "start_time": {"$gt": now}},
        {"week": 1, "slot_index": 1}).to_list(None)}
    docs = []
    for week, i, start in occurrences(slots, p):
        if start <= now or (week, i) in kept:   # a class the teacher changed by hand stays as it is
            continue
        s = slots[i]
        title = f"{DAY_NAMES[s['day']]} class · Week {week}"
        online = s["mode"] == "online"
        url, provider = generate_meeting(course["title"], title) if online else (None, None)
        reminders = list(payload.reminders)   # the teacher's choice for timetable classes
        docs.append({
            "course_id": course["_id"], "instructor_id": course["instructor_id"],
            "title": title, "description": None, "start_time": start, "duration_minutes": s["duration_minutes"],
            "mode": s["mode"], "link_mode": "auto" if online else "custom",
            "meeting_url": url, "meeting_provider": provider, "location": s.get("location"),
            "reminders": reminders, "reminders_sent": already_passed(start, reminders),
            "from_schedule": True, "week": week, "slot_index": i, "created_at": now,
        })
    if docs:
        await live_sessions_collection.insert_many(docs)
        lines = ", ".join(f"{DAY_NAMES[s['day']]} {s['start']} ({'online' if s['mode'] == 'online' else s['location']})" for s in slots)
        await notify_course_students(course["_id"], "new_lecture", f"Timetable for {course['title']}: {lines}.")
    return _schedule_out(course, p, created=len(docs), removed=len(removable),
                         message=f"{len(docs)} classes created for {p.term_name} (midterm and final weeks skipped).")
