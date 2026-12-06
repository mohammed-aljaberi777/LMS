"""Attendance for online classes (JaaS webhooks + teacher corrections)."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

AttendanceStatus = Literal["present", "late", "partial", "absent"]


class AttendanceOverride(BaseModel):
    """Teacher correction, e.g. the student's internet dropped. None = back to automatic."""
    status: Optional[AttendanceStatus] = None
    note: Optional[str] = Field(None, max_length=300)


class AttendanceRow(BaseModel):
    student_id: str
    name: str
    email: str
    status: AttendanceStatus          # final status (the teacher's override wins)
    auto_status: AttendanceStatus     # what the system measured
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
    tracking: bool                    # JaaS room + webhooks configured → measured automatically
    teacher_joined_at: Optional[datetime] = None
    rules: str                        # human-readable rules, shown in the UI
    counts: dict[str, int]
    rows: list[AttendanceRow]
