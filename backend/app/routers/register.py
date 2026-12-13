"""
Attendance register, in-person QR check-in and medical reports.

Teacher
  GET  /courses/{id}/attendance                 -> the whole register (students × classes) + summaries
  POST /live-sessions/{id}/attendance/all-present -> roll call shortcut: everyone without a record = present
  POST /live-sessions/{id}/checkin/open         -> start QR check-in (in-person class)
  GET  /live-sessions/{id}/checkin              -> current QR token + 6-digit code (changes every 15 s) + count
  POST /live-sessions/{id}/checkin/close        -> stop; students without a check-in become absent
  GET  /courses/{id}/excuses                    -> medical reports
  GET  /excuses/{id}/file                       -> the uploaded image / PDF (teacher or its student)
  POST /excuses/{id}/review                     -> accept (→ excused, doesn't count) / reject — student is emailed

Student
  GET  /me/attendance                           -> every course: absences, allowed, remaining, state
  GET  /me/attendance/{course_id}               -> every class with my status
  POST /live-sessions/{id}/checkin              -> check in with the QR token or the code
  POST /live-sessions/{id}/excuse               -> upload a medical report for a missed class (teacher is emailed)

Why the QR can't be shared: the token is HMAC(secret of this class, 15-second window). A photo
sent to a friend at home stops working within ~15–30 seconds, and only logged-in, enrolled
students can use it — once per class.
"""

import hashlib
import hmac
import os
import secrets
import time
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.core.dependencies import get_current_user, require_instructor
from app.database import (
    attendance_checkins_collection,
    attendance_excuses_collection,
    attendance_overrides_collection,
    courses_collection,
    enrollments_collection,
    live_sessions_collection,
    users_collection,
)
from app.models.attendance import (
    AttendanceSummary,
    CheckinIn,
    CheckinState,
    CourseRegister,
    ExcuseOut,
    ExcuseReview,
    MyClass,
    MyCourseAttendance,
    RegisterRow,
    RegisterSession,
)
from app.routers.attendance import set_override
from app.routers.courses import thumbnail_url
from app.services.attendance import check_warnings, checkin_status, course_attendance, utc, window
from app.services.email import app_link, queue_many, render
from app.services.notifications import notify_user

router = APIRouter(tags=["attendance"])

ROTATE = 15                      # seconds a QR / code stays valid (+ one window of grace)
OPEN_EARLY_MINUTES = 15          # the teacher can open check-in this long before the start
EXCUSE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf"}
EXCUSE_MAX = 5 * 1024 * 1024


# ------------------------------------------------------------------ helpers

