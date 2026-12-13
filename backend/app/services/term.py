"""
Term maths — the ONE place that knows weeks, campus time and absence limits.

  teaching weeks  = 1..weeks_total without the midterm and final weeks
  total classes   = weekly slots × teaching weeks
  allowed         = floor(total × max_absence_percent / 100)
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional
from zoneinfo import ZoneInfo

from app.database import app_settings_collection
from app.models.term import AttendancePolicy

POLICY_ID = "attendance_policy"


async def get_policy() -> AttendancePolicy:
    doc = await app_settings_collection.find_one({"_id": POLICY_ID})
    if not doc:
        return AttendancePolicy()
    doc.pop("_id", None)
    if isinstance(doc.get("term_start"), datetime):
        doc["term_start"] = doc["term_start"].date()
    return AttendancePolicy(**doc)


async def save_policy(p: AttendancePolicy) -> None:
    data = p.model_dump()
    if data.get("term_start"):  # Mongo stores datetimes, not dates
        data["term_start"] = datetime.combine(data["term_start"], datetime.min.time())
    await app_settings_collection.update_one({"_id": POLICY_ID}, {"$set": data}, upsert=True)


def campus_tz(p: AttendancePolicy) -> ZoneInfo:
    """The university's time zone, with summer time (e.g. Asia/Famagusta: +02 in winter, +03 in summer)."""
    return ZoneInfo(p.timezone)


def teaching_weeks(p: AttendancePolicy) -> list[int]:
    skip = {p.midterm_week, p.final_week}
    return [w for w in range(1, p.weeks_total + 1) if w not in skip]


def term_end(p: AttendancePolicy) -> Optional[date]:
    return p.term_start + timedelta(days=7 * p.weeks_total - 1) if p.term_start else None


def allowed_absences(total_classes: int, p: AttendancePolicy) -> int:
    return (total_classes * p.max_absence_percent) // 100


def occurrences(slots: list[dict[str, Any]], p: AttendancePolicy) -> list[tuple[int, int, datetime]]:
    """Every class of the term → (week, slot index, start in UTC). Needs the term start date."""
    if not p.term_start:
        return []
    tz = campus_tz(p)   # 10:00 stays 10:00 for the whole term, even after the clocks change
    out = []
    for week in teaching_weeks(p):
        week_start = p.term_start + timedelta(days=7 * (week - 1))
        for i, s in enumerate(slots):
            # the date inside this week that falls on the slot's weekday
            day = week_start + timedelta(days=(s["day"] - week_start.weekday()) % 7)
            h, m = map(int, s["start"].split(":"))
            local = datetime(day.year, day.month, day.day, h, m, tzinfo=tz)
            out.append((week, i, local.astimezone(timezone.utc)))
    return sorted(out, key=lambda x: x[2])
