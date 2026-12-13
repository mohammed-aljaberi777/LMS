"""
Grading models (shared across the Grades feature).

Step 1 — university-wide grading settings managed by the admin:
  - the letter-grade scale used by every course
  - the pass mark
"""

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator


class GradeScaleEntry(BaseModel):
    """One row of a letter-grade scale, e.g. {"letter": "B+", "min_percent": 85}."""

    letter: str = Field(..., min_length=1, max_length=3)
    min_percent: float = Field(..., ge=0, le=100)
    # GPA points for this letter (e.g. A = 4.0). Optional now; used in Phase 3.
    points: Optional[float] = Field(None, ge=0, le=10)

    @field_validator("letter")
    @classmethod
    def _clean_letter(cls, v: str) -> str:
        v = v.strip().upper()
        if not v:
            raise ValueError("Letter cannot be empty.")
        return v


def validate_scale(scale: list[GradeScaleEntry]) -> list[GradeScaleEntry]:
    """
    Rules for any letter-grade scale:
      - 2 to 20 rows
      - letters are unique
      - thresholds are unique
      - exactly one row starts at 0% (so every percentage maps to a letter)
    Returns the scale sorted from highest threshold to lowest.
    """
    if not 2 <= len(scale) <= 20:
        raise ValueError("A grading scale must have between 2 and 20 letters.")

    letters = [e.letter for e in scale]
    if len(set(letters)) != len(letters):
        raise ValueError("Each letter can appear only once in the scale.")

    mins = [round(e.min_percent, 2) for e in scale]
    if len(set(mins)) != len(mins):
        raise ValueError("Two letters cannot start at the same percentage.")

    if 0 not in mins:
        raise ValueError("The lowest letter (e.g. F) must start at 0%.")

    return sorted(scale, key=lambda e: e.min_percent, reverse=True)


class GradingSettingsUpdate(BaseModel):
    """Body of PUT /grading-settings (admin)."""

    scale: list[GradeScaleEntry]
    pass_mark: float = Field(..., gt=0, le=100)

    @field_validator("scale")
    @classmethod
    def _check_scale(cls, v: list[GradeScaleEntry]) -> list[GradeScaleEntry]:
        return validate_scale(v)


class GradingSettingsResponse(BaseModel):
    scale: list[GradeScaleEntry]
    pass_mark: float
    updated_at: Optional[datetime] = None
    updated_by_name: Optional[str] = None
    is_default: bool = False  # True = admin never saved; built-in defaults shown


# ============================================================
# Step 2 — Course gradebook configuration
# ============================================================

ComponentSource = Literal["manual", "assignments", "project"]
AssignmentMethod = Literal["equal", "points"]
GradebookStatus = Literal["not_configured", "draft", "published"]


