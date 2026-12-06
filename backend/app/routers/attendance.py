"""
Automatic attendance for online classes (JaaS webhooks).

  POST /webhooks/jaas                          <- 8x8 tells us "X joined / left room Y"
  GET  /live-sessions/{id}/attendance          -> teacher: the report
  PUT  /live-sessions/{id}/attendance/{sid}    -> teacher: correct one student

How we can trust it:
  - Every webhook is SIGNED by 8x8 (header X-Jaas-Signature, HMAC-SHA256 with the
    endpoint's secret). We recompute the signature over the exact raw body and
    compare in constant time; old timestamps are refused (replay protection).
    No valid signature → 401, nothing is stored. So nobody can POST fake attendance.
  - The person is identified by `data.id`, which is the user id WE put inside the
    signed JWT — not the display name, which could be changed.
  - 8x8 may send the same event twice → the idempotency key is a unique index.

Rules (simple, shown in the UI):
  present  attended >= 50 % of the class and joined at most 10 min after the start
  late     attended >= 50 % but joined more than 10 min after the start
  partial  attended something, but < 50 %
  absent   never joined
Only minutes INSIDE the class time count (waiting early doesn't add minutes).
"""

import base64
import hashlib
import hmac
import json
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.core.dependencies import require_instructor
from app.database import (
    attendance_events_collection,
    attendance_overrides_collection,
    enrollments_collection,
    live_sessions_collection,
    users_collection,
)
from app.models.attendance import AttendanceOverride, AttendanceReport, AttendanceRow

router = APIRouter(tags=["attendance"])

PRESENT_PERCENT = 50
LATE_AFTER_MINUTES = 10
SIGNATURE_TOLERANCE_SECONDS = 5 * 60
TRACKED_EVENTS = {"PARTICIPANT_JOINED", "PARTICIPANT_LEFT"}


# ============================================================
# Webhook
# ============================================================

def verify_signature(header: Optional[str], raw_body: bytes, secret: str, now: Optional[float] = None) -> bool:
    """JaaS scheme: header 't=<unix>,v1=<base64 hmac>' ; signed text = '<t>.<raw body>'."""
    if not header or not secret:
        return False
    parts: dict[str, list[str]] = {}
    for item in header.split(","):
        k, _, v = item.strip().partition("=")
        parts.setdefault(k, []).append(v)
    try:
        ts = int(parts.get("t", [""])[0])
    except ValueError:
        return False
    if abs((now or time.time()) - ts) > SIGNATURE_TOLERANCE_SECONDS:
        return False  # too old (or from the future) → could be a replayed request
    signed = f"{ts}.".encode() + raw_body
    expected = base64.b64encode(hmac.new(secret.encode(), signed, hashlib.sha256).digest()).decode()
    return any(hmac.compare_digest(expected, sig) for sig in parts.get("v1", []))  # only v1, constant time


async def _session_for_fqn(fqn: str) -> Optional[dict[str, Any]]:
    """'<app-id>/<room>' -> our live session (room names are case-insensitive in Jitsi)."""
    url = f"https://{settings.JAAS_DOMAIN}/{fqn}"
    return await live_sessions_collection.find_one(
        {"meeting_provider": "jaas", "meeting_url": {"$regex": f"^{re.escape(url)}$", "$options": "i"}}
    )


@router.post("/webhooks/jaas", status_code=status.HTTP_200_OK, include_in_schema=False)
async def jaas_webhook(request: Request) -> dict[str, str]:
    raw = await request.body()
    if not verify_signature(request.headers.get("X-Jaas-Signature"), raw, settings.JAAS_WEBHOOK_SECRET):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Bad signature.")
    try:
        event = json.loads(raw)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid JSON.")

    kind = event.get("eventType")
    data = event.get("data") or {}
    if kind not in TRACKED_EVENTS or data.get("isBreakout") is True:
        return {"status": "ignored"}  # always 200, otherwise 8x8 keeps retrying
    session = await _session_for_fqn(event.get("fqn") or "")
    try:
        user_id = ObjectId(str(data.get("id")))
    except (InvalidId, TypeError):
        user_id = None
    if session is None or user_id is None:
        return {"status": "ignored"}

    try:
        await attendance_events_collection.insert_one({
            "idempotency_key": event.get("idempotencyKey") or f"{kind}:{event.get('sessionId')}:{data.get('participantId')}:{event.get('timestamp')}",
            "session_id": session["_id"],
            "user_id": user_id,
            "type": "join" if kind == "PARTICIPANT_JOINED" else "leave",
            "at": datetime.fromtimestamp(int(event.get("timestamp", 0)) / 1000, tz=timezone.utc),
            "name": data.get("name"),
            "moderator": str(data.get("moderator")).lower() == "true",
            "reason": data.get("disconnectReason"),
            "received_at": datetime.now(timezone.utc),
        })
    except DuplicateKeyError:
        return {"status": "duplicate"}
    return {"status": "ok"}


# ============================================================
# Report
# ============================================================

