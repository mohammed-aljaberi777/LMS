"""
Course projects (individual, pairs or groups) — models.

Step A1: the project itself + its milestones.
  - Team size min..max:  1..1 = individual, 2..2 = pairs, 3..5 = groups, ...
  - Formation: students choose ("self"), teacher assigns ("teacher"), or random.
  - Topics (optional, can be combined):
      * the teacher lists topics; picking opens at a set time; each topic has a
        capacity (1 = only one team, 2+ = can be repeated) — set in step A3;
      * teams may propose their own idea — the teacher must approve it, and a
        team can't submit any milestone until its topic is approved.
  - Milestones: e.g. Proposal → Progress report → Final submission.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

TeamFormation = Literal["self", "teacher", "random"]


class MilestoneIn(BaseModel):
    id: Optional[str] = None  # existing milestone id (kept on edit); None = new
    title: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=1000)
    due_date: datetime
    max_points: float = Field(100, gt=0, le=1000)

    @field_validator("title")
    @classmethod
    def _clean_title(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Milestone title cannot be empty.")
        return v


class _ProjectFields(BaseModel):
    """Shared validation for create + full edit."""

    title: str = Field(..., min_length=3, max_length=120)
    description: str = Field(..., min_length=1, max_length=5000)
    team_min: int = Field(1, ge=1, le=10)
    team_max: int = Field(1, ge=1, le=10)
    formation: TeamFormation = "self"
    teams_lock_at: Optional[datetime] = None  # after this, teams can't change
    topics_enabled: bool = False
    topics_open_at: Optional[datetime] = None  # topic race starts at this moment
    allow_custom_topics: bool = False          # teams can propose their own idea (needs approval)
    ideas_close_at: Optional[datetime] = None  # last moment to send an own idea (must be before the race)
    milestones: list[MilestoneIn] = Field(..., min_length=1, max_length=10)

    @model_validator(mode="after")
    def _check(self):
        if self.team_max < self.team_min:
            raise ValueError("Maximum team size can't be smaller than the minimum.")
        if self.team_max == 1:
            self.formation = "self"  # individual: everyone is their own team
        titles = [m.title.lower() for m in self.milestones]
        if len(set(titles)) != len(titles):
            raise ValueError("Two milestones have the same title.")
        if not self.topics_enabled:
            self.topics_open_at = None
        if not self.allow_custom_topics:
            self.ideas_close_at = None
        # Ideas are reviewed BEFORE the race, so nobody loses the race while waiting.
        if self.ideas_close_at and self.topics_open_at and self.ideas_close_at > self.topics_open_at:
            raise ValueError("The deadline for own ideas must be before the topic race starts.")
        return self


class ProjectCreate(_ProjectFields):
    is_published: bool = False


class ProjectUpdate(_ProjectFields):
    """PATCH sends the full project (simpler + keeps milestone ids)."""

    is_published: bool = False


# ============================================================
# Step A2 — Teams
# ============================================================

class TeamCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=50)

    @field_validator("name")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Team name must be at least 2 characters.")
        return v


class TeamJoin(BaseModel):
    invite_code: str = Field(..., min_length=4, max_length=12)


class TeacherTeamCreate(TeamCreate):
    member_ids: list[str] = Field(default_factory=list, max_length=10)


class MoveStudent(BaseModel):
    student_id: str
    team_id: Optional[str] = None  # None = remove from any team (unassigned)
    allow_over_max: bool = False   # teacher confirmed: add a leftover student to a full team


class RandomizeTeams(BaseModel):
    """
    What to do with students who don't make a full team:
      full        only full-size teams; leftovers stay unassigned (the teacher decides)
      plus_one    leftovers join random teams, at most ONE extra member per team
      small_team  leftovers form one smaller team (a single leftover joins a team instead)
    Old clients may still send {"overflow": true} → plus_one.
    """
    mode: Literal["full", "plus_one", "small_team"] = "full"
    overflow: Optional[bool] = None

    @model_validator(mode="after")
    def _legacy(self):
        if self.overflow and self.mode == "full":
            self.mode = "plus_one"
        return self


class LockTeams(BaseModel):
    locked: bool


class TeamRoles(BaseModel):
    """Change the leader and/or the submitter (leader of the team, or the teacher)."""
    leader_id: Optional[str] = None
    submitter_id: Optional[str] = None


class TeamMemberOut(BaseModel):
    id: str
    name: str
    email: str
    is_leader: bool
    is_submitter: bool = False


class TeamOut(BaseModel):
    id: str
    name: str
    members: list[TeamMemberOut]
    member_count: int
    is_full: bool
    below_min: bool
    invite_code: Optional[str] = None  # only for members (self-formed teams) and the teacher


class StudentOut(BaseModel):
    id: str
    name: str
    email: str


class TeamsResponse(BaseModel):
    project_id: str
    is_individual: bool
    formation: TeamFormation
    team_min: int
    team_max: int
    locked: bool
    lock_reason: Optional[str] = None
    can_manage: bool
    can_self_organize: bool         # student may create / join / leave right now
    my_team_id: Optional[str] = None
    teams: list[TeamOut]
    unassigned: list[StudentOut] = []  # teacher only


# ============================================================
# Step A3 — Topics (race + own ideas)
# ============================================================

class TopicIn(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = Field(None, max_length=1000)
    capacity: int = Field(1, ge=1, le=50)  # how many teams may take it (1 = exclusive)

    @field_validator("title")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Topic title must be at least 2 characters.")
        return v


class TopicsBulkCreate(BaseModel):
    topics: list[TopicIn] = Field(..., min_length=1, max_length=100)


class TopicUpdate(TopicIn):
    pass


class ProposalIn(BaseModel):
    title: str = Field(..., min_length=3, max_length=120)
    description: str = Field(..., min_length=10, max_length=2000)


class ProposalReview(BaseModel):
    approve: bool
    comment: Optional[str] = Field(None, max_length=1000)


class LockTopics(BaseModel):
    locked: bool


class TopicOut(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    capacity: int
    taken_count: int
    spots_left: int
    taken_by: list[str]       # team names
    is_mine: bool


class ProposalOut(BaseModel):
    id: str
    title: str
    description: str
    status: Literal["pending", "approved", "rejected", "withdrawn"]
    review_comment: Optional[str] = None
    team_id: str
    team_name: str
    created_at: datetime
    reviewed_at: Optional[datetime] = None


class MyTopicOut(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    kind: Literal["listed", "proposal"]


class TopicsResponse(BaseModel):
    project_id: str
    topics_enabled: bool
    allow_custom_topics: bool
    is_open: bool                 # race started (or no start time)
    opens_at: Optional[datetime] = None
    ideas_close_at: Optional[datetime] = None
    ideas_closed: bool = False    # the deadline for own ideas has passed
    pending_ideas: int = 0        # teacher: ideas waiting for review
    server_now: datetime          # lets the browser fix its clock for the countdown
    locked: bool                  # teacher froze topic choices
    can_manage: bool
    my_team_id: Optional[str] = None
    my_team_name: Optional[str] = None
    is_leader: bool = False       # only the leader sends / withdraws the team's own idea
    my_topic: Optional[MyTopicOut] = None
    my_proposals: list[ProposalOut] = []
    can_claim: bool               # student: has a team, no topic, race open, not locked
    can_propose: bool
    topics: list[TopicOut]
    proposals: list[ProposalOut] = []        # teacher: every proposal
    teams_without_topic: list[str] = []      # teacher: team names


# ============================================================
# Step A4 — Milestone submissions
# ============================================================

class SubFileOut(BaseModel):
    id: str
    filename: str
    size: int


class SubmissionOut(BaseModel):
    id: str
    team_id: str
    team_name: str
    milestone_id: str
    files: list[SubFileOut]
    note: Optional[str] = None
    submitted_by_name: Optional[str] = None
    submitted_at: datetime
    is_late: bool
    version: int
    grade: Optional[float] = None
    feedback: Optional[str] = None
    graded_at: Optional[datetime] = None
    no_submission: bool = False  # teacher graded a team that never submitted
    rubric_scores: Optional[dict[str, float]] = None


MilestoneState = Literal["open", "submitted", "late", "graded", "overdue"]


class MilestoneStatusOut(BaseModel):
    milestone: "MilestoneOut"
    state: MilestoneState
    submission: Optional[SubmissionOut] = None
    can_submit: bool
    blocked_reason: Optional[str] = None


class MySubmissionsResponse(BaseModel):
    team_id: Optional[str] = None
    team_name: Optional[str] = None
    topic_title: Optional[str] = None
    requires_topic: bool
    submitter_name: Optional[str] = None  # the one member who uploads for the team
    is_submitter: bool = False
    milestones: list[MilestoneStatusOut]
    earned_points: float = 0      # sum of grades received so far
    graded_max_points: float = 0  # max points of the milestones graded so far
    total_max_points: float = 0   # max points of the whole project


class TeamSubmissionsRow(BaseModel):
    team_id: str
    team_name: str
    members: list[str]
    topic_title: Optional[str] = None
    cells: dict[str, Optional[SubmissionOut]]  # milestone_id -> submission
    earned_points: float = 0
    graded_count: int = 0


class TeacherSubmissionsResponse(BaseModel):
    milestones: list["MilestoneOut"]
    teams: list[TeamSubmissionsRow]
    total_max_points: float = 0


class ProjectGradeIn(BaseModel):
    """Grade a team's milestone (works even when the team submitted nothing)."""

    grade: float = Field(..., ge=0)
    feedback: Optional[str] = Field(None, max_length=2000)
    # criterion_id -> points. Required when the milestone has a rubric; the grade
    # is then calculated on the server from these (the "grade" field is ignored).
    rubric_scores: Optional[dict[str, float]] = None