def _oid(raw: str, what: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Invalid {what}.")


async def _session(session_id: str) -> dict[str, Any]:
    s = await live_sessions_collection.find_one({"_id": _oid(session_id, "session id")})
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Class not found.")
    return s


async def _course_for_teacher(course_id: ObjectId, user: dict[str, Any]) -> dict[str, Any]:
    c = await courses_collection.find_one({"_id": course_id})
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    if user["role"] != "admin" and c["instructor_id"] != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the teacher of this course can do that.")
    return c


async def _enrolled(course_id: ObjectId, user: dict[str, Any]) -> None:
    if not await enrollments_collection.find_one({"course_id": course_id, "student_id": user["_id"]}):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You're not enrolled in this course.")


def _tokens(secret: str, window_no: int) -> tuple[str, str]:
    mac = hmac.new(secret.encode(), f"w{window_no}".encode(), hashlib.sha256).hexdigest()
    return mac[:20], f"{int(mac[20:32], 16) % 1_000_000:06d}"


def _state(s: dict[str, Any], now: datetime) -> str:
    start, end = window(s)
    return "upcoming" if now < start else ("live" if now < end else "over")


def _excuse_out(e: dict[str, Any], s: Optional[dict[str, Any]], name: Optional[str] = None) -> ExcuseOut:
    return ExcuseOut(
        id=str(e["_id"]), session_id=str(e["session_id"]),
        session_title=(s or {}).get("title", "Class"), session_start=utc((s or {}).get("start_time") or e["created_at"]),
        student_id=str(e["student_id"]), student_name=name, note=e.get("note"), filename=e["original_filename"],
        status=e["status"], review_comment=e.get("review_comment"),
        created_at=utc(e["created_at"]), reviewed_at=utc(e.get("reviewed_at")),
    )


# ------------------------------------------------------------------ teacher: register

@router.get("/courses/{course_id}/attendance", response_model=CourseRegister, summary="Teacher: the attendance register")
async def course_register(course_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> CourseRegister:
    course = await _course_for_teacher(_oid(course_id, "course id"), user)
    now = datetime.now(timezone.utc)
    data = await course_attendance(course["_id"], now=now)
    people = {u["_id"]: u for u in await users_collection.find({"_id": {"$in": list(data["students"])}}, {"name": 1, "email": 1}).to_list(None)}
    sessions = data["sessions"]
    recorded = {s["_id"]: any(v["cells"][s["_id"]]["counts"] for v in data["students"].values()) for s in sessions}
    rows = [RegisterRow(
        student_id=str(sid), name=people.get(sid, {}).get("name", "Unknown"), email=people.get(sid, {}).get("email", ""),
        cells={str(k): c["status"] for k, c in v["cells"].items()}, summary=AttendanceSummary(**v["summary"]),
    ) for sid, v in data["students"].items()]
    rows.sort(key=lambda r: r.name.lower())
    return CourseRegister(
        course_id=str(course["_id"]), course_title=course["title"],
        max_absence_percent=data["policy"].max_absence_percent, lates_per_absence=data["policy"].lates_per_absence,
        sessions=[RegisterSession(
            id=str(s["_id"]), title=s["title"], start_time=utc(s["start_time"]), mode=s.get("mode", "online"),
            location=s.get("location"), state=_state(s, now), recorded=recorded[s["_id"]],
            checkin_open=bool((s.get("checkin") or {}).get("open")),
        ) for s in sessions],
        rows=rows,
        pending_excuses=await attendance_excuses_collection.count_documents({"course_id": course["_id"], "status": "pending"}),
    )


@router.post("/live-sessions/{session_id}/attendance/all-present", status_code=status.HTTP_204_NO_CONTENT,
             summary="Teacher: everyone without a record is present (then fix the absent ones)")
async def mark_all_present(session_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> None:
    s = await _session(session_id)
    course = await _course_for_teacher(s["course_id"], user)
    if datetime.now(timezone.utc) < window(s)[0]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This class hasn't started yet.")
    have = {o["student_id"] for o in await attendance_overrides_collection.find({"session_id": s["_id"]}, {"student_id": 1}).to_list(None)}
    have |= {c["student_id"] for c in await attendance_checkins_collection.find({"session_id": s["_id"]}, {"student_id": 1}).to_list(None)}
    for e in await enrollments_collection.find({"course_id": course["_id"]}, {"student_id": 1}).to_list(None):
        if e["student_id"] not in have:
            await set_override(s, e["student_id"], "present", "Roll call", user)


# ------------------------------------------------------------------ QR check-in

@router.post("/live-sessions/{session_id}/checkin/open", response_model=CheckinState, summary="Teacher: start QR check-in")
async def open_checkin(session_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> CheckinState:
    s = await _session(session_id)
    await _course_for_teacher(s["course_id"], user)
    if s.get("mode", "online") != "in_person":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Online classes are recorded automatically.")
    now = datetime.now(timezone.utc)
    start, end = window(s)
    if (start - now).total_seconds() > OPEN_EARLY_MINUTES * 60:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Check-in opens {OPEN_EARLY_MINUTES} minutes before the class.")
    if now >= end:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This class is over — mark students by hand in the register.")
    chk = s.get("checkin") or {}
    upd = {"checkin.open": True, "checkin.closed_at": None}
    if not chk.get("secret"):
        upd["checkin.secret"] = secrets.token_hex(32)
    if not chk.get("opened_at"):
        upd["checkin.opened_at"] = now
    await live_sessions_collection.update_one({"_id": s["_id"]}, {"$set": upd})
    return await checkin_state(session_id, user)


@router.get("/live-sessions/{session_id}/checkin", response_model=CheckinState, summary="Teacher: current QR / code")
async def checkin_state(session_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> CheckinState:
    s = await _session(session_id)
    await _course_for_teacher(s["course_id"], user)
    chk = s.get("checkin") or {}
    enrolled = await enrollments_collection.count_documents({"course_id": s["course_id"]})
    checks = await attendance_checkins_collection.find({"session_id": s["_id"]}).sort("at", -1).to_list(None)
    names = {u["_id"]: u.get("name") for u in await users_collection.find({"_id": {"$in": [c["student_id"] for c in checks]}}, {"name": 1}).to_list(None)}
    out = CheckinState(session_id=str(s["_id"]), title=s["title"], open=bool(chk.get("open")), rotate_every=ROTATE,
                       checked_in=len(checks), enrolled=enrolled, names=[names.get(c["student_id"], "?") for c in checks][:60])
    if chk.get("open") and chk.get("secret"):
        t = time.time()
        out.token, out.code = _tokens(chk["secret"], int(t // ROTATE))
        out.seconds_left = ROTATE - int(t % ROTATE)
    return out


@router.post("/live-sessions/{session_id}/checkin/close", response_model=CheckinState, summary="Teacher: stop check-in")
async def close_checkin(session_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> CheckinState:
    s = await _session(session_id)
    course = await _course_for_teacher(s["course_id"], user)
    await live_sessions_collection.update_one({"_id": s["_id"]}, {"$set": {"checkin.open": False, "checkin.closed_at": datetime.now(timezone.utc)}})
    await check_warnings(course)   # students without a check-in are now absent
    return await checkin_state(session_id, user)


@router.post("/live-sessions/{session_id}/checkin", summary="Student: check in with the QR token or the 6-digit code")
async def student_checkin(session_id: str, payload: CheckinIn, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> dict[str, str]:
    s = await _session(session_id)
    await _enrolled(s["course_id"], user)
    chk = s.get("checkin") or {}
    if not chk.get("open") or not chk.get("secret"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Check-in is closed for this class.")
    if datetime.now(timezone.utc) >= window(s)[1]:
        raise HTTPException(status.HTTP_409_CONFLICT, "This class is over — check-in is closed.")
    w = int(time.time() // ROTATE)
    valid = [_tokens(chk["secret"], x) for x in (w, w - 1)]          # current + one window of grace
    ok = any((payload.token and hmac.compare_digest(payload.token, t)) or
             (payload.code and hmac.compare_digest(payload.code.strip(), c)) for t, c in valid)
    if not ok:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That code has expired — use the one on the screen now.")
    now = datetime.now(timezone.utc)
    try:
        await attendance_checkins_collection.insert_one({"session_id": s["_id"], "student_id": user["_id"], "at": now,
                                                         "method": "qr" if payload.token else "code"})
    except DuplicateKeyError:
        return {"status": "already", "message": "You're already checked in for this class."}
    st = checkin_status(now, window(s)[0])
    return {"status": st, "message": "Checked in — you're present." if st == "present" else "Checked in — marked late."}


# ------------------------------------------------------------------ student views

async def _my_course(course: dict[str, Any], user: dict[str, Any], with_classes: bool) -> MyCourseAttendance:
    now = datetime.now(timezone.utc)
    data = await course_attendance(course["_id"], [user["_id"]], now=now)
    mine = data["students"][user["_id"]]
    out = MyCourseAttendance(
        course_id=str(course["_id"]), course_title=course["title"], thumbnail_url=thumbnail_url(course),
        summary=AttendanceSummary(**mine["summary"]),
        max_absence_percent=data["policy"].max_absence_percent, lates_per_absence=data["policy"].lates_per_absence,
    )
    if with_classes:
        excuses = {e["session_id"]: e for e in await attendance_excuses_collection.find(
            {"course_id": course["_id"], "student_id": user["_id"]}).to_list(None)}
        for s in data["sessions"]:
            c = mine["cells"][s["_id"]]
            e = excuses.get(s["_id"])
            out.classes.append(MyClass(
                session_id=str(s["_id"]), title=s["title"], start_time=utc(s["start_time"]), mode=s.get("mode", "online"),
                location=s.get("location"), status=c["status"], counts=c["counts"], minutes=c.get("minutes"),
                checkin_open=bool((s.get("checkin") or {}).get("open")),
                excuse=_excuse_out(e, s) if e else None,
                can_excuse=c["counts"] and c["status"] in ("absent", "partial", "late") and (not e or e["status"] == "rejected"),
            ))
    return out


@router.get("/me/attendance", response_model=list[MyCourseAttendance], summary="Student: attendance in every course")
async def my_attendance(user: Annotated[dict[str, Any], Depends(get_current_user)]) -> list[MyCourseAttendance]:
    ids = [e["course_id"] for e in await enrollments_collection.find({"student_id": user["_id"]}, {"course_id": 1}).to_list(None)]
    courses = await courses_collection.find({"_id": {"$in": ids}}).sort("title", 1).to_list(None)
    return [await _my_course(c, user, with_classes=False) for c in courses]


@router.get("/me/attendance/{course_id}", response_model=MyCourseAttendance, summary="Student: my classes in one course")
async def my_course_attendance(course_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> MyCourseAttendance:
    course = await courses_collection.find_one({"_id": _oid(course_id, "course id")})
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    await _enrolled(course["_id"], user)
    return await _my_course(course, user, with_classes=True)


# ------------------------------------------------------------------ medical reports

@router.post("/live-sessions/{session_id}/excuse", response_model=ExcuseOut, status_code=status.HTTP_201_CREATED,
             summary="Student: upload a medical report for a missed class")
async def upload_excuse(
    session_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
    file: Annotated[UploadFile, File()],
    note: Annotated[Optional[str], Form()] = None,
) -> ExcuseOut:
    s = await _session(session_id)
    await _enrolled(s["course_id"], user)
    if datetime.now(timezone.utc) < window(s)[0]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can only send a report for a class that has happened.")
    old = await attendance_excuses_collection.find_one({"session_id": s["_id"], "student_id": user["_id"]})
    if old and old["status"] != "rejected":
        raise HTTPException(status.HTTP_409_CONFLICT, "You already sent a report for this class.")
    ext = EXCUSE_TYPES.get(file.content_type or "")
    if not ext or os.path.splitext(file.filename or "")[1].lower() not in {ext, ".jpeg" if ext == ".jpg" else ext}:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Upload a photo (JPEG, PNG, WebP) or a PDF of the report.")
    content = await file.read()
    if len(content) > EXCUSE_MAX:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "The file is too large (max 5 MB).")
    folder = os.path.join(settings.UPLOAD_DIR, "excuses")
    os.makedirs(folder, exist_ok=True)
    stored = f"excuses/{uuid.uuid4().hex}{ext}"
    with open(os.path.join(settings.UPLOAD_DIR, stored), "wb") as fh:
        fh.write(content)
    now = datetime.now(timezone.utc)
    doc = {"session_id": s["_id"], "course_id": s["course_id"], "student_id": user["_id"],
           "file_path": stored, "original_filename": file.filename, "mime_type": file.content_type,
           "note": (note or "").strip()[:500] or None, "status": "pending", "created_at": now,
           "review_comment": None, "reviewed_at": None}
    if old:
        await attendance_excuses_collection.update_one({"_id": old["_id"]}, {"$set": doc})
        doc["_id"] = old["_id"]
    else:
        doc["_id"] = (await attendance_excuses_collection.insert_one(doc)).inserted_id

    course = await courses_collection.find_one({"_id": s["course_id"]})
    teacher = await users_collection.find_one({"_id": course["instructor_id"]}, {"email": 1})
    link = f"/attendance/course/{course['_id']}?tab=reports"
    when = utc(s["start_time"]).strftime("%A %d %B")
    await notify_user(course["instructor_id"], "attendance",
                      f"{user.get('name')} sent a medical report for {s['title']} ({course['title']}).",
                      course_id=course["_id"], link=link)
    html_body, text = render("New medical report to review", [
        f"{user.get('name')} sent a medical report for the class “{s['title']}” on {when} ({course['title']}).",
        f"Their note: “{doc['note']}”" if doc["note"] else "No note was added.",
        "Open the attendance page to look at it and accept or reject it. If you accept, the absence won't count.",
    ], button=("Review the report", app_link(link)))
    await queue_many([(teacher or {}).get("email")], f"{course['title']}: medical report from {user.get('name')}", html_body, text,
                     kind="attendance", meta={"reply_to": user.get("email")})
    return _excuse_out(doc, s, user.get("name"))


@router.get("/courses/{course_id}/excuses", response_model=list[ExcuseOut], summary="Teacher: medical reports")
async def list_excuses(course_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> list[ExcuseOut]:
    course = await _course_for_teacher(_oid(course_id, "course id"), user)
    ex = await attendance_excuses_collection.find({"course_id": course["_id"]}).sort("created_at", -1).to_list(None)
    sess = {s["_id"]: s for s in await live_sessions_collection.find({"_id": {"$in": [e["session_id"] for e in ex]}}).to_list(None)}
    names = {u["_id"]: u.get("name") for u in await users_collection.find({"_id": {"$in": [e["student_id"] for e in ex]}}, {"name": 1}).to_list(None)}
    ex.sort(key=lambda e: (e["status"] != "pending", -utc(e["created_at"]).timestamp()))
    return [_excuse_out(e, sess.get(e["session_id"]), names.get(e["student_id"])) for e in ex]


@router.get("/excuses/{excuse_id}/file", summary="The medical report file (teacher or its student)")
async def excuse_file(excuse_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> FileResponse:
    e = await attendance_excuses_collection.find_one({"_id": _oid(excuse_id)})
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Report not found.")
    if e["student_id"] != user["_id"]:
        await _course_for_teacher(e["course_id"], user)   # 403 for anybody else (medical data is private)
    path = os.path.join(settings.UPLOAD_DIR, e["file_path"])
    if not os.path.exists(path):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The file is missing.")
    return FileResponse(path, media_type=e.get("mime_type"), filename=e["original_filename"],
                        content_disposition_type="inline")


@router.post("/excuses/{excuse_id}/review", response_model=ExcuseOut, summary="Teacher: accept or reject a medical report")
async def review_excuse(excuse_id: str, payload: ExcuseReview, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> ExcuseOut:
    e = await attendance_excuses_collection.find_one({"_id": _oid(excuse_id)})
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Report not found.")
    course = await _course_for_teacher(e["course_id"], user)
    comment = (payload.comment or "").strip() or None
    if not payload.approve and not comment:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Tell the student why — add a comment when rejecting.")
    now = datetime.now(timezone.utc)
    res = await attendance_excuses_collection.update_one(
        {"_id": e["_id"], "status": "pending"},
        {"$set": {"status": "approved" if payload.approve else "rejected", "review_comment": comment,
                  "reviewed_at": now, "reviewed_by": user["_id"]}})
    if res.modified_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "This report was already reviewed.")
    s = await live_sessions_collection.find_one({"_id": e["session_id"]})
    if payload.approve and s:
        await set_override(s, e["student_id"], "excused", "Medical report accepted", user)
    student = await users_collection.find_one({"_id": e["student_id"]}, {"email": 1, "name": 1})
    title = (s or {}).get("title", "the class")
    if payload.approve:
        msg = f"Your medical report for {title} ({course['title']}) was accepted — that absence doesn't count."
    else:
        msg = f"Your medical report for {title} ({course['title']}) was rejected: {comment}"
    link = f"/attendance/{course['_id']}"
    await notify_user(e["student_id"], "attendance", msg, course_id=course["_id"], link=link)
    html_body, text = render("Medical report accepted" if payload.approve else "Medical report rejected",
                             [msg] + ([] if payload.approve else ["You can upload a clearer or corrected report from your attendance page."]),
                             button=("Open my attendance", app_link(link)))
    await queue_many([(student or {}).get("email")], f"{course['title']}: medical report {'accepted' if payload.approve else 'rejected'}",
                     html_body, text, kind="attendance")
    await check_warnings(course, [e["student_id"]])
    e = await attendance_excuses_collection.find_one({"_id": e["_id"]})
    return _excuse_out(e, s, (student or {}).get("name"))
