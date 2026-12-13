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
    courses_collection,
    enrollments_collection,
    live_sessions_collection,
    users_collection,
)
from app.models.attendance import AttendanceOverride, AttendanceReport, AttendanceRow
from app.services.attendance import (
    LATE_AFTER_MINUTES, PRESENT_PERCENT, cell, check_warnings, load_course, online_status, utc, window,
)

router = APIRouter(tags=["attendance"])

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

compute_attendance = online_status  # kept name: the maths lives in services/attendance.py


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
            summary="Teacher: attendance of one class (online or in person)")
async def attendance_report(session_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> AttendanceReport:
    s = await _owned_session(session_id, user)
    start, _end = window(s)
    now = datetime.now(timezone.utc)
    data = await load_course(s["course_id"])
    students = await users_collection.find({"_id": {"$in": data["student_ids"]}}, {"name": 1, "email": 1}).to_list(None)
    rows: list[AttendanceRow] = []
    for st in sorted(students, key=lambda u: (u.get("name") or "").lower()):
        c = cell(data, s, st["_id"], now)
        rows.append(AttendanceRow(
            student_id=str(st["_id"]), name=st.get("name") or "", email=st.get("email") or "",
            status=c["status"], auto_status=c["auto"] or c["status"],
            minutes=c.get("minutes", 0), percent=c.get("percent", 0), first_join=c.get("first_join"),
            joins=c.get("joins", 1 if c.get("first_join") else 0), overridden=c["overridden"], note=c.get("note"),
        ))
    teacher_joins = [utc(e["at"]) for e in data["events"].get((s["_id"], s["instructor_id"]), []) if e["type"] == "join"]
    counts = {k: sum(1 for r in rows if r.status == k) for k in ("present", "late", "partial", "absent", "excused")}
    in_person = s.get("mode", "online") == "in_person"
    return AttendanceReport(
        session_id=str(s["_id"]), title=s["title"], start_time=start, duration_minutes=s["duration_minutes"],
        mode=s.get("mode", "online"),
        tracking=in_person or (s.get("meeting_provider") == "jaas" and bool(settings.JAAS_WEBHOOK_SECRET)),
        teacher_joined_at=min(teacher_joins) if teacher_joins else None,
        rules=("Present: checked in with the classroom QR / code · Absent: no check-in · "
               "Late: only if you mark it by hand · Excused: medical report accepted (doesn't count)." if in_person else
               f"Present: at least {PRESENT_PERCENT}% of the class, joined by {LATE_AFTER_MINUTES} min after the start · "
               f"Late: at least {PRESENT_PERCENT}% but joined later · Partial: less than {PRESENT_PERCENT}% (counts as absent) · Absent: never joined."),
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
    await set_override(s, stid, payload.status, payload.note, user)
    course = await courses_collection.find_one({"_id": s["course_id"]})
    if course:
        await check_warnings(course, [stid])
    return await attendance_report(session_id, user)


async def set_override(s: dict[str, Any], student_id: ObjectId, status_: Optional[str], note: Optional[str], user: dict[str, Any]) -> None:
    if status_ is None:
        await attendance_overrides_collection.delete_one({"session_id": s["_id"], "student_id": student_id})
    else:
        await attendance_overrides_collection.update_one(
            {"session_id": s["_id"], "student_id": student_id},
            {"$set": {"status": status_, "note": (note or "").strip() or None,
                      "by": user["_id"], "at": datetime.now(timezone.utc)}},
            upsert=True,
        )
