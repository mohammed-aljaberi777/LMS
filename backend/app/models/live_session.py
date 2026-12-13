"""
Pydantic models for class sessions.

  mode = "online"     -> a meeting link: generated automatically (Jitsi) or the
                         teacher's own Zoom / Meet / Teams link
  mode = "in_person"  -> a location (building / room) instead of a link

We never embed video — we only store the meeting URL.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, HttpUrl, model_validator


MeetingProvider = Literal["jaas", "jitsi", "zoom", "google_meet", "teams", "other"]
SessionMode = Literal["online", "in_person"]
LinkMode = Literal["auto", "custom"]  # auto = the system generates a Jitsi room

# Reminder offsets in minutes before the start: 1 day, 3 hours, 10 minutes.
REMINDER_CHOICES = (1440, 180, 10)
DEFAULT_REMINDERS = [1440, 180, 10]


def _clean_reminders(v):
    if v is None:
        return v
    bad = [x for x in v if x not in REMINDER_CHOICES]
    if bad:
        raise ValueError("Reminders can be 1 day (1440), 3 hours (180) or 10 minutes (10) before the start.")
    return sorted(set(v), reverse=True)


def detect_provider(url: str) -> MeetingProvider:
    """
    Best-effort provider detection from the URL host.
    Used to render the right icon / brand in the UI.
    """
    u = (url or "").lower()
    if "zoom.us" in u or "zoom.com" in u:
        return "zoom"
    if "meet.google.com" in u:
        return "google_meet"
    if "teams.microsoft.com" in u or "teams.live.com" in u:
        return "teams"
    if "8x8.vc" in u:
        return "jaas"
    if "jit.si" in u or "jitsi" in u:
        return "jitsi"
    return "other"


# ---------------- Requests ----------------

class LiveSessionCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    start_time: datetime
    duration_minutes: int = Field(60, ge=5, le=480)
    mode: SessionMode = "online"
    link_mode: LinkMode = "auto"
    meeting_url: Optional[HttpUrl] = None          # only for link_mode = "custom"
    location: Optional[str] = Field(None, max_length=200)  # only for in-person
    reminders: list[int] = Field(default_factory=lambda: list(DEFAULT_REMINDERS))

    @model_validator(mode="after")
    def _check(self):
        self.reminders = _clean_reminders(self.reminders)
        if self.mode == "in_person":
            if not (self.location or "").strip():
                raise ValueError("Add the location (building / room) for an in-person session.")
            self.location = " ".join(self.location.split())
            self.meeting_url = None
        else:
            self.location = None
            if self.link_mode == "custom" and self.meeting_url is None:
                raise ValueError("Paste your meeting link, or let the system generate one.")
            if self.link_mode == "auto":
                self.meeting_url = None
        return self


class LiveSessionUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    start_time: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(None, ge=5, le=480)
    mode: Optional[SessionMode] = None
    link_mode: Optional[LinkMode] = None
    meeting_url: Optional[HttpUrl] = None
    location: Optional[str] = Field(None, max_length=200)
    reminders: Optional[list[int]] = None

    @model_validator(mode="after")
    def _check(self):
        self.reminders = _clean_reminders(self.reminders)
        return self


# ---------------- Responses ----------------

class LiveSessionResponse(BaseModel):
    id: str
    course_id: str
    instructor_id: str
    title: str
    description: Optional[str] = None
    start_time: datetime
    duration_minutes: int
    mode: SessionMode = "online"
    link_mode: LinkMode = "custom"
    meeting_url: Optional[str] = None
    link_hidden: bool = False  # students: the link exists but opens 10 minutes before the start
    meeting_provider: Optional[MeetingProvider] = None
    location: Optional[str] = None
    reminders: list[int] = []
    ended_at: Optional[datetime] = None  # the teacher ended the class early ("End class for everyone")
    created_at: datetime


class JoinInfo(BaseModel):
    """What the browser needs to open the class.
    jaas     -> embed the meeting inside the LMS with this personal token
    external -> just open `url` in a new tab (Zoom, Teams, public Jitsi...)"""
    kind: Literal["jaas", "external"]
    url: str
    title: str
    course_id: str
    domain: Optional[str] = None      # jaas: "8x8.vc"
    app_id: Optional[str] = None      # jaas: vpaas-magic-cookie-...
    room: Optional[str] = None        # jaas: "<app_id>/<room>"
    jwt: Optional[str] = None         # jaas: personal, short-lived ticket
    is_moderator: bool = False
    ends_at: datetime
