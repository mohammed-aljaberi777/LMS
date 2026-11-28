"""
Pydantic models for submissions.

SubmissionResponse  -> shape returned for a single submission
GradeRequest        -> body of PATCH /submissions/{id}/grade

Submission creation (POST) uses multipart/form-data, so no Pydantic body model.
"""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class GradeRequest(BaseModel):
    # Upper bound is checked against the assignment's max_points in the router.
    grade: float = Field(..., ge=0)
    feedback: Optional[str] = Field(None, max_length=2000)


class SubmissionResponse(BaseModel):
    id: str
    assignment_id: str
    student_id: str
    # Filled in on the instructor's list so the UI can show names, not ids.
    student_name: Optional[str] = None
    student_email: Optional[str] = None
    file_path: str
    original_filename: str
    mime_type: str
    submitted_at: datetime
    is_late: bool
    # Grading (null until the instructor grades it):
    grade: Optional[float] = None
    feedback: Optional[str] = None
    graded_at: Optional[datetime] = None
