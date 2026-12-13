"""Attendance for online classes (JaaS webhooks + teacher corrections)."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

AttendanceStatus = Literal["present", "late", "partial", "absent", "excused"]
# what a cell can show: the statuses above + a class not over yet / not recorded by the teacher
CellStatus = Literal["present", "late", "partial", "absent", "excused", "upcoming", "live", "not_recorded"]


class AttendanceOverride(BaseModel):
    """Teacher correction, e.g. the student's internet dropped. None = back to automatic."""
    status: Optional[AttendanceStatus] = None
    note: Optional[str] = Field(None, max_length=300)


class AttendanceRow(BaseModel):
    student_id: str
    name: str
    email: str
    status: CellStatus                # final status (the teacher's override wins)
    auto_status: CellStatus           # what the system measured
    minutes: int                      # minutes inside the class time
    percent: int                      # minutes / class duration
    first_join: Optional[datetime] = None
    last_leave: Optional[datetime] = None
    joins: int = 0                    # >1 = left and came back (connection problems?)
    overridden: bool = False
    note: Optional[str] = None


class AttendanceReport(BaseModel):
    session_id: str
    title: str
    start_time: datetime
    duration_minutes: int
    mode: str = "online"
    tracking: bool                    # JaaS room + webhooks configured → measured automatically
    teacher_joined_at: Optional[datetime] = None
    rules: str                        # human-readable rules, shown in the UI
    counts: dict[str, int]
    rows: list[AttendanceRow]


# ============================================================
# Register (whole course), student view, QR check-in, medical reports
# ============================================================

class AttendanceSummary(BaseModel):
    total_classes: int        # all classes of the term
    held: int                 # over AND recorded
    present: int
    late: int
    absent: int               # absent + partial
    excused: int
    absences: int             # absent + floor(late / N)  ← what counts toward NG
    allowed: int
    remaining: int
    absence_percent: float
    state: Literal["ok", "warning", "ng"]
    late_hint: Optional[str] = None


class RegisterSession(BaseModel):
    id: str
    title: str
    start_time: datetime
    mode: str
    location: Optional[str] = None
    state: Literal["upcoming", "live", "over"]
    recorded: bool            # attendance was taken (counts)
    checkin_open: bool = False


class RegisterRow(BaseModel):
    student_id: str
    name: str
    email: str
    cells: dict[str, CellStatus]   # session id → status
    summary: AttendanceSummary


class CourseRegister(BaseModel):
    course_id: str
    course_title: str
    max_absence_percent: int
    lates_per_absence: int
    sessions: list[RegisterSession]
    rows: list[RegisterRow]
    pending_excuses: int = 0


class ExcuseOut(BaseModel):
    id: str
    session_id: str
    session_title: str
    session_start: datetime
    student_id: str
    student_name: Optional[str] = None
    note: Optional[str] = None
    filename: str
    status: Literal["pending", "approved", "rejected"]
    review_comment: Optional[str] = None
    created_at: datetime
    reviewed_at: Optional[datetime] = None


class MyClass(BaseModel):
    session_id: str
    title: str
    start_time: datetime
    mode: str
    location: Optional[str] = None
    status: CellStatus
    counts: bool
    minutes: Optional[int] = None
    checkin_open: bool = False
    excuse: Optional[ExcuseOut] = None
    can_excuse: bool = False


class MyCourseAttendance(BaseModel):
    course_id: str
    course_title: str
    thumbnail_url: Optional[str] = None
    summary: AttendanceSummary
    max_absence_percent: int
    lates_per_absence: int
    classes: list[MyClass] = []


class CheckinIn(BaseModel):
    token: Optional[str] = Field(None, max_length=64)   # from the QR code
    code: Optional[str] = Field(None, max_length=6)     # typed by hand


class CheckinState(BaseModel):
    session_id: str
    title: str
    open: bool
    token: Optional[str] = None
    code: Optional[str] = None
    seconds_left: int = 0
    rotate_every: int = 15
    checked_in: int = 0
    enrolled: int = 0
    names: list[str] = []


class ExcuseReview(BaseModel):
    approve: bool
    comment: Optional[str] = Field(None, max_length=500)
