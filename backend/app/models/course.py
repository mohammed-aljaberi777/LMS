"""
Pydantic models for courses.

CourseCreate    -> body of POST /courses
CourseUpdate    -> body of PATCH /courses/{id} (all fields optional)
CourseResponse  -> what the API returns for a single course
"""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


# ---------------- Requests ----------------

class CourseCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=120)
    description: str = Field(..., min_length=10, max_length=2000)
    category: Optional[str] = Field(None, max_length=60)


class CourseUpdate(BaseModel):
    """
    PATCH model — every field is optional.
    Only fields the client sends will be updated.
    """
    title: Optional[str] = Field(None, min_length=3, max_length=120)
    description: Optional[str] = Field(None, min_length=10, max_length=2000)
    category: Optional[str] = Field(None, max_length=60)


# ---------------- Responses ----------------

class CourseResponse(BaseModel):
    id: str
    title: str
    description: str
    instructor_id: str
    category: Optional[str] = None
    thumbnail_url: Optional[str] = None  # absolute or relative URL, e.g. /static/thumbnails/xxx.jpg
    archived_at: Optional[datetime] = None  # archived = read-only, hidden from the catalogue
    created_at: datetime
