"""
Attendance engine — the ONE place that decides who attended what, and who is close to NG.

Per class (live session), per student, the status comes from (first match wins):
  1) the teacher's correction / accepted medical report (attendance_overrides)
  2) online class  → JaaS webhooks (minutes inside the class time)          [routers/attendance.py]
     in-person     → QR / code check-ins (attendance_checkins)
  3) nothing recorded

A class COUNTS only once it is over AND attendance was actually taken
(online: somebody joined through JaaS · in-person: the teacher opened the check-in
or marked someone by hand). A class the teacher forgot to record never punishes students.

Term rules (admin, services/term.py):
  total classes      = every class of the course this term
  allowed absences   = floor(total × max %)
  absences           = absent + partial + floor(lates / lates_per_absence)   (excused don't count)
  NG                 = absences > allowed
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from app.database import (
    attendance_checkins_collection,
    attendance_events_collection,
    attendance_overrides_collection,
    attendance_warnings_collection,
    enrollments_collection,
    live_sessions_collection,
    users_collection,
)
from app.services.term import allowed_absences, get_policy

LATE_AFTER_MINUTES = 10
PRESENT_PERCENT = 50
COUNTED_PRESENT = {"present", "late"}
COUNTED_ABSENT = {"absent", "partial"}


def utc(dt: Optional[datetime]) -> Optional[datetime]:
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def window(s: dict[str, Any]) -> tuple[datetime, datetime]:
    """Real class time: an early "End class" shortens it."""
    start = utc(s["start_time"])
    end = start + timedelta(minutes=s["duration_minutes"])
    if s.get("ended_at"):
        end = max(start, min(end, utc(s["ended_at"])))
    return start, end


def online_status(events: list[dict[str, Any]], start: datetime, end: datetime, now: datetime) -> dict[str, Any]:
    """One person's join/leave webhooks → minutes inside the class + status."""
    events = sorted(events, key=lambda e: utc(e["at"]))
    intervals, opened, joins = [], None, 0
    for e in events:
        at = utc(e["at"])
        if e["type"] == "join":
            joins += 1
            if opened is None:          # a 2nd tab doesn't count twice
                opened = at
        elif opened is not None:
            intervals.append((opened, at))
            opened = None
    if opened is not None:              # still inside, or the "left" event never came
        intervals.append((opened, min(now, end)))
    seconds = sum(max(0.0, (min(b, end) - max(a, start)).total_seconds()) for a, b in intervals)
    duration = (end - start).total_seconds()
    percent = int(round(100 * seconds / duration)) if duration else 0
    first = min((utc(e["at"]) for e in events if e["type"] == "join"), default=None)
    leaves = [utc(e["at"]) for e in events if e["type"] == "leave"]
    if first is None:
        st = "absent"
    elif percent < PRESENT_PERCENT:
        st = "partial"
    elif first > start + timedelta(minutes=LATE_AFTER_MINUTES):
        st = "late"
    else:
        st = "present"
    return {"minutes": int(round(seconds / 60)), "percent": min(percent, 100), "first_join": first,
            "last_leave": max(leaves) if leaves and opened is None else None, "joins": joins, "status": st}


def checkin_status(at: datetime, start: datetime) -> str:
    """In-person: scanning the classroom QR = present (no "late" from the clock).
    The teacher can still mark someone late by hand in the register."""
    return "present"


async def load_course(course_id: ObjectId, student_ids: Optional[list[ObjectId]] = None) -> dict[str, Any]:
    """Everything needed to judge attendance in one course, in a handful of queries."""
    sessions = await live_sessions_collection.find({"course_id": course_id}).sort("start_time", 1).to_list(None)
    sids = [s["_id"] for s in sessions]
    if student_ids is None:
        student_ids = [e["student_id"] for e in await enrollments_collection.find({"course_id": course_id}, {"student_id": 1}).to_list(None)]
    events: dict[tuple, list] = {}
    online_taken: set[ObjectId] = set()
    for e in await attendance_events_collection.find({"session_id": {"$in": sids}}).to_list(None):
        events.setdefault((e["session_id"], e["user_id"]), []).append(e)
        online_taken.add(e["session_id"])
    checkins = {(c["session_id"], c["student_id"]): c for c in await attendance_checkins_collection.find({"session_id": {"$in": sids}}).to_list(None)}
    overrides = {(o["session_id"], o["student_id"]): o for o in await attendance_overrides_collection.find({"session_id": {"$in": sids}}).to_list(None)}
    return {"sessions": sessions, "student_ids": student_ids, "events": events, "online_taken": online_taken,
            "checkins": checkins, "overrides": overrides, "overridden": {k[0] for k in overrides}}


