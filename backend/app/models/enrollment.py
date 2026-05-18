"""
Pydantic models for enrollments.

EnrollmentResponse  -> what POST /courses/{id}/enroll returns
"""

from datetime import datetime

from pydantic import BaseModel


class EnrollmentResponse(BaseModel):
    id: str
    student_id: str
    course_id: str
    enrolled_at: datetime
