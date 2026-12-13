"""Term settings (admin) and the weekly timetable of a course (teacher)."""

import re
from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class AttendancePolicy(BaseModel):
    """
    One document for the whole university (the admin edits it).
      total classes of a course = weekly slots × teaching weeks
      allowed absences          = floor(total × max_absence_percent / 100)
    """
    term_name: str = Field("Current term", min_length=2, max_length=60)
    term_start: Optional[date] = None          # first day of week 1 (None = not set yet)
    weeks_total: int = Field(16, ge=4, le=30)
    midterm_week: Optional[int] = Field(8, ge=1, le=30)   # no regular classes that week
    final_week: Optional[int] = Field(16, ge=1, le=30)    # no regular classes that week
    # Campus time zone by NAME, so summer time is handled (Cyprus: UTC+2 in winter, UTC+3 in summer).
    timezone: str = Field("Asia/Famagusta", max_length=60)
    max_absence_percent: int = Field(30, ge=1, le=100)
    lates_per_absence: int = Field(3, ge=1, le=10)        # every N lates count as one absence
    warn_when_remaining: list[int] = Field(default_factory=lambda: [3, 1])  # alerts: "N absences left"

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str) -> str:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError(f"Unknown time zone '{v}'. (On Windows run: pip install tzdata)")
        return v

    @model_validator(mode="after")
    def _check(self):
        for w, name in ((self.midterm_week, "Midterm"), (self.final_week, "Final")):
            if w is not None and w > self.weeks_total:
                raise ValueError(f"{name} week can't be after week {self.weeks_total}.")
        if self.midterm_week and self.midterm_week == self.final_week:
            raise ValueError("Midterm and final can't be the same week.")
        self.warn_when_remaining = sorted({x for x in self.warn_when_remaining if 1 <= x <= 20}, reverse=True)
        return self


class AttendancePolicyOut(AttendancePolicy):
    teaching_weeks: list[int]                # e.g. [1..7, 9..15]
    term_end: Optional[date] = None


class ScheduleSlot(BaseModel):
    day: int = Field(..., ge=0, le=6)        # 0 = Monday … 6 = Sunday
    start: str                               # "10:00" (campus time)
    duration_minutes: int = Field(90, ge=30, le=240)
    mode: Literal["online", "in_person"] = "in_person"
    location: Optional[str] = Field(None, max_length=200)

    @field_validator("start")
    @classmethod
    def _time(cls, v: str) -> str:
        m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", v.strip())
        if not m:
            raise ValueError("Start time must look like 10:00.")
        return f"{int(m.group(1)):02d}:{m.group(2)}"

    @model_validator(mode="after")
    def _where(self):
        if self.mode == "in_person":
            self.location = " ".join((self.location or "").split()) or None
            if not self.location:
                raise ValueError(f"{DAY_NAMES[self.day]}: add the room for an in-person class.")
        else:
            self.location = None
        return self

    def minutes(self) -> tuple[int, int]:
        h, m = map(int, self.start.split(":"))
        return h * 60 + m, h * 60 + m + self.duration_minutes


class CourseSchedule(BaseModel):
    slots: list[ScheduleSlot] = Field(default_factory=list, max_length=10)
    # Reminders for EVERY timetable class (minutes before): light by default so weekly classes
    # don't flood students' inboxes. A class changed later (e.g. moved online) gets all three.
    reminders: list[int] = Field(default_factory=lambda: [10])

    @field_validator("reminders")
    @classmethod
    def _rem(cls, v: list[int]) -> list[int]:
        if any(x not in (1440, 180, 10) for x in v):
            raise ValueError("Reminders can be 1 day (1440), 3 hours (180) or 10 minutes (10) before.")
        return sorted(set(v), reverse=True)

    @model_validator(mode="after")
    def _no_overlap(self):
        by_day: dict[int, list[tuple[int, int]]] = {}
        for s in self.slots:
            a, b = s.minutes()
            for x, y in by_day.get(s.day, []):
                if a < y and x < b:
                    raise ValueError(f"Two classes overlap on {DAY_NAMES[s.day]}.")
            by_day.setdefault(s.day, []).append((a, b))
        self.slots.sort(key=lambda s: (s.day, s.start))
        return self


class ScheduleOut(BaseModel):
    slots: list[ScheduleSlot]
    reminders: list[int] = [10]
    term_name: str
    term_ready: bool                 # the admin has set the term start date
    total_classes: int               # whole term (slots × teaching weeks)
    allowed_absences: int
    created: int = 0                 # classes created by the last save
    removed: int = 0                 # future classes replaced by the last save
    message: Optional[str] = None