def cell(data: dict[str, Any], s: dict[str, Any], student_id: ObjectId, now: datetime) -> dict[str, Any]:
    """The status of one student in one class, plus whether it counts yet."""
    start, end = window(s)
    over = now >= end
    o = data["overrides"].get((s["_id"], student_id))
    detail: dict[str, Any] = {}
    if s.get("mode", "online") == "in_person":
        c = data["checkins"].get((s["_id"], student_id))
        taken = bool((s.get("checkin") or {}).get("opened_at")) or s["_id"] in data["overridden"]
        auto = checkin_status(c["at"], start) if c else ("absent" if taken and (over or (s.get("checkin") or {}).get("closed_at")) else None)
        if c:
            detail["first_join"] = utc(c["at"])
    else:
        taken = s["_id"] in data["online_taken"] or s["_id"] in data["overridden"]
        ev = data["events"].get((s["_id"], student_id), [])
        auto = None
        if taken and (ev or over):
            r = online_status(ev, start, end, now)
            auto = r["status"]
            detail = {k: r[k] for k in ("minutes", "percent", "first_join", "joins")}
    status = o["status"] if o else auto
    if status is None:
        status = "upcoming" if now < start else ("live" if not over else "not_recorded")
    counts = over and (o is not None or (taken and auto is not None))
    return {"status": status, "auto": auto, "counts": counts, "overridden": bool(o),
            "note": (o or {}).get("note"), **detail}


def summarize(cells: list[dict[str, Any]], total: int, policy) -> dict[str, Any]:
    st = [c["status"] for c in cells if c["counts"]]
    lates = st.count("late")
    absent = sum(1 for x in st if x in COUNTED_ABSENT)
    absences = absent + lates // policy.lates_per_absence
    allowed = allowed_absences(total, policy)
    remaining = allowed - absences
    if absences > allowed:
        state = "ng"
    elif absences > 0 and policy.warn_when_remaining and remaining <= max(policy.warn_when_remaining):
        state = "warning"   # (with few allowed absences, "3 left" at zero absences would be noise)
    else:
        state = "ok"
    return {
        "total_classes": total, "held": len(st),
        "present": st.count("present"), "late": lates, "absent": absent, "excused": st.count("excused"),
        "absences": absences, "allowed": allowed, "remaining": max(remaining, 0) if state != "ng" else 0,
        "absence_percent": round(100 * absences / total, 1) if total else 0.0,
        "state": state,
        "late_hint": (f"{lates % policy.lates_per_absence} of {policy.lates_per_absence} lates toward the next absence"
                      if lates % policy.lates_per_absence else None),
    }


async def course_attendance(course_id: ObjectId, student_ids: Optional[list[ObjectId]] = None,
                            now: Optional[datetime] = None) -> dict[str, Any]:
    """{sessions, students: {sid: {"cells": {session_id: cell}, "summary": {...}}}, policy}"""
    now = now or datetime.now(timezone.utc)
    policy = await get_policy()
    data = await load_course(course_id, student_ids)
    total = len(data["sessions"])
    out = {}
    for sid in data["student_ids"]:
        cells = {s["_id"]: cell(data, s, sid, now) for s in data["sessions"]}
        out[sid] = {"cells": cells, "summary": summarize(list(cells.values()), total, policy)}
    return {"sessions": data["sessions"], "students": out, "policy": policy}


