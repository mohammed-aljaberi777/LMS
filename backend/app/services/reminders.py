"""
Class-session reminders (run by the background worker every 30 seconds).

Each session stores:
  reminders       -> offsets chosen by the teacher, e.g. [1440, 180, 10] minutes
  reminders_sent  -> offsets already handled

When reminders become due they are CLAIMED atomically (all due offsets are
added to reminders_sent in one step, only if none was there yet), so a reminder
is never sent twice — even if two workers run at once — and if several become
due together (server was off) people get ONE message, not several. Offsets whose time had already passed when the session
was scheduled (e.g. "1 day before" for a class created 2 hours ahead) are marked
as handled up front, so nobody gets a confusing late reminder.

Every reminder = in-app notification + email, to the students and the teacher.
The meeting link is never put in emails (it's revealed in the LMS 10 minutes
before the start); the email links to the course instead.
"""

from datetime import datetime, timedelta, timezone
from typing import Any

from app.database import courses_collection, enrollments_collection, live_sessions_collection, users_collection
from app.services.email import app_link, queue_many, render
from app.services.notifications import notify_user

LABEL = {1440: "tomorrow", 180: "in 3 hours", 10: "in 10 minutes"}


def _utc(dt):
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def already_passed(start: datetime, offsets: list[int], now: datetime | None = None) -> list[int]:
    """Offsets whose send time is already in the past (handled up front)."""
    now = now or datetime.now(timezone.utc)
    return [o for o in offsets if _utc(start) - timedelta(minutes=o) <= now]


def _when(start: datetime, now: datetime) -> str:
    mins = max(1, round((start - now).total_seconds() / 60))
    if mins >= 60 * 20:
        return "tomorrow"
    if mins >= 60:
        h = round(mins / 60)
        return f"in {h} hour{'s' if h > 1 else ''}"
    return f"in {mins} minute{'s' if mins > 1 else ''}"


async def _audience(session: dict[str, Any]) -> list[dict[str, Any]]:
    ids = [e["student_id"] for e in await enrollments_collection.find({"course_id": session["course_id"]}, {"student_id": 1}).to_list(None)]
    ids.append(session["instructor_id"])
    return await users_collection.find({"_id": {"$in": ids}}, {"name": 1, "email": 1}).to_list(None)


async def broadcast(session: dict[str, Any], course: dict[str, Any], kind: str, title: str, lines: list[str]) -> None:
    """In-app notification + one email per person (students + teacher)."""
    people = await _audience(session)
    link = f"/courses/{course['_id']}"
    for p in people:
        await notify_user(p["_id"], kind, f"{title} — {course['title']}", course_id=course["_id"], link=link)
    html_body, text = render(title, lines, button=("Open the course", app_link(link)),
                             footer=f"You receive this because you're part of {course['title']}.")
    await queue_many([p.get("email") for p in people], f"{course['title']}: {title}", html_body, text,
                     kind=kind, meta={"session_id": str(session["_id"])})


def _details(session: dict[str, Any]) -> list[str]:
    start = _utc(session["start_time"])
    when = start.strftime("%A %d %B, %H:%M UTC")
    if session.get("mode") == "in_person":
        where = f"Location: {session.get('location')}"
    else:
        where = "Online — the Join button appears in the course 10 minutes before the start."
    return [f"{session['title']}", f"Starts: {when} ({session['duration_minutes']} minutes)", where]


async def send_due_reminders() -> int:
    now = datetime.now(timezone.utc)
    horizon = now + timedelta(minutes=max(1440, 0) + 5)
    sent = 0
    sessions = await live_sessions_collection.find(
        {"start_time": {"$gt": now, "$lte": horizon}, "reminders.0": {"$exists": True}}
    ).to_list(None)
    for s in sessions:
        start = _utc(s["start_time"])
        done = s.get("reminders_sent", [])
        due = [o for o in s.get("reminders", []) if o not in done and start - timedelta(minutes=o) <= now]
        if not due:
            continue
        # Claim ALL due offsets in one atomic step: succeeds only if none of them was taken.
        # If several are due at once (e.g. the server was off), people get ONE message, not three.
        claimed = await live_sessions_collection.update_one(
            {"_id": s["_id"], "reminders_sent": {"$nin": due}},
            {"$addToSet": {"reminders_sent": {"$each": due}}},
        )
        if claimed.modified_count == 0:
            continue  # another worker already sent it
        course = await courses_collection.find_one({"_id": s["course_id"]}, {"title": 1})
        if course is None:
            continue
        await broadcast(s, course, "session_reminder", f"Class {_when(start, now)}: {s['title']}", _details(s))
        sent += 1
    return sent