def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def compute_attendance(events: list[dict[str, Any]], start: datetime, end: datetime, now: datetime) -> dict[str, Any]:
    """One person's join/leave events (any order) -> minutes inside the class, first join, status."""
    events = sorted(events, key=lambda e: _utc(e["at"]))
    intervals, opened, joins = [], None, 0
    for e in events:
        at = _utc(e["at"])
        if e["type"] == "join":
            joins += 1
            if opened is None:          # a 2nd tab joining doesn't double count
                opened = at
        elif opened is not None:
            intervals.append((opened, at))
            opened = None
    if opened is not None:              # still inside (or the "left" event never came)
        intervals.append((opened, min(now, end)))
    seconds = 0.0
    for a, b in intervals:              # only the part inside the class time counts
        a, b = max(a, start), min(b, end)
        if b > a:
            seconds += (b - a).total_seconds()
    duration = (end - start).total_seconds()
    minutes = int(round(seconds / 60))
    percent = int(round(100 * seconds / duration)) if duration else 0
    first = min((_utc(e["at"]) for e in events if e["type"] == "join"), default=None)
    leaves = [_utc(e["at"]) for e in events if e["type"] == "leave"]
    if first is None:
        st = "absent"
    elif percent < PRESENT_PERCENT:
        st = "partial"
    elif first > start + timedelta(minutes=LATE_AFTER_MINUTES):
        st = "late"
    else:
        st = "present"
    return {"minutes": minutes, "percent": min(percent, 100), "first_join": first,
            "last_leave": max(leaves) if leaves and opened is None else None, "joins": joins, "status": st}


async def _owned_session(session_id: str, user: dict[str, Any]) -> dict[str, Any]:
    try:
        sid = ObjectId(session_id)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid session id.")
    s = await live_sessions_collection.find_one({"_id": sid})
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Live session not found.")
    if user["role"] != "admin" and s["instructor_id"] != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the teacher of this class can see its attendance.")
    return s


@router.get("/live-sessions/{session_id}/attendance", response_model=AttendanceReport,
            summary="Teacher: attendance of an online class")
async def attendance_report(session_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> AttendanceReport:
    s = await _owned_session(session_id, user)
    start = _utc(s["start_time"])
    end = start + timedelta(minutes=s["duration_minutes"])
    now = datetime.now(timezone.utc)

    student_ids = [e["student_id"] for e in await enrollments_collection.find({"course_id": s["course_id"]}, {"student_id": 1}).to_list(None)]
    students = await users_collection.find({"_id": {"$in": student_ids}}, {"name": 1, "email": 1}).to_list(None)
    events = await attendance_events_collection.find({"session_id": s["_id"]}).to_list(None)
    overrides = {o["student_id"]: o for o in await attendance_overrides_collection.find({"session_id": s["_id"]}).to_list(None)}
    by_user: dict[ObjectId, list[dict[str, Any]]] = {}
    for e in events:
        by_user.setdefault(e["user_id"], []).append(e)

    rows: list[AttendanceRow] = []
    for st in sorted(students, key=lambda u: (u.get("name") or "").lower()):
        a = compute_attendance(by_user.get(st["_id"], []), start, end, now)
        o = overrides.get(st["_id"])
        rows.append(AttendanceRow(
            student_id=str(st["_id"]), name=st.get("name") or "", email=st.get("email") or "",
            status=o["status"] if o else a["status"], auto_status=a["status"],
            minutes=a["minutes"], percent=a["percent"], first_join=a["first_join"], last_leave=a["last_leave"],
            joins=a["joins"], overridden=bool(o), note=(o or {}).get("note"),
        ))
    teacher_joins = [_utc(e["at"]) for e in by_user.get(s["instructor_id"], []) if e["type"] == "join"]
    counts = {k: sum(1 for r in rows if r.status == k) for k in ("present", "late", "partial", "absent")}
    return AttendanceReport(
        session_id=str(s["_id"]), title=s["title"], start_time=start, duration_minutes=s["duration_minutes"],
        tracking=s.get("meeting_provider") == "jaas" and bool(settings.JAAS_WEBHOOK_SECRET),
        teacher_joined_at=min(teacher_joins) if teacher_joins else None,
        rules=(f"Present: at least {PRESENT_PERCENT}% of the class, joined by {LATE_AFTER_MINUTES} min after the start · "
               f"Late: at least {PRESENT_PERCENT}% but joined later · Partial: less than {PRESENT_PERCENT}% · Absent: never joined."),
        counts=counts, rows=rows,
    )


@router.put("/live-sessions/{session_id}/attendance/{student_id}", response_model=AttendanceReport,
            summary="Teacher: correct a student's attendance (or reset to automatic)")
async def override_attendance(session_id: str, student_id: str, payload: AttendanceOverride,
                              user: Annotated[dict[str, Any], Depends(require_instructor)]) -> AttendanceReport:
    s = await _owned_session(session_id, user)
    try:
        stid = ObjectId(student_id)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid student id.")
    if not await enrollments_collection.find_one({"course_id": s["course_id"], "student_id": stid}):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That student is not enrolled in this course.")
    if payload.status is None:
        await attendance_overrides_collection.delete_one({"session_id": s["_id"], "student_id": stid})
    else:
        await attendance_overrides_collection.update_one(
            {"session_id": s["_id"], "student_id": stid},
            {"$set": {"status": payload.status, "note": (payload.note or "").strip() or None,
                      "by": user["_id"], "at": datetime.now(timezone.utc)}},
            upsert=True,
        )
    return await attendance_report(session_id, user)
