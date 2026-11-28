"""
Pydantic models for quizzes and quiz attempts.

Design notes:
  - Questions are multiple-choice with ONE correct answer (True/False is just
    a question with two options).
  - `correct_index` is only ever sent to the course's instructor. Students get
    QuestionOut with correct_index = None — the browser never sees the answers.
  - Scoring happens on the server only.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator


# ============================================================
# Requests
# ============================================================

class QuestionIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)
    options: list[str] = Field(..., min_length=2, max_length=6)
    correct_index: int = Field(..., ge=0)
    points: float = Field(1, gt=0, le=100)

    @model_validator(mode="after")
    def _check(self) -> "QuestionIn":
        self.text = self.text.strip()
        self.options = [o.strip() for o in self.options]
        if not self.text:
            raise ValueError("Question text cannot be empty.")
        if any(not o for o in self.options):
            raise ValueError("Options cannot be empty.")
        if self.correct_index >= len(self.options):
            raise ValueError("correct_index must point to one of the options.")
        return self


class QuizCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    time_limit_minutes: Optional[int] = Field(None, ge=1, le=300)  # None = no limit
    max_attempts: int = Field(1, ge=1, le=10)
    show_answers_after_submit: bool = True
    questions: list[QuestionIn] = Field(default_factory=list, max_length=100)


class QuizUpdate(BaseModel):
    """PATCH — every field optional. `questions` replaces the whole list."""
    title: Optional[str] = Field(None, min_length=3, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    time_limit_minutes: Optional[int] = Field(None, ge=1, le=300)
    clear_time_limit: bool = False  # set true to remove the time limit
    max_attempts: Optional[int] = Field(None, ge=1, le=10)
    show_answers_after_submit: Optional[bool] = None
    is_published: Optional[bool] = None
    questions: Optional[list[QuestionIn]] = Field(None, max_length=100)


class AttemptSubmit(BaseModel):
    # question_id -> chosen option index. Unanswered questions can be omitted.
    answers: dict[str, int] = Field(default_factory=dict)


# ============================================================
# Responses
# ============================================================

class QuestionOut(BaseModel):
    id: str
    text: str
    options: list[str]
    points: float
    correct_index: Optional[int] = None  # only for the instructor


class QuizResponse(BaseModel):
    id: str
    course_id: str
    instructor_id: str
    title: str
    description: Optional[str] = None
    time_limit_minutes: Optional[int] = None
    max_attempts: int
    show_answers_after_submit: bool
    is_published: bool
    question_count: int
    total_points: float
    questions: list[QuestionOut] = []   # filled only on the instructor's detail view
    created_at: datetime
    published_at: Optional[datetime] = None
    # Student-only extras:
    attempts_used: Optional[int] = None
    best_score: Optional[float] = None
    has_in_progress: Optional[bool] = None
    # Instructor-only extras:
    attempt_count: Optional[int] = None


class AttemptStartResponse(BaseModel):
    attempt_id: str
    quiz_id: str
    quiz_title: str
    attempt_number: int
    max_attempts: int
    started_at: datetime
    deadline: Optional[datetime] = None
    server_now: datetime          # lets the client sync its countdown
    questions: list[QuestionOut]  # never includes correct_index


class QuestionResult(BaseModel):
    question_id: str
    text: str
    options: list[str]
    chosen_index: Optional[int] = None
    correct_index: Optional[int] = None  # hidden if the instructor disabled it
    is_correct: Optional[bool] = None    # hidden if the instructor disabled it
    points: float
    earned: Optional[float] = None


class AttemptResponse(BaseModel):
    id: str
    quiz_id: str
    student_id: str
    student_name: Optional[str] = None
    student_email: Optional[str] = None
    attempt_number: int
    status: Literal["in_progress", "submitted", "expired"]
    started_at: datetime
    deadline: Optional[datetime] = None
    submitted_at: Optional[datetime] = None
    score: Optional[float] = None
    max_score: float
    results: Optional[list[QuestionResult]] = None