# ============================================================
# Step B1 — Peer evaluation
# ============================================================

PEER_CRITERIA = ("contribution", "communication", "reliability")


class PeerRoundCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=80)
    closes_at: datetime


class PeerRoundState(BaseModel):
    closed: bool


class PeerScores(BaseModel):
    contribution: int = Field(..., ge=1, le=5)
    communication: int = Field(..., ge=1, le=5)
    reliability: int = Field(..., ge=1, le=5)


class PeerReviewIn(BaseModel):
    ratee_id: str
    scores: PeerScores
    comment: Optional[str] = Field(None, max_length=1000)  # visible to the teacher only


class PeerReviewsSubmit(BaseModel):
    reviews: list[PeerReviewIn] = Field(..., min_length=1, max_length=10)


class AdjustmentIn(BaseModel):
    factor: float = Field(..., ge=0, le=1.5)  # 1.0 = team grade unchanged
    reason: Optional[str] = Field(None, max_length=300)


class PeerRoundOut(BaseModel):
    id: str
    title: str
    closes_at: datetime
    is_open: bool
    closed_manually: bool


class MyPeerTarget(BaseModel):
    student_id: str
    name: str
    scores: Optional[PeerScores] = None   # what *I* gave (only my own ratings)
    comment: Optional[str] = None


