"""
Pydantic models for live sessions (online lectures via Zoom / Meet / Teams).
We never embed video — we only store the external meeting URL.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, HttpUrl


MeetingProvider = Literal["zoom", "google_meet", "teams", "other"]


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
    return "other"


# ---------------- Requests ----------------

class LiveSessionCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    start_time: datetime
    duration_minutes: int = Field(60, ge=5, le=480)
    meeting_url: HttpUrl


class LiveSessionUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    start_time: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(None, ge=5, le=480)
    meeting_url: Optional[HttpUrl] = None


# ---------------- Responses ----------------

class LiveSessionResponse(BaseModel):
    id: str
    course_id: str
    instructor_id: str
    title: str
    description: Optional[str] = None
    start_time: datetime
    duration_minutes: int
    meeting_url: str
    meeting_provider: MeetingProvider
    created_at: datetime