class ComponentIn(BaseModel):
    """
    One assessment item, e.g. "Midterm 25% out of 50".
      - manual:      paper exams/quizzes — the teacher types the marks
      - assignments: marks are pulled from the course's online assignments
    """

    id: Optional[str] = None  # existing component id (kept) — new rows send None
    name: str = Field(..., min_length=1, max_length=60)
    category: Optional[str] = Field(None, max_length=30)
    weight: float = Field(..., gt=0, le=100)
    max_score: float = Field(..., gt=0, le=1000)
    source: ComponentSource = "manual"
    assignment_ids: list[str] = Field(default_factory=list)
    project_id: Optional[str] = None  # source == "project": marks come from that project (× peer share)
    # equal  = average of each assignment's percentage (every assignment counts the same)
    # points = total points earned / total points possible (bigger assignments count more)
    assignment_method: AssignmentMethod = "equal"

    @field_validator("name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Component name cannot be empty.")
        return v

    @field_validator("category")
    @classmethod
    def _clean_category(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        v = " ".join(v.split())
        return v or None

    @model_validator(mode="after")
    def _check_source(self) -> "ComponentIn":
        if self.source == "assignments":
            if not self.assignment_ids:
                raise ValueError(f"'{self.name}': choose at least one assignment to link.")
            if len(set(self.assignment_ids)) != len(self.assignment_ids):
                raise ValueError(f"'{self.name}': the same assignment is selected twice.")
        else:
            self.assignment_ids = []  # only assignment items carry assignment links
        if self.source == "project":
            if not self.project_id:
                raise ValueError(f"'{self.name}': choose the project to link.")
        else:
            self.project_id = None
        return self


class GradebookConfigUpdate(BaseModel):
    """Body of PUT /courses/{course_id}/gradebook/config (course owner)."""

    components: list[ComponentIn] = Field(..., min_length=1, max_length=30)
    # Set to true after the teacher confirms a change that deletes entered marks.
    confirm_destructive: bool = False

    @model_validator(mode="after")
    def _check(self) -> "GradebookConfigUpdate":
        # 1) Weights must add up to exactly 100%.
        total = round(sum(c.weight for c in self.components), 2)
        if abs(total - 100) > 0.01:
            raise ValueError(f"Weights must add up to 100% (currently {total:g}%).")

        # 2) Unique names (case-insensitive).
        names = [c.name.lower() for c in self.components]
        if len(set(names)) != len(names):
            raise ValueError("Two assessment items have the same name.")

        # 3) An assignment can feed only ONE component (no double counting).
        linked = [a for c in self.components for a in c.assignment_ids]
        if len(set(linked)) != len(linked):
            raise ValueError("An assignment can be linked to only one assessment item.")
        projects = [c.project_id for c in self.components if c.project_id]
        if len(set(projects)) != len(projects):
            raise ValueError("A project can be linked to only one assessment item.")
        return self


class ComponentOut(BaseModel):
    id: str
    name: str
    category: Optional[str] = None
    weight: float
    max_score: float
    source: ComponentSource
    assignment_ids: list[str] = []
    project_id: Optional[str] = None
    assignment_method: AssignmentMethod = "equal"
    is_published: bool = False
    has_grades: bool = False  # teacher already typed marks for this item


class GradebookConfigResponse(BaseModel):
    course_id: str
    course_title: str
    status: GradebookStatus
    components: list[ComponentOut]
    weights_total: float
    # Every course uses the university scale (managed by the admin).
    effective_scale: list[GradeScaleEntry]
    effective_pass_mark: float
    student_count: int
    can_edit: bool
    updated_at: Optional[datetime] = None


# ============================================================
# Step 3 — Grade entry
# ============================================================

CellSource = Literal["manual", "linked", "override"]


class ChangeOut(BaseModel):
    """
    One recorded change to a mark (or result) that students could already see.
    Drafts are never recorded — only published marks and admin corrections.
    """

    old_value: Optional[str] = None
    new_value: Optional[str] = None
    reason: Optional[str] = None
    changed_at: datetime
    actor_name: Optional[str] = None   # hidden from students
    actor_role: Optional[str] = None   # "instructor" | "admin"


class CellOut(BaseModel):
    """One cell of the grade table (student × assessment item)."""

    value: Optional[float] = None
    excused: bool = False
    source: CellSource = "manual"
    auto_value: Optional[float] = None  # linked items: what the assignments give
    pending: int = 0                    # linked: assignments not due yet
    ungraded: int = 0                   # linked: submitted but not graded yet
    reason: Optional[str] = None        # why the teacher overrode / excused a linked item
    history: list[ChangeOut] = Field(default_factory=list)  # newest first (never stored in the snapshot)


class ResultOut(BaseModel):
    final_percent: Optional[float] = None   # only when every item has a mark
    current_percent: Optional[float] = None  # over the items marked so far
    earned_points: float = 0                 # e.g. 42 (out of 100) so far
    letter: Optional[str] = None
    complete: bool = False
    missing_count: int = 0
    all_excused: bool = False
    ng: bool = False                         # exceeded the absence limit → letter "NG", not passed


class StudentRow(BaseModel):
    student_id: str
    name: str
    email: str
    cells: dict[str, CellOut]
    result: ResultOut
    incomplete: bool = False            # "I" — result finalised later by the admin
    incomplete_reason: Optional[str] = None
    late_enrollment: bool = False       # enrolled after final grades were published
    result_history: list[ChangeOut] = Field(default_factory=list)  # admin corrections of the final result


class GradebookResponse(BaseModel):
    course_id: str
    course_title: str
    status: GradebookStatus
    can_edit: bool
    components: list[ComponentOut]
    scale: list[GradeScaleEntry]
    pass_mark: float
    students: list[StudentRow]
    complete_count: int
    published_at: Optional[datetime] = None


class GradeChange(BaseModel):
    """
    One cell edit.
      value=None, excused=False -> clear the cell (linked items go back to automatic)
      excused=True              -> excused (weight shared by the other items)
    """

    student_id: str
    component_id: str
    value: Optional[float] = Field(None, ge=0)
    excused: bool = False
    reason: Optional[str] = Field(None, max_length=300)


class GradeChangesRequest(BaseModel):
    changes: list[GradeChange] = Field(..., min_length=1, max_length=5000)


class ImportPreview(BaseModel):
    """Result of parsing a CSV — nothing is saved until the teacher confirms."""

    changes: list[GradeChange]
    matched_students: int
    issues: list[str]


# ============================================================
# Step 5 — Review & Publish
# ============================================================

class ComponentPublishRequest(BaseModel):
    publish: bool  # true = students can see this item's marks


class IncompleteRequest(BaseModel):
    incomplete: bool
    reason: Optional[str] = Field(None, max_length=300)


class ReviewIssue(BaseModel):
    student_id: str
    name: str
    kind: Literal["missing", "ungraded", "pending"]
    items: list[str]  # item names involved


class ReviewRow(BaseModel):
    student_id: str
    name: str
    email: str
    final_percent: Optional[float] = None
    letter: Optional[str] = None
    passed: Optional[bool] = None
    incomplete: bool = False


class ReviewResponse(BaseModel):
    status: GradebookStatus
    ready: bool
    blockers: list[str]          # human sentences, e.g. "3 students are missing marks"
    issues: list[ReviewIssue]
    students_total: int
    complete_count: int
    incomplete_count: int
    average: Optional[float] = None
    pass_count: int
    fail_count: int
    pass_mark: float
    distribution: dict[str, int]  # letter -> number of students
    rows: list[ReviewRow]
    published_at: Optional[datetime] = None
    published_by_name: Optional[str] = None


class PublishRequest(BaseModel):
    confirm: bool  # the teacher ticked "I understand results become official and locked"


# ============================================================
# Step 6 — Student view (My Grades)
# ============================================================

MyItemStatus = Literal["graded", "excused", "not_graded", "hidden"]


class MyItem(BaseModel):
    """One assessment item as the STUDENT sees it."""

    id: str
    name: str
    category: Optional[str] = None
    weight: float
    max_score: float
    source: ComponentSource
    status: MyItemStatus          # hidden = the teacher hasn't shown this item yet
    value: Optional[float] = None  # only when status == "graded"
    history: list[ChangeOut] = Field(default_factory=list)  # changes after it was shown to me


class MyResult(BaseModel):
    """The OFFICIAL result — only exists after the teacher publishes final grades."""

    final_percent: Optional[float] = None
    letter: Optional[str] = None
    passed: Optional[bool] = None
    incomplete: bool = False
    published_at: Optional[datetime] = None
    history: list[ChangeOut] = Field(default_factory=list)  # corrections after publishing


class MyCourseGrades(BaseModel):
    course_id: str
    course_title: str
    instructor_name: Optional[str] = None
    status: GradebookStatus
    items: list[MyItem]
    result: Optional[MyResult] = None
    scale: list[GradeScaleEntry]
    pass_mark: float
    visible_count: int
    total_count: int


class MyGradeSummary(BaseModel):
    """One card on the student's Grades page."""

    course_id: str
    course_title: str
    thumbnail_url: Optional[str] = None
    status: GradebookStatus
    visible_count: int
    total_count: int
    result: Optional[MyResult] = None


# ============================================================
# Step 7 — Admin corrections after publishing
# ============================================================

class AdminGradebookSummary(BaseModel):
    course_id: str
    course_title: str
    instructor_name: Optional[str] = None
    published_at: Optional[datetime] = None
    student_count: int
    incomplete_count: int


class CorrectionCell(BaseModel):
    component_id: str
    value: Optional[float] = Field(None, ge=0)
    excused: bool = False


class CorrectionRequest(BaseModel):
    """Admin correction of ONE student's published marks. A reason is mandatory."""

    cells: list[CorrectionCell] = Field(..., min_length=1, max_length=30)
    reason: str = Field(..., min_length=5, max_length=300)

    @field_validator("reason")
    @classmethod
    def _clean_reason(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 5:
            raise ValueError("Give a clear reason (at least 5 characters).")
        return v


# ============================================================
# Step 10 — Teacher analytics
# ============================================================

class ComponentStats(BaseModel):
    id: str
    name: str
    category: Optional[str] = None
    weight: float
    max_score: float
    average_pct: Optional[float] = None   # class average as % of the max score
    highest: Optional[float] = None       # raw marks
    lowest: Optional[float] = None
    graded_count: int
    missing_count: int
    excused_count: int
    below_pass_count: int                 # students under the pass mark on this item


class AtRiskStudent(BaseModel):
    student_id: str
    name: str
    email: str
    percent: Optional[float] = None       # final, or "so far" when marks are missing
    is_partial: bool
    max_reachable: Optional[float] = None  # best possible final if remaining marks were perfect
    cannot_pass: bool = False


class AnalyticsResponse(BaseModel):
    status: GradebookStatus
    pass_mark: float
    students_total: int
    counted_students: int          # students with at least one mark (not Incomplete)
    partial_count: int             # of those, how many are still missing marks
    incomplete_count: int
    average: Optional[float] = None
    median: Optional[float] = None
    highest: Optional[float] = None
    lowest: Optional[float] = None
    pass_count: int
    fail_count: int
    pass_rate: Optional[float] = None
    fail_rate: Optional[float] = None
    letter_distribution: list[dict[str, Any]]   # [{letter, count, failing}] in scale order
    histogram: list[dict[str, Any]]             # [{range: "80–89", count}]
    components: list[ComponentStats]
    at_risk: list[AtRiskStudent]


class CorrectionLogEntry(BaseModel):
    """Admin: one row of the recent-corrections list."""

    course_id: str
    course_title: str
    student_name: Optional[str] = None
    item: Optional[str] = None          # None = the overall result
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    reason: Optional[str] = None
    action: str
    actor_name: Optional[str] = None
    changed_at: datetime


class GradebookSummary(BaseModel):
    """One card on the teacher's Grades home page."""

    course_id: str
    course_title: str
    thumbnail_url: Optional[str] = None
    status: GradebookStatus
    component_count: int
    student_count: int
    updated_at: Optional[datetime] = None
