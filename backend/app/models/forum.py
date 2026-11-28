"""
Pydantic models for the per-course discussion forum.

Threads hold the question; replies are FLAT under a thread (Stack Overflow /
Ed Discussion style). A thread can have one accepted reply → "Resolved".

Every response carries small permission flags (can_edit, can_delete, ...)
computed on the server, so the UI never has to guess what the user may do.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


# ============================================================
# Requests
# ============================================================

class ThreadCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=150)
    body: str = Field(..., min_length=1, max_length=5000)


class ThreadUpdate(BaseModel):
    """Author edits title/body; the instructor pins/locks."""
    title: Optional[str] = Field(None, min_length=3, max_length=150)
    body: Optional[str] = Field(None, min_length=1, max_length=5000)
    is_pinned: Optional[bool] = None
    is_locked: Optional[bool] = None


class ReplyCreate(BaseModel):
    body: str = Field(..., min_length=1, max_length=5000)


class ReplyUpdate(BaseModel):
    body: str = Field(..., min_length=1, max_length=5000)


class AcceptRequest(BaseModel):
    reply_id: Optional[str] = None  # null = un-accept


ThreadFilter = Literal["all", "unresolved", "pinned", "mine"]


# ============================================================
# Responses
# ============================================================

class AuthorOut(BaseModel):
    id: str
    name: str
    role: str
    is_course_instructor: bool = False


class ReplyResponse(BaseModel):
    id: str
    thread_id: str
    author: AuthorOut
    body: str
    created_at: datetime
    edited_at: Optional[datetime] = None
    is_accepted: bool = False
    can_edit: bool = False
    can_delete: bool = False


class ThreadResponse(BaseModel):
    id: str
    course_id: str
    author: AuthorOut
    title: str
    body: str
    is_pinned: bool
    is_locked: bool
    is_resolved: bool
    accepted_reply_id: Optional[str] = None
    reply_count: int
    last_activity_at: datetime
    created_at: datetime
    edited_at: Optional[datetime] = None
    can_edit: bool = False
    can_delete: bool = False
    can_moderate: bool = False
    can_accept: bool = False
    can_reply: bool = False


class ThreadDetailResponse(ThreadResponse):
    course_title: Optional[str] = None
    replies: list[ReplyResponse] = []