async def ng_students(course_id: ObjectId) -> set[ObjectId]:
    """Students who exceeded the absence limit → their final grade is NG."""
    data = await course_attendance(course_id)
    return {sid for sid, v in data["students"].items() if v["summary"]["state"] == "ng"}


# ------------------------------------------------------------------ warnings

async def check_warnings(course: dict[str, Any], student_ids: Optional[list[ObjectId]] = None) -> int:
    """
    Send each warning ONCE per student and course:
      remaining_N  "You can miss only N more classes"   (N from the admin's list, e.g. 3 and 1)
      ng           "You exceeded the absence limit — NG" (the teacher is told too)
    A unique index on (course, student, level) makes it impossible to send twice.
    """
    from app.services.email import app_link, queue_many, render   # late import (email ↔ settings)
    from app.services.notifications import notify_user

    data = await course_attendance(course["_id"], student_ids)
    policy = data["policy"]
    sent = 0
    people = {u["_id"]: u for u in await users_collection.find(
        {"_id": {"$in": list(data["students"].keys()) + [course["instructor_id"]]}}, {"name": 1, "email": 1}).to_list(None)}
    link = f"/attendance/{course['_id']}"
    for sid, v in data["students"].items():
        s = v["summary"]
        levels = []
        if s["state"] == "ng":
            levels.append(("ng", None))
        elif s["absences"] > 0:
            for n in sorted(policy.warn_when_remaining):   # most urgent first: "1 left" beats "3 left"
                if s["remaining"] <= n:
                    levels.append((f"remaining_{n}", n))
                    break
        for level, n in levels:
            try:
                await attendance_warnings_collection.insert_one({
                    "course_id": course["_id"], "student_id": sid, "level": level, "at": datetime.now(timezone.utc)})
            except DuplicateKeyError:
                continue
            sent += 1
            student = people.get(sid, {})
            if level == "ng":
                msg = f"You exceeded the absence limit in {course['title']} ({s['absences']} absences, {s['allowed']} allowed) — your grade will be NG."
                title = "Absence limit exceeded — NG"
            else:
                msg = (f"Attendance warning — {course['title']}: you can miss only {s['remaining']} more class"
                       f"{'' if s['remaining'] == 1 else 'es'}. One more than that means NG.")
                title = "Attendance warning"
            await notify_user(sid, "attendance", msg, course_id=course["_id"], link=link)
            paras = [msg,
                     f"So far: {s['absences']} absence{'s' if s['absences'] != 1 else ''} counted out of {s['allowed']} allowed "
                     f"({policy.max_absence_percent}% of {s['total_classes']} classes). Every {policy.lates_per_absence} lates count as one absence.",
                     "If you were ill, upload your medical report for that class on the attendance page."]
            html_body, text = render(title, paras, button=("Open my attendance", app_link(link)))
            await queue_many([student.get("email")], f"{course['title']}: {title}", html_body, text, kind="attendance")
            if level == "ng":
                await notify_user(course["instructor_id"], "attendance",
                                  f"{student.get('name', 'A student')} exceeded the absence limit in {course['title']} (NG).",
                                  course_id=course["_id"], link=f"/attendance/{course['_id']}")
    return sent


async def process_finished_classes() -> int:
    """Worker job: when a class is over, check the warnings of its course (once per class)."""
    from app.database import courses_collection
    now = datetime.now(timezone.utc)
    done = 0
    cands = await live_sessions_collection.find(
        {"attendance_checked": {"$ne": True}, "start_time": {"$lte": now}}).to_list(500)
    seen: set[ObjectId] = set()
    for s in cands:
        if window(s)[1] > now:
            continue
        r = await live_sessions_collection.update_one({"_id": s["_id"], "attendance_checked": {"$ne": True}},
                                                      {"$set": {"attendance_checked": True}})
        if r.modified_count and s["course_id"] not in seen:
            seen.add(s["course_id"])
            course = await courses_collection.find_one({"_id": s["course_id"]})
            if course:
                done += await check_warnings(course)
    return done
