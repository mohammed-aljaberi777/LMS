"""
Pydantic models for notifications.

AnnouncementCreate    -> body of POST /courses/{id}/announcements
NotificationResponse  -> shape returned for one notification
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


class AnnouncementCreate(BaseModel):
    message: str = Field(..., min_length=2, max_length=2000)
    send_email: bool = False                              # also email every enrolled student
    subject: Optional[str] = Field(None, max_length=120)  # email subject (optional)


class NotificationResponse(BaseModel):
    id: str
    user_id: str
    type: Literal[
        "new_material", "new_assignment", "new_lecture", "announcement",
        "grade_posted", "new_quiz", "forum_thread", "forum_reply",
        "grade_published", "final_grades", "grade_corrected", "new_project",
        "session_reminder", "session_changed", "attendance",
    ]
    message: str
    course_id: Optional[str] = None
    link: Optional[str] = None  # frontend path to open on click (optional)
    is_read: bool
    created_at: datetime