class MyPeerRound(BaseModel):
    round: PeerRoundOut
    teammates: list[MyPeerTarget]
    completed: bool


class MyPeerResponse(BaseModel):
    is_individual: bool
    has_team: bool
    rounds: list[MyPeerRound]


class PeerComment(BaseModel):
    rater_name: str
    comment: str


class PeerStudentResult(BaseModel):
    student_id: str
    name: str
    averages: dict[str, Optional[float]]   # per criterion
    overall: Optional[float] = None
    ratings_received: int
    expected_ratings: int
    reviewed_others: bool                  # did this student submit their own ratings?
    suggested_factor: Optional[float] = None
    factor: float = 1.0                    # applied adjustment
    factor_reason: Optional[str] = None
    flag: Optional[Literal["low_contribution", "high_contribution"]] = None
    comments: list[PeerComment]
    individual_points: Optional[float] = None  # team points × factor (capped at the max)


class PeerTeamResult(BaseModel):
    team_id: str
    team_name: str
    team_average: Optional[float] = None
    team_points: float
    students: list[PeerStudentResult]


class PeerResultsResponse(BaseModel):
    rounds: list[PeerRoundOut]
    round_id: Optional[str] = None
    total_max_points: float
    teams: list[PeerTeamResult]


# ============================================================
# Step B2 — Rubrics
# ============================================================

class RubricLevel(BaseModel):
    label: str = Field(..., min_length=1, max_length=40)
    points: float = Field(..., ge=0)
    description: Optional[str] = Field(None, max_length=300)


class RubricCriterion(BaseModel):
    id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    max_points: float = Field(..., gt=0, le=1000)
    levels: list[RubricLevel] = Field(..., min_length=1, max_length=6)

    @model_validator(mode="after")
    def _check(self):
        for lv in self.levels:
            if lv.points > self.max_points:
                raise ValueError(f"'{self.title}': level '{lv.label}' gives more than {self.max_points:g} points.")
        labels = [lv.label.strip().lower() for lv in self.levels]
        if len(set(labels)) != len(labels):
            raise ValueError(f"'{self.title}': two levels have the same name.")
        self.levels = sorted(self.levels, key=lambda lv: lv.points, reverse=True)
        return self


class RubricIn(BaseModel):
    """Empty list = remove the rubric."""

    criteria: list[RubricCriterion] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def _check(self):
        titles = [c.title.strip().lower() for c in self.criteria]
        if len(set(titles)) != len(titles):
            raise ValueError("Two criteria have the same name.")
        return self


class MilestoneOut(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    due_date: datetime
    max_points: float
    rubric: Optional[list[RubricCriterion]] = None  # total of criteria = max_points


class ProjectResponse(BaseModel):
    id: str
    course_id: str
    course_title: str
    title: str
    description: str
    team_min: int
    team_max: int
    is_individual: bool
    formation: TeamFormation
    teams_lock_at: Optional[datetime] = None
    topics_enabled: bool
    topics_open_at: Optional[datetime] = None
    allow_custom_topics: bool = False
    ideas_close_at: Optional[datetime] = None
    requires_topic: bool = False  # true if topics are used at all → approved topic needed before submitting
    milestones: list[MilestoneOut]
    is_published: bool
    created_at: datetime
    published_at: Optional[datetime] = None
    can_manage: bool  # the course owner


# Resolve forward references used before MilestoneOut was defined.
MilestoneStatusOut.model_rebuild()
TeacherSubmissionsResponse.model_rebuild()
