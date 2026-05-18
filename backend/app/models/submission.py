"""
Pydantic models for submissions.

SubmissionResponse  -> shape returned for a single submission

Submission creation (POST) uses multipart/form-data, so no Pydantic body model.
"""

from datetime import datetime

from pydantic import BaseModel


class SubmissionResponse(BaseModel):
    id: str
    assignment_id: str
    student_id: str
    file_path: str
    original_filename: str
    mime_type: str
    submitted_at: datetime
    is_late: bool
