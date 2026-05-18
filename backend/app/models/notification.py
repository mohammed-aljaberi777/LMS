"""
Pydantic models for notifications.

AnnouncementCreate    -> body of POST /courses/{id}/announcements
NotificationResponse  -> shape returned for one notification
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


class AnnouncementCreate(BaseModel):
    message: str = Field(..., min_length=2, max_length=500)


class NotificationResponse(BaseModel):
    id: str
    user_id: str
    type: Literal["new_material", "new_assignment", "new_lecture", "announcement"]
    message: str
    course_id: Optional[str] = None
    is_read: bool
    created_at: datetime
