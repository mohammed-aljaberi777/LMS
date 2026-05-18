"""
Pydantic models for assignments.

AssignmentUpdate    -> body of PATCH /assignments/{id}  (all fields optional)
AssignmentResponse  -> shape returned for one assignment

Note: assignment creation (POST) uses multipart/form-data — the file and form
fields are pulled from FastAPI's Form/File helpers, not from a Pydantic body.
"""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class AssignmentUpdate(BaseModel):
    """
    PATCH model — every field optional.
    The attached file cannot be changed via PATCH (delete + recreate instead).
    """
    title: Optional[str] = Field(None, min_length=2, max_length=120)
    instructions: Optional[str] = Field(None, max_length=4000)
    due_date: Optional[datetime] = None


class AssignmentResponse(BaseModel):
    id: str
    course_id: str
    title: str
    instructions: Optional[str] = None
    due_date: datetime
    # Optional attachment fields:
    file_path: Optional[str] = None
    original_filename: Optional[str] = None
    mime_type: Optional[str] = None
    # Metadata:
    instructor_id: str
    created_at: datetime
