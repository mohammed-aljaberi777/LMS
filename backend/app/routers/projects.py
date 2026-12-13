"""
Course projects.

Step A1 — project + milestones:
  POST   /courses/{course_id}/projects -> owner: create (draft or published)
  GET    /courses/{course_id}/projects -> owner/admin: all; enrolled students: published only
  GET    /projects/{project_id}        -> same visibility rules
  PATCH  /projects/{project_id}        -> owner: edit / publish / unpublish
  DELETE /projects/{project_id}        -> owner: delete the project and everything in it

Rules enforced on the server:
  - Only the instructor who owns the course manages its projects.
  - Students never see draft projects.
  - A milestone that already has submissions can't be removed.

Step A2 — teams:
  GET    /projects/{id}/teams                  -> teacher: all teams + unassigned; student: my team + others
  POST   /projects/{id}/teams                  -> student creates a team (self-formed projects)
  POST   /projects/{id}/teams/join             -> student joins with an invite code
  POST   /project-teams/{team_id}/leave        -> student leaves (before the lock)
  PATCH  /project-teams/{team_id}              -> rename (leader or teacher)
  POST   /project-teams/{team_id}/new-code     -> new invite code (leader)
  POST   /projects/{id}/teams/manage           -> teacher creates a team with members
  POST   /projects/{id}/teams/move             -> teacher moves a student (or unassigns)
  POST   /projects/{id}/teams/randomize        -> teacher places every unassigned student randomly
  POST   /projects/{id}/teams/lock             -> teacher locks / unlocks teams
  DELETE /project-teams/{team_id}              -> teacher deletes a team

Step A3 — topics:
  GET    /projects/{id}/topics                 -> topics + race state (+ proposals for the teacher)
  POST   /projects/{id}/topics                 -> teacher adds topics (title, description, capacity)
  PATCH  /project-topics/{topic_id}            -> teacher edits a topic
  DELETE /project-topics/{topic_id}            -> teacher deletes a topic nobody took
  POST   /projects/{id}/topics/lock            -> teacher freezes / unfreezes topic choices
  POST   /project-topics/{topic_id}/claim      -> student claims a topic for their team (atomic)
  POST   /projects/{id}/topics/release         -> student gives back their listed topic
  POST   /projects/{id}/proposals              -> student proposes their own idea
  POST   /project-topics/{topic_id}/withdraw   -> student withdraws a pending proposal
  POST   /project-topics/{topic_id}/review     -> teacher approves / rejects a proposal

Step A4 — milestone submissions:
  POST /projects/{id}/milestones/{mid}/submit         -> any team member uploads files (+ note) for the team
  GET  /projects/{id}/submissions/mine                -> student: my team's status for every milestone
  GET  /projects/{id}/submissions                     -> teacher: every team × every milestone
  GET  /project-submissions/{sid}/files/{file_id}     -> download (team members, teacher, admin)
  Rules: approved topic required (if the project uses topics) · resubmit until the due date,
  never after grading · late first submissions are accepted but flagged.

Step A5 — grading:
  PUT  /projects/{id}/teams/{team_id}/milestones/{mid}/grade -> teacher grades (+ feedback); every member is notified.
       Works without a submission too (e.g. 0 for missing work). Re-grading overwrites.
       With a rubric, the grade is the SUM of the criteria (computed on the server).

Step B2 — rubrics:
  PUT  /projects/{id}/milestones/{mid}/rubric -> teacher sets / removes a milestone's rubric
       (locked once anyone was graded on that milestone; its total becomes the max points)

Step B1 — peer evaluation (anonymous: students only ever see their OWN ratings):
  POST /projects/{id}/peer-rounds                    -> teacher opens a review round (title + deadline)
  POST /projects/{id}/peer-rounds/{rid}/state        -> teacher closes / reopens a round
  GET  /projects/{id}/peer-review                    -> student: my teammates + what I gave
  PUT  /projects/{id}/peer-rounds/{rid}/reviews      -> student rates every teammate (1–5 × 3 criteria)
  GET  /projects/{id}/peer-review/results            -> teacher: averages, contribution factor, comments
  PUT  /projects/{id}/students/{sid}/adjustment      -> teacher sets a student's individual factor

Concurrency guarantees (enforced by MongoDB, not by the UI):
  - one team per student per project  → unique index on (project_id, student_id)
  - a team never exceeds its maximum  → atomic "$inc member_count only if < max"
  - a topic never exceeds its capacity → atomic "$inc taken_count only if < capacity"
  - a team holds at most ONE topic     → atomic "set topic_id only if it is empty"
"""

import os
import random
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.services.email import app_link, queue_many, render
from app.services.trash import linked_in_gradebook, move_to_trash

from app.core.dependencies import get_current_user, require_instructor
from app.database import (
    project_peer_reviews_collection,
    courses_collection,
    enrollments_collection,
    users_collection,
    project_memberships_collection,
    project_submissions_collection,
    project_teams_collection,
    project_topics_collection,
    projects_collection,
)
from app.models.project import (
    RubricIn,
    PEER_CRITERIA,
    AdjustmentIn,
    MyPeerResponse,
    MyPeerRound,
    MyPeerTarget,
    PeerComment,
    PeerResultsResponse,
    PeerReviewsSubmit,
    PeerRoundCreate,
    PeerRoundOut,
    PeerRoundState,
    PeerScores,
    PeerStudentResult,
    PeerTeamResult,
    ProjectGradeIn,
    MilestoneStatusOut,
    MySubmissionsResponse,
    SubFileOut,
    SubmissionOut,
    TeacherSubmissionsResponse,
    TeamSubmissionsRow,
    LockTeams,
    LockTopics,
    MyTopicOut,
    ProposalIn,
    ProposalOut,
    ProposalReview,
    TopicOut,
    TopicsBulkCreate,
    TopicsResponse,
    TopicUpdate,
    MilestoneOut,
    MoveStudent,
    RandomizeTeams,
    TeamRoles,
    ProjectCreate,
    ProjectResponse,
    ProjectUpdate,
    StudentOut,
    TeacherTeamCreate,
    TeamCreate,
    TeamJoin,
    TeamMemberOut,
    TeamOut,
    TeamsResponse,
)
from app.routers.submissions import ALLOWED_SUBMISSION_TYPES
from app.services.notifications import notify_course_students, notify_user

router = APIRouter(tags=["projects"])


# ============================================================
# Helpers
# ============================================================

def _oid(raw: str, name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Invalid {name} format.")


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


async def _get_course_or_404(course_oid: ObjectId) -> dict[str, Any]:
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return course


async def _get_project_or_404(project_id: str) -> dict[str, Any]:
    project = await projects_collection.find_one({"_id": _oid(project_id, "project id")})
    if project is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found.")
    return project


def _is_owner(course: dict[str, Any], user: dict[str, Any]) -> bool:
    return course["instructor_id"] == user["_id"]


async def _is_enrolled(course_oid: ObjectId, user_oid: ObjectId) -> bool:
    return await enrollments_collection.find_one({"course_id": course_oid, "student_id": user_oid}) is not None


async def _require_view(project: dict[str, Any], course: dict[str, Any], user: dict[str, Any]) -> None:
    """Owner and admin see everything; enrolled students see published projects."""
    if _is_owner(course, user) or user["role"] == "admin":
        return
    if not await _is_enrolled(course["_id"], user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You're not enrolled in this course.")
    if not project.get("is_published"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found.")


def _require_owner(course: dict[str, Any], user: dict[str, Any]) -> None:
    if not _is_owner(course, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the instructor who teaches this course can manage its projects.")


def _build_milestones(payload_ms, old: list[dict[str, Any]]) -> list[dict[str, Any]]:
    old_by_id = {m["id"]: m for m in old}
    out = []
    for m in payload_ms:
        prev = old_by_id.get(m.id)
        doc = {
            "id": m.id if prev else uuid.uuid4().hex[:10],
            "title": m.title,
            "description": (m.description or "").strip() or None,
            "due_date": _utc(m.due_date),
            "max_points": m.max_points,
        }
        if prev and prev.get("rubric"):
            # Keep the rubric; its total stays the milestone's maximum.
            doc["rubric"] = prev["rubric"]
            doc["max_points"] = prev["max_points"]
        out.append(doc)
    return sorted(out, key=lambda m: m["due_date"])


def _to_response(p: dict[str, Any], course: dict[str, Any], user: dict[str, Any]) -> ProjectResponse:
    return ProjectResponse(
        id=str(p["_id"]),
        course_id=str(p["course_id"]),
        course_title=course["title"],
        title=p["title"],
        description=p["description"],
        team_min=p["team_min"],
        team_max=p["team_max"],
        is_individual=p["team_max"] == 1,
        formation=p["formation"],
        teams_lock_at=_utc(p.get("teams_lock_at")),
        topics_enabled=p.get("topics_enabled", False),
        topics_open_at=_utc(p.get("topics_open_at")),
        allow_custom_topics=p.get("allow_custom_topics", False),
        ideas_close_at=_utc(p.get("ideas_close_at")),
        requires_topic=p.get("topics_enabled", False) or p.get("allow_custom_topics", False),
        milestones=[MilestoneOut(**{**m, "due_date": _utc(m["due_date"])}) for m in p.get("milestones", [])],
        is_published=p.get("is_published", False),
        created_at=_utc(p["created_at"]),
        published_at=_utc(p.get("published_at")),
        can_manage=_is_owner(course, user),
    )


async def _announce(project: dict[str, Any], course: dict[str, Any]) -> None:
    await notify_course_students(
        course["_id"], "new_project",
        f"New project in {course['title']}: {project['title']}",
        link=f"/projects/{project['_id']}",
    )


# ============================================================
# Endpoints
# ============================================================

@router.post(
    "/courses/{course_id}/projects",
    response_model=ProjectResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a project (course owner)",
)
async def create_project(
    course_id: str,
    payload: ProjectCreate,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> ProjectResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    _require_owner(course, user)
    now = datetime.now(timezone.utc)
    doc = {
        "course_id": course["_id"],
        "instructor_id": user["_id"],
        "title": payload.title.strip(),
        "description": payload.description.strip(),
        "team_min": payload.team_min,
        "team_max": payload.team_max,
        "formation": payload.formation,
        "teams_lock_at": _utc(payload.teams_lock_at),
        "topics_enabled": payload.topics_enabled,
        "topics_open_at": _utc(payload.topics_open_at),
        "allow_custom_topics": payload.allow_custom_topics,
        "ideas_close_at": _utc(payload.ideas_close_at),
        "milestones": _build_milestones(payload.milestones, []),
        "is_published": payload.is_published,
        "published_at": now if payload.is_published else None,
        "announced": payload.is_published,
        "created_at": now,
    }
    doc["_id"] = (await projects_collection.insert_one(doc)).inserted_id
    if payload.is_published:
        await _announce(doc, course)
    return _to_response(doc, course, user)


@router.get(
    "/courses/{course_id}/projects",
    response_model=list[ProjectResponse],
    summary="Projects of a course",
)
async def list_course_projects(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[ProjectResponse]:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    manage = _is_owner(course, user) or user["role"] == "admin"
    if not manage and not await _is_enrolled(course["_id"], user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You're not enrolled in this course.")
    query: dict[str, Any] = {"course_id": course["_id"]}
    if not manage:
        query["is_published"] = True
    docs = await projects_collection.find(query).sort("created_at", -1).to_list(None)
    return [_to_response(p, course, user) for p in docs]


@router.get(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    summary="One project",
)
async def get_project(
    project_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ProjectResponse:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    await _require_view(project, course, user)
    return _to_response(project, course, user)


@router.patch(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    summary="Edit / publish a project (course owner)",
)
async def update_project(
    project_id: str,
    payload: ProjectUpdate,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> ProjectResponse:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    _require_owner(course, user)

    milestones = _build_milestones(payload.milestones, project.get("milestones", []))
    removed = {m["id"] for m in project.get("milestones", [])} - {m["id"] for m in milestones}
    if removed and await project_submissions_collection.find_one(
        {"project_id": project["_id"], "milestone_id": {"$in": list(removed)}}, {"_id": 1}
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "A milestone that already has submissions can't be removed.")

    # Team size can't shrink below a team that already exists.
    if payload.team_max < project["team_max"]:
        biggest = await project_memberships_collection.aggregate([
            {"$match": {"project_id": project["_id"]}},
            {"$group": {"_id": "$team_id", "n": {"$sum": 1}}},
            {"$sort": {"n": -1}}, {"$limit": 1},
        ]).to_list(1)
        if biggest and biggest[0]["n"] > payload.team_max:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"A team already has {biggest[0]['n']} members — the maximum can't be lower than that.",
            )

    now = datetime.now(timezone.utc)
    first_publish = payload.is_published and not project.get("is_published")
    update = {
        "title": payload.title.strip(),
        "description": payload.description.strip(),
        "team_min": payload.team_min,
        "team_max": payload.team_max,
        "formation": payload.formation,
        "teams_lock_at": _utc(payload.teams_lock_at),
        "topics_enabled": payload.topics_enabled,
        "topics_open_at": _utc(payload.topics_open_at),
        "allow_custom_topics": payload.allow_custom_topics,
        "ideas_close_at": _utc(payload.ideas_close_at),
        "milestones": milestones,
        "is_published": payload.is_published,
        "updated_at": now,
    }
    if first_publish and not project.get("published_at"):
        update["published_at"] = now
    if _utc(project.get("teams_lock_at")) != update["teams_lock_at"]:
        update["teams_auto_assigned_at"] = None  # new deadline → auto-placement runs again at the new time
    if _utc(project.get("topics_open_at")) != update["topics_open_at"]:
        update["ideas_reminder_sent"] = False    # new race time → remind the teacher again before it
    await projects_collection.update_one({"_id": project["_id"]}, {"$set": update})
    project.update(update)
    if first_publish and not project.get("announced"):
        await _announce(project, course)
        await projects_collection.update_one({"_id": project["_id"]}, {"$set": {"announced": True}})
    return _to_response(project, course, user)


@router.delete(
    "/projects/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Move a project to the trash (course owner) — restorable",
)
async def delete_project(
    project_id: str,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    """Moves the project to the TRASH: teams, topics and submissions stay and come back with Restore."""
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    _require_owner(course, user)
    used_by = await linked_in_gradebook(course["_id"], project_id=str(project["_id"]))
    if used_by:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            f"The gradebook item \"{used_by}\" uses this project — unlink it in Grades first, otherwise final grades would change.")
    teams = await project_teams_collection.count_documents({"project_id": project["_id"]})
    subs = await project_submissions_collection.count_documents({"project_id": project["_id"], "no_submission": {"$ne": True}})
    await move_to_trash("project", project, user, course_id=course["_id"], title=project["title"],
                        owner_id=course["instructor_id"], summary=f"{teams} teams · {subs} submissions")



# ============================================================
# Step A2 — Teams
# ============================================================

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I confusion


def _new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))


def _lock_state(project: dict[str, Any]) -> tuple[bool, Optional[str]]:
    if project.get("teams_locked"):
        return True, "The teacher has locked the teams."
    lock_at = _utc(project.get("teams_lock_at"))
    if lock_at and datetime.now(timezone.utc) >= lock_at:
        return True, f"Teams locked on {lock_at:%d %b %Y %H:%M} UTC."
    return False, None


async def _enrolled_students(course_oid: ObjectId) -> list[dict[str, Any]]:
    ids = [e["student_id"] for e in await enrollments_collection.find({"course_id": course_oid}, {"student_id": 1}).to_list(None)]
    if not ids:
        return []
    users = await users_collection.find({"_id": {"$in": ids}}, {"name": 1, "email": 1}).to_list(None)
    return sorted(users, key=lambda u: (u.get("name") or "").lower())


async def _insert_team(project: dict[str, Any], name: str, creator: ObjectId, with_code: bool) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    for _ in range(5):  # retry on the (very rare) duplicate invite code
        doc = {
            "project_id": project["_id"], "course_id": project["course_id"], "name": name,
            "leader_id": None, "member_count": 0, "created_by": creator, "created_at": now, "topic_id": None,
        }
        if with_code:
            doc["invite_code"] = _new_code()
        try:
            doc["_id"] = (await project_teams_collection.insert_one(doc)).inserted_id
            return doc
        except DuplicateKeyError:
            continue
    raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Could not create the team, try again.")


async def _add_member(project: dict[str, Any], team: dict[str, Any], student_id: ObjectId, *,
                      enforce_max: bool = True, extra: int = 0) -> None:
    """
    Atomically take a seat, then record the membership.
      1) member_count += 1 ONLY IF member_count < team_max + extra   (no overfilling;
         extra=1 = the teacher allowed ONE member over the maximum, never more)
      2) insert membership — the unique index rejects a 2nd team in the same project
    If step 2 fails, step 1 is undone.
    """
    cond: dict[str, Any] = {"_id": team["_id"]}
    if enforce_max:
        cond["member_count"] = {"$lt": project["team_max"] + extra}
    seat = await project_teams_collection.update_one(cond, {"$inc": {"member_count": 1}})
    if seat.modified_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "This team is already full.")
    try:
        await project_memberships_collection.insert_one({
            "project_id": project["_id"], "team_id": team["_id"], "student_id": student_id,
            "joined_at": datetime.now(timezone.utc),
        })
    except DuplicateKeyError:
        await project_teams_collection.update_one({"_id": team["_id"]}, {"$inc": {"member_count": -1}})
        raise HTTPException(status.HTTP_409_CONFLICT, "Already in a team for this project.")
    # First member becomes the leader.
    await project_teams_collection.update_one({"_id": team["_id"], "leader_id": None}, {"$set": {"leader_id": student_id}})


async def _free_topic(team: dict[str, Any]) -> None:
    """A deleted team gives its listed topic back (one spot frees up for others)."""
    if team.get("topic_id"):
        await project_topics_collection.update_one(
            {"_id": team["topic_id"], "kind": "listed", "taken_count": {"$gt": 0}}, {"$inc": {"taken_count": -1}}
        )


def _submitter_id(team: dict[str, Any]) -> Optional[ObjectId]:
    """The member who uploads for the team. Not chosen yet → the leader."""
    return team.get("submitter_id") or team.get("leader_id")


async def _remove_member(team_id: ObjectId, student_id: ObjectId) -> None:
    """Remove a membership; hand over leadership; delete the team when it becomes empty."""
    res = await project_memberships_collection.delete_one({"team_id": team_id, "student_id": student_id})
    if res.deleted_count == 0:
        return
    team = await project_teams_collection.find_one_and_update(
        {"_id": team_id}, {"$inc": {"member_count": -1}}, return_document=True
    )
    if team is None:
        return
    if team["member_count"] <= 0:
        await _free_topic(team)
        await project_teams_collection.delete_one({"_id": team_id})
        return
    if team.get("submitter_id") == student_id:  # submissions go back to the leader
        await project_teams_collection.update_one({"_id": team_id}, {"$set": {"submitter_id": None}})
    if team.get("leader_id") == student_id:
        nxt = await project_memberships_collection.find_one({"team_id": team_id}, sort=[("joined_at", 1)])
        await project_teams_collection.update_one({"_id": team_id}, {"$set": {"leader_id": nxt["student_id"] if nxt else None}})


async def _ensure_individual_teams(project: dict[str, Any]) -> None:
    """Individual projects: every enrolled student gets a personal 'team of one'."""
    if project["team_max"] != 1:
        return
    students = await _enrolled_students(project["course_id"])
    have = {m["student_id"] for m in await project_memberships_collection.find({"project_id": project["_id"]}, {"student_id": 1}).to_list(None)}
    for s in students:
        if s["_id"] in have:
            continue
        team = await _insert_team(project, s.get("name") or "Student", s["_id"], with_code=False)
        try:
            await _add_member(project, team, s["_id"])
        except HTTPException:  # created concurrently by another request
            await project_teams_collection.delete_one({"_id": team["_id"], "member_count": 0})


async def _load_project_for(project_id: str, user: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    await _require_view(project, course, user)
    return project, course


async def _teams_response(project: dict[str, Any], course: dict[str, Any], user: dict[str, Any]) -> TeamsResponse:
    await _ensure_individual_teams(project)
    manage = _is_owner(course, user) or user["role"] == "admin"
    locked, reason = _lock_state(project)

    teams = await project_teams_collection.find({"project_id": project["_id"]}).sort("created_at", 1).to_list(None)
    members = await project_memberships_collection.find({"project_id": project["_id"]}).sort("joined_at", 1).to_list(None)
    users = {u["_id"]: u for u in await users_collection.find(
        {"_id": {"$in": [m["student_id"] for m in members]}}, {"name": 1, "email": 1}).to_list(None)}
    by_team: dict[ObjectId, list[dict[str, Any]]] = {}
    for m in members:
        by_team.setdefault(m["team_id"], []).append(m)
    my = next((m for m in members if m["student_id"] == user["_id"]), None)

    out: list[TeamOut] = []
    for t in teams:
        ms = by_team.get(t["_id"], [])
        is_member = my is not None and my["team_id"] == t["_id"]
        out.append(TeamOut(
            id=str(t["_id"]), name=t["name"],
            members=[TeamMemberOut(
                id=str(m["student_id"]),
                name=users.get(m["student_id"], {}).get("name", "Unknown"),
                email=users.get(m["student_id"], {}).get("email", "") if (manage or is_member) else "",
                is_leader=t.get("leader_id") == m["student_id"],
                is_submitter=_submitter_id(t) == m["student_id"],
            ) for m in ms],
            member_count=len(ms),
            is_full=len(ms) >= project["team_max"],
            below_min=len(ms) < project["team_min"],
            invite_code=t.get("invite_code") if (manage or is_member) else None,
        ))

    unassigned: list[StudentOut] = []
    if manage:
        assigned = {m["student_id"] for m in members}
        unassigned = [StudentOut(id=str(s["_id"]), name=s.get("name") or "", email=s.get("email") or "")
                      for s in await _enrolled_students(course["_id"]) if s["_id"] not in assigned]

    return TeamsResponse(
        project_id=str(project["_id"]),
        is_individual=project["team_max"] == 1,
        formation=project["formation"],
        team_min=project["team_min"], team_max=project["team_max"],
        locked=locked, lock_reason=reason,
        can_manage=manage,
        can_self_organize=(not manage and project["team_max"] > 1 and project["formation"] == "self" and not locked),
        my_team_id=str(my["team_id"]) if my else None,
        teams=out,
        unassigned=unassigned,
    )


def _require_student_self_org(project: dict[str, Any], course: dict[str, Any], user: dict[str, Any]) -> None:
    if project["team_max"] == 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is an individual project — no teams needed.")
    if project["formation"] != "self":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your teacher forms the teams for this project.")
    locked, reason = _lock_state(project)
    if locked:
        raise HTTPException(status.HTTP_409_CONFLICT, reason)


async def _require_enrolled_student(course: dict[str, Any], user: dict[str, Any]) -> None:
    if not await _is_enrolled(course["_id"], user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only students enrolled in this course can join teams.")


async def _team_or_404(team_id: str) -> dict[str, Any]:
    team = await project_teams_collection.find_one({"_id": _oid(team_id, "team id")})
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found.")
    return team


# ---------- read ----------

@router.get("/projects/{project_id}/teams", response_model=TeamsResponse, summary="Teams of a project")
async def list_teams(project_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    project, course = await _load_project_for(project_id, user)
    return await _teams_response(project, course, user)


# ---------- student actions ----------

@router.post("/projects/{project_id}/teams", response_model=TeamsResponse, status_code=status.HTTP_201_CREATED,
             summary="Student: create a team (you become the leader)")
async def create_team(project_id: str, payload: TeamCreate, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    project, course = await _load_project_for(project_id, user)
    await _require_enrolled_student(course, user)
    _require_student_self_org(project, course, user)
    if await project_memberships_collection.find_one({"project_id": project["_id"], "student_id": user["_id"]}):
        raise HTTPException(status.HTTP_409_CONFLICT, "You're already in a team — leave it first.")
    team = await _insert_team(project, payload.name, user["_id"], with_code=True)
    try:
        await _add_member(project, team, user["_id"])
    except HTTPException:
        await project_teams_collection.delete_one({"_id": team["_id"]})
        raise
    return await _teams_response(project, course, user)


@router.post("/projects/{project_id}/teams/join", response_model=TeamsResponse, summary="Student: join a team with its invite code")
async def join_team(project_id: str, payload: TeamJoin, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    project, course = await _load_project_for(project_id, user)
    await _require_enrolled_student(course, user)
    _require_student_self_org(project, course, user)
    team = await project_teams_collection.find_one({"project_id": project["_id"], "invite_code": payload.invite_code.strip().upper()})
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No team with this code in this project.")
    await _add_member(project, team, user["_id"])
    if team.get("leader_id") and team["leader_id"] != user["_id"]:
        await notify_user(team["leader_id"], "new_project", f"{user.get('name')} joined your team \"{team['name']}\".",
                          course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await _teams_response(project, course, user)


@router.post("/project-teams/{team_id}/leave", response_model=TeamsResponse, summary="Student: leave your team")
async def leave_team(team_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    team = await _team_or_404(team_id)
    project, course = await _load_project_for(str(team["project_id"]), user)
    _require_student_self_org(project, course, user)
    if not await project_memberships_collection.find_one({"team_id": team["_id"], "student_id": user["_id"]}):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You're not in this team.")
    await _remove_member(team["_id"], user["_id"])
    return await _teams_response(project, course, user)


@router.patch("/project-teams/{team_id}", response_model=TeamsResponse, summary="Rename a team (leader or teacher)")
async def rename_team(team_id: str, payload: TeamCreate, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    team = await _team_or_404(team_id)
    project, course = await _load_project_for(str(team["project_id"]), user)
    if not _is_owner(course, user):
        if team.get("leader_id") != user["_id"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team leader or the teacher can rename the team.")
        locked, reason = _lock_state(project)
        if locked:
            raise HTTPException(status.HTTP_409_CONFLICT, reason)
    await project_teams_collection.update_one({"_id": team["_id"]}, {"$set": {"name": payload.name}})
    return await _teams_response(project, course, user)


@router.post("/project-teams/{team_id}/roles", response_model=TeamsResponse,
             summary="Leader or teacher: hand over leadership / choose who submits")
async def set_team_roles(team_id: str, payload: TeamRoles, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    """
    - The leader can pass leadership to a teammate and pick the submitter.
    - The teacher can change both at any time (e.g. the leader stopped answering).
    Roles don't change who is in the team, so this works even after teams are locked.
    """
    team = await _team_or_404(team_id)
    project, course = await _load_project_for(str(team["project_id"]), user)
    is_teacher = _is_owner(course, user) or user["role"] == "admin"
    if not is_teacher and team.get("leader_id") != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team leader or the teacher can change roles.")
    if project["team_max"] == 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Individual project — you are your own leader and submitter.")
    members = set(await _team_members(team["_id"]))
    update: dict[str, Any] = {}
    msgs: list[str] = []
    names = {u["_id"]: u.get("name") or "A teammate" for u in await users_collection.find({"_id": {"$in": list(members)}}, {"name": 1}).to_list(None)}

    if payload.submitter_id:
        sid = _oid(payload.submitter_id, "student id")
        if sid not in members:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The submitter must be a member of this team.")
        update["submitter_id"] = sid
        if sid != _submitter_id(team):
            msgs.append(f"{names[sid]} is now responsible for submissions in \"{team['name']}\".")
    if payload.leader_id:
        lid = _oid(payload.leader_id, "student id")
        if lid not in members:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The new leader must be a member of this team.")
        update["leader_id"] = lid
        if lid != team.get("leader_id"):
            msgs.append(f"{names[lid]} is now the leader of \"{team['name']}\".")
            # No submitter chosen yet → the new leader also submits (the default follows the leader).
    if not update:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose a new leader or submitter.")

    # Only apply if the leader didn't change meanwhile (two quick clicks, or the teacher at the same time).
    cond: dict[str, Any] = {"_id": team["_id"]}
    if not is_teacher:
        cond["leader_id"] = user["_id"]
    res = await project_teams_collection.update_one(cond, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "You're no longer the team leader.")
    for sid in members:
        for msg in msgs:
            await notify_user(sid, "new_project", msg, course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await _teams_response(project, course, user)


@router.post("/project-teams/{team_id}/new-code", response_model=TeamsResponse, summary="Leader: generate a new invite code")
async def regenerate_code(team_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TeamsResponse:
    team = await _team_or_404(team_id)
    project, course = await _load_project_for(str(team["project_id"]), user)
    if team.get("leader_id") != user["_id"] and not _is_owner(course, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team leader can change the invite code.")
    for _ in range(5):
        try:
            await project_teams_collection.update_one({"_id": team["_id"]}, {"$set": {"invite_code": _new_code()}})
            break
        except DuplicateKeyError:
            continue
    return await _teams_response(project, course, user)


# ---------- teacher actions ----------

async def _owner_project(project_id: str, user: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    _require_owner(course, user)
    if project["team_max"] == 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is an individual project — every student is their own team.")
    return project, course


async def _enrolled_student_or_400(course: dict[str, Any], raw_id: str) -> ObjectId:
    sid = _oid(raw_id, "student id")
    if not await _is_enrolled(course["_id"], sid):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That student is not enrolled in this course.")
    return sid


@router.post("/projects/{project_id}/teams/manage", response_model=TeamsResponse, status_code=status.HTTP_201_CREATED,
             summary="Teacher: create a team (optionally with members)")
async def teacher_create_team(project_id: str, payload: TeacherTeamCreate,
                              user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TeamsResponse:
    project, course = await _owner_project(project_id, user)
    if len(payload.member_ids) > project["team_max"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"A team can have at most {project['team_max']} members.")
    sids = [await _enrolled_student_or_400(course, m) for m in dict.fromkeys(payload.member_ids)]
    team = await _insert_team(project, payload.name, user["_id"], with_code=project["formation"] == "self")
    placed = []
    for sid in sids:
        old = await project_memberships_collection.find_one({"project_id": project["_id"], "student_id": sid})
        if old:
            await _remove_member(old["team_id"], sid)
        await _add_member(project, team, sid)
        placed.append(sid)
    for sid in placed:
        await notify_user(sid, "new_project", f"You were placed in \"{payload.name}\" for {project['title']}.",
                          course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await _teams_response(project, course, user)


@router.post("/projects/{project_id}/teams/move", response_model=TeamsResponse, summary="Teacher: move a student to a team (or unassign)")
async def teacher_move_student(project_id: str, payload: MoveStudent,
                               user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TeamsResponse:
    project, course = await _owner_project(project_id, user)
    sid = await _enrolled_student_or_400(course, payload.student_id)
    target = None
    if payload.team_id:
        target = await _team_or_404(payload.team_id)
        if target["project_id"] != project["_id"]:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That team belongs to another project.")
    old = await project_memberships_collection.find_one({"project_id": project["_id"], "student_id": sid})
    if old and target and old["team_id"] == target["_id"]:
        return await _teams_response(project, course, user)
    limit = project["team_max"] + (1 if payload.allow_over_max else 0)  # one extra member at most
    if target and target.get("member_count", 0) >= limit:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "That team already has one extra member — choose another team." if payload.allow_over_max
                            else "That team is already full.")
    if old:
        await _remove_member(old["team_id"], sid)
        if not target:
            await notify_user(sid, "new_project", f"Your teacher removed you from your team in {project['title']}.",
                              course_id=course["_id"], link=f"/projects/{project['_id']}")
    if target:
        await _add_member(project, target, sid, extra=1 if payload.allow_over_max else 0)
        await notify_user(sid, "new_project", f"You were placed in \"{target['name']}\" for {project['title']}.",
                          course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await _teams_response(project, course, user)


@router.post("/projects/{project_id}/teams/randomize", response_model=TeamsResponse,
             summary="Teacher: place every unassigned student in a team at random")
async def teacher_randomize(project_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)],
                            payload: Optional[RandomizeTeams] = None) -> TeamsResponse:
    project, course = await _owner_project(project_id, user)
    mode = payload.mode if payload else "full"
    placed = await place_unassigned(project, course, user["_id"], mode=mode)
    if placed is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Every student is already in a team.")
    # placed == 0 is fine: e.g. "full" with 2 students and teams of 4 → the teacher gets the choices.
    return await _teams_response(project, course, user)


def plan_team_sizes(n: int, mn: int, mx: int) -> tuple[list[int], int]:
    """
    How to split n students into NEW teams of mn..mx members.
    Returns (sizes, leftover). Uses the fewest teams with sizes as even as possible.
    If no exact split exists (e.g. 31 students, exactly 5), it builds as many
    full teams as it can and leaves the rest (< mn) as leftover:
        31 @ 5–5 → [5,5,5,5,5,5], 1        21 @ 4–4 → [4,4,4,4,4], 1
        10 @ 3–4 → [4,3,3], 0               7 @ 4–5 → [5], 2
    """
    for k in range(-(-n // mx), n // mn + 1):      # every team count that could work
        if k and k * mn <= n <= k * mx:
            return [n // k + (1 if i < n % k else 0) for i in range(k)], 0
    k = n // mn
    return [mx] * k, n - k * mx


async def place_unassigned(project: dict[str, Any], course: dict[str, Any], actor_id: Any, *, mode: str) -> Optional[int]:
    """
    Put unassigned students into teams at random. Returns how many were placed
    (None = nobody was waiting). Never fails half-way.
      1) Top up existing teams that are below the minimum.
      2) Form new FULL-size teams (plan_team_sizes) — never above the max.
      3) Leftovers take free seats in teams that are below the max.
      4) Still left over (fewer than a team), depending on `mode`:
           full        stay unassigned → the teacher chooses
           plus_one    one each into random teams, at most +1 per team; the rest stay unassigned
           small_team  they form ONE smaller team (a single student joins the smallest team instead)
           auto        (teams deadline) plus_one if every leftover fits, otherwise small_team
                       → nobody is left out and no team gets more than one extra member
    """
    mn, mx = project["team_min"], project["team_max"]
    assigned = {m["student_id"] for m in await project_memberships_collection.find({"project_id": project["_id"]}, {"student_id": 1}).to_list(None)}
    pool = [s for s in await _enrolled_students(course["_id"]) if s["_id"] not in assigned]
    if not pool:
        return None
    random.shuffle(pool)
    placements: list[tuple[dict[str, Any], dict[str, Any]]] = []
    teams = await project_teams_collection.find({"project_id": project["_id"]}).to_list(None)
    number = len(teams)

    async def put(s: dict[str, Any], t: dict[str, Any], extra: int = 0) -> bool:
        try:
            await _add_member(project, t, s["_id"], extra=extra)
        except HTTPException:
            return False  # joined a team meanwhile / seat taken — skip, never fail half-way
        t["member_count"] += 1
        placements.append((s, t))
        return True

    async def new_team() -> dict[str, Any]:
        nonlocal number
        number += 1
        team = await _insert_team(project, f"Team {number}", actor_id, with_code=project["formation"] == "self")
        team["member_count"] = 0
        teams.append(team)
        return team

    def pick(cands: list[dict[str, Any]]) -> dict[str, Any]:
        smallest = min(t["member_count"] for t in cands)
        return random.choice([t for t in cands if t["member_count"] == smallest])

    # 1) teams below the minimum first
    for t in sorted(teams, key=lambda t: t["member_count"]):
        while pool and t["member_count"] < mn:
            if not await put(pool.pop(), t):
                break
    # 2) new full-size teams
    if pool:
        sizes, _ = plan_team_sizes(len(pool), mn, mx)
        for size in sizes:
            team = await new_team()
            for _ in range(size):
                await put(pool.pop(), team)
    # 3) free seats (below the max)
    while pool:
        open_teams = [t for t in teams if t["member_count"] < mx]
        if not open_teams:
            break
        await put(pool.pop(), pick(open_teams))

    # 4) what's left is smaller than a team
    if pool and mode != "full":
        plus_one_room = [t for t in teams if t["member_count"] <= mx]  # can still take ONE extra
        if mode == "auto":
            mode = "plus_one" if len(pool) <= len(plus_one_room) else "small_team"
        if mode == "small_team" and len(pool) == 1 and plus_one_room:
            mode = "plus_one"  # a team of one makes no sense — join a team instead
        if mode == "plus_one":
            for t in random.sample(plus_one_room, k=min(len(pool), len(plus_one_room))):
                await put(pool.pop(), t, extra=1)
        else:  # small_team
            team = await new_team()
            while pool:
                await put(pool.pop(), team)

    for s, t in placements:
        await notify_user(s["_id"], "new_project", f"You were placed in \"{t['name']}\" for {project['title']}.",
                          course_id=course["_id"], link=f"/projects/{project['_id']}")
    return len(placements)


async def remind_pending_ideas() -> None:
    """Worker job: ~1 day before the topic race, remind the teacher about ideas still waiting (once per race time)."""
    now = datetime.now(timezone.utc)
    soon = await projects_collection.find({
        "is_published": True, "allow_custom_topics": True, "topics_enabled": True,
        "topics_open_at": {"$gt": now, "$lte": now + timedelta(hours=24)},
        "ideas_reminder_sent": {"$ne": True},
    }).to_list(None)
    for project in soon:
        claimed = await projects_collection.update_one(
            {"_id": project["_id"], "ideas_reminder_sent": {"$ne": True}}, {"$set": {"ideas_reminder_sent": True}})
        if claimed.modified_count == 0:
            continue
        pending = await project_topics_collection.find(
            {"project_id": project["_id"], "kind": "proposal", "status": "pending"}, {"title": 1}).to_list(None)
        course = await courses_collection.find_one({"_id": project["course_id"]})
        if not pending or course is None:
            continue
        race = _utc(project["topics_open_at"])
        await notify_user(course["instructor_id"], "new_project",
                          f"{len(pending)} idea(s) for {project['title']} still wait for your review — the topic race starts {race:%d %b, %H:%M} UTC.",
                          course_id=course["_id"], link=f"/projects/{project['_id']}")
        await _email_users(
            [course["instructor_id"]],
            f"Reminder: {len(pending)} project idea(s) waiting — race starts {race:%d %b, %H:%M} UTC",
            "Ideas waiting for your review",
            [f"The topic race for {project['title']} starts on {race:%d %b %Y, %H:%M} UTC.",
             f"These ideas are still waiting: " + ", ".join(f"“{p['title']}”" for p in pending) + ".",
             "Reviewing them before the race lets those teams know whether they need to race. "
             "(If you don't, they can still race — taking a topic withdraws their idea.)"],
            button=("Review the ideas", app_link(f"/projects/{project['_id']}")),
        )


async def auto_assign_after_deadline() -> None:
    """Worker job: when a project's teams deadline passes, place everyone still without a team."""
    now = datetime.now(timezone.utc)
    due = await projects_collection.find({
        "team_max": {"$gt": 1}, "is_published": True,
        "teams_lock_at": {"$ne": None, "$lte": now},
        "teams_auto_assigned_at": None,
    }).to_list(None)
    for project in due:
        claimed = await projects_collection.update_one(           # only one worker run handles it
            {"_id": project["_id"], "teams_auto_assigned_at": None}, {"$set": {"teams_auto_assigned_at": now}})
        if claimed.modified_count == 0:
            continue
        course = await courses_collection.find_one({"_id": project["course_id"]})
        if course is None:
            continue
        placed = await place_unassigned(project, course, course.get("instructor_id"), mode="auto")
        if placed and course.get("instructor_id"):
            await notify_user(course["instructor_id"], "new_project",
                              f"Teams deadline passed for {project['title']}: {placed} student(s) without a team were placed at random.",
                              course_id=course["_id"], link=f"/projects/{project['_id']}")


@router.post("/projects/{project_id}/teams/lock", response_model=TeamsResponse, summary="Teacher: lock or unlock the teams")
async def teacher_lock(project_id: str, payload: LockTeams, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TeamsResponse:
    project, course = await _owner_project(project_id, user)
    await projects_collection.update_one({"_id": project["_id"]}, {"$set": {"teams_locked": payload.locked}})
    project["teams_locked"] = payload.locked
    return await _teams_response(project, course, user)


@router.delete("/project-teams/{team_id}", response_model=TeamsResponse, summary="Teacher: delete a team (members become unassigned)")
async def teacher_delete_team(team_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TeamsResponse:
    team = await _team_or_404(team_id)
    project, course = await _owner_project(str(team["project_id"]), user)
    if await project_submissions_collection.find_one({"team_id": team["_id"]}, {"_id": 1}):
        raise HTTPException(status.HTTP_409_CONFLICT, "This team already submitted work — it can't be deleted.")
    await project_memberships_collection.delete_many({"team_id": team["_id"]})
    await _free_topic(team)
    await project_teams_collection.delete_one({"_id": team["_id"]})
    return await _teams_response(project, course, user)



# ============================================================
# Step A3 — Topics: race + own ideas
# ============================================================

def _topics_open(project: dict[str, Any]) -> bool:
    opens = _utc(project.get("topics_open_at"))
    return opens is None or datetime.now(timezone.utc) >= opens


def _ideas_closed(project: dict[str, Any]) -> bool:
    closes = _utc(project.get("ideas_close_at"))
    return closes is not None and datetime.now(timezone.utc) >= closes


async def _email_users(user_ids: list[ObjectId], subject: str, title: str, paragraphs: list[str],
                       button: Optional[tuple[str, str]] = None, kind: str = "project") -> None:
    """Queue one email per user (the worker sends them; safe mode / domains apply as usual)."""
    users = await users_collection.find({"_id": {"$in": list(user_ids)}}, {"email": 1}).to_list(None)
    html_body, text_body = render(title, paragraphs, button)
    await queue_many([u.get("email") for u in users], subject, html_body, text_body, kind=kind)


async def _topic_or_404(topic_id: str) -> dict[str, Any]:
    topic = await project_topics_collection.find_one({"_id": _oid(topic_id, "topic id")})
    if topic is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Topic not found.")
    return topic


async def _my_team(project: dict[str, Any], user: dict[str, Any]) -> Optional[dict[str, Any]]:
    await _ensure_individual_teams(project)
    m = await project_memberships_collection.find_one({"project_id": project["_id"], "student_id": user["_id"]})
    return await project_teams_collection.find_one({"_id": m["team_id"]}) if m else None


def _proposal_out(t: dict[str, Any], team_names: dict[ObjectId, str]) -> ProposalOut:
    return ProposalOut(
        id=str(t["_id"]), title=t["title"], description=t.get("description") or "",
        status=t["status"], review_comment=t.get("review_comment"),
        team_id=str(t["proposed_by_team"]), team_name=team_names.get(t["proposed_by_team"], "Deleted team"),
        created_at=_utc(t["created_at"]), reviewed_at=_utc(t.get("reviewed_at")),
    )


async def _team_members(team_id: ObjectId) -> list[ObjectId]:
    return [m["student_id"] for m in await project_memberships_collection.find({"team_id": team_id}, {"student_id": 1}).to_list(None)]


async def _topics_response(project: dict[str, Any], course: dict[str, Any], user: dict[str, Any]) -> TopicsResponse:
    manage = _is_owner(course, user) or user["role"] == "admin"
    team = None if manage else await _my_team(project, user)
    teams = await project_teams_collection.find({"project_id": project["_id"]}, {"name": 1, "topic_id": 1}).to_list(None)
    names = {t["_id"]: t["name"] for t in teams}
    taken_by: dict[ObjectId, list[str]] = {}
    for t in teams:
        if t.get("topic_id"):
            taken_by.setdefault(t["topic_id"], []).append(t["name"])

    docs = await project_topics_collection.find({"project_id": project["_id"]}).sort("created_at", 1).to_list(None)
    listed = [d for d in docs if d.get("kind", "listed") == "listed"]
    proposals = [d for d in docs if d.get("kind") == "proposal"]

    my_topic = None
    if team and team.get("topic_id"):
        d = next((x for x in docs if x["_id"] == team["topic_id"]), None)
        if d:
            my_topic = MyTopicOut(id=str(d["_id"]), title=d["title"], description=d.get("description"), kind=d.get("kind", "listed"))
    my_props = [p for p in proposals if team and p.get("proposed_by_team") == team["_id"]]
    has_pending = any(p["status"] == "pending" for p in my_props)
    locked = bool(project.get("topics_locked"))
    is_open = _topics_open(project)
    ideas_closed = _ideas_closed(project)

    return TopicsResponse(
        project_id=str(project["_id"]),
        topics_enabled=project.get("topics_enabled", False),
        allow_custom_topics=project.get("allow_custom_topics", False),
        is_open=is_open,
        opens_at=_utc(project.get("topics_open_at")),
        ideas_close_at=_utc(project.get("ideas_close_at")),
        ideas_closed=ideas_closed,
        pending_ideas=sum(1 for p in proposals if p["status"] == "pending") if manage else 0,
        server_now=datetime.now(timezone.utc),
        locked=locked,
        can_manage=manage,
        my_team_id=str(team["_id"]) if team else None,
        my_team_name=team["name"] if team else None,
        is_leader=bool(team and team.get("leader_id") == user["_id"]),
        my_topic=my_topic,
        my_proposals=[_proposal_out(p, names) for p in sorted(my_props, key=lambda p: p["created_at"], reverse=True)],
        # A pending idea no longer blocks the race: claiming a topic simply withdraws it.
        can_claim=bool(team and not team.get("topic_id") and project.get("topics_enabled") and is_open and not locked),
        can_propose=bool(team and team.get("leader_id") == user["_id"] and not team.get("topic_id")
                         and project.get("allow_custom_topics") and not locked and not has_pending and not ideas_closed),
        topics=[TopicOut(
            id=str(d["_id"]), title=d["title"], description=d.get("description"),
            capacity=d["capacity"], taken_count=d.get("taken_count", 0),
            spots_left=max(d["capacity"] - d.get("taken_count", 0), 0),
            taken_by=taken_by.get(d["_id"], []),
            is_mine=bool(team and team.get("topic_id") == d["_id"]),
        ) for d in listed],
        proposals=[_proposal_out(p, names) for p in sorted(proposals, key=lambda p: (p["status"] != "pending", p["created_at"]))] if manage else [],
        teams_without_topic=sorted(t["name"] for t in teams if not t.get("topic_id")) if manage else [],
    )


@router.get("/projects/{project_id}/topics", response_model=TopicsResponse, summary="Topics and the topic race")
async def list_topics(project_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TopicsResponse:
    project, course = await _load_project_for(project_id, user)
    return await _topics_response(project, course, user)


# ---------- teacher ----------

async def _owner_topics_project(project_id: str, user: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    _require_owner(course, user)
    return project, course


@router.post("/projects/{project_id}/topics", response_model=TopicsResponse, status_code=status.HTTP_201_CREATED,
             summary="Teacher: add topics")
async def add_topics(project_id: str, payload: TopicsBulkCreate, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TopicsResponse:
    project, course = await _owner_topics_project(project_id, user)
    if not project.get("topics_enabled"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Turn on the topic list in the project settings first.")
    existing = {d["title"].lower() for d in await project_topics_collection.find({"project_id": project["_id"], "kind": "listed"}, {"title": 1}).to_list(None)}
    now = datetime.now(timezone.utc)
    docs = []
    for t in payload.topics:
        if t.title.lower() in existing:
            continue  # skip duplicates silently
        existing.add(t.title.lower())
        docs.append({
            "project_id": project["_id"], "kind": "listed", "status": "approved",
            "title": t.title, "description": (t.description or "").strip() or None,
            "capacity": t.capacity, "taken_count": 0, "created_at": now,
        })
    if docs:
        await project_topics_collection.insert_many(docs)
    return await _topics_response(project, course, user)


@router.patch("/project-topics/{topic_id}", response_model=TopicsResponse, summary="Teacher: edit a topic")
async def edit_topic(topic_id: str, payload: TopicUpdate, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TopicsResponse:
    topic = await _topic_or_404(topic_id)
    project, course = await _owner_topics_project(str(topic["project_id"]), user)
    if topic.get("kind") != "listed":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Proposals are reviewed, not edited.")
    # Atomic: the new capacity must still fit the teams that already took it.
    res = await project_topics_collection.update_one(
        {"_id": topic["_id"], "taken_count": {"$lte": payload.capacity}},
        {"$set": {"title": payload.title, "description": (payload.description or "").strip() or None, "capacity": payload.capacity}},
    )
    if res.matched_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{topic.get('taken_count', 0)} teams already took this topic — capacity can't be lower.")
    return await _topics_response(project, course, user)


@router.delete("/project-topics/{topic_id}", response_model=TopicsResponse, summary="Teacher: delete a topic nobody has taken")
async def delete_topic(topic_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TopicsResponse:
    topic = await _topic_or_404(topic_id)
    project, course = await _owner_topics_project(str(topic["project_id"]), user)
    res = await project_topics_collection.delete_one({"_id": topic["_id"], "kind": "listed", "taken_count": 0})
    if res.deleted_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "A team already took this topic — it can't be deleted.")
    return await _topics_response(project, course, user)


@router.post("/projects/{project_id}/topics/lock", response_model=TopicsResponse, summary="Teacher: freeze / unfreeze topic choices")
async def lock_topics(project_id: str, payload: LockTopics, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TopicsResponse:
    project, course = await _owner_topics_project(project_id, user)
    await projects_collection.update_one({"_id": project["_id"]}, {"$set": {"topics_locked": payload.locked}})
    project["topics_locked"] = payload.locked
    return await _topics_response(project, course, user)


@router.post("/project-topics/{topic_id}/review", response_model=TopicsResponse, summary="Teacher: approve or reject a proposal")
async def review_proposal(topic_id: str, payload: ProposalReview, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TopicsResponse:
    topic = await _topic_or_404(topic_id)
    project, course = await _owner_topics_project(str(topic["project_id"]), user)
    if topic.get("kind") != "proposal" or topic["status"] != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only pending proposals can be reviewed.")
    comment = (payload.comment or "").strip() or None
    if not payload.approve and not comment:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Tell the team why — add a comment when rejecting.")
    now = datetime.now(timezone.utc)
    team_id = topic["proposed_by_team"]
    # 1) Decide — only if the idea is STILL pending (the team may have withdrawn it,
    #    or taken a topic in the race, a second ago).
    decided = await project_topics_collection.update_one(
        {"_id": topic["_id"], "status": "pending"},
        {"$set": {"status": "approved" if payload.approve else "rejected", "taken_count": 1 if payload.approve else 0,
                  "review_comment": comment, "reviewed_at": now, "reviewed_by": user["_id"]}},
    )
    if decided.modified_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "This idea is no longer waiting — the team withdrew it or took a topic.")
    if payload.approve:
        # 2) Give it to the team — only if it still has no topic (atomic).
        got = await project_teams_collection.update_one(
            {"_id": team_id, "topic_id": None},
            {"$set": {"topic_id": topic["_id"], "topic_claimed_at": now}},
        )
        if got.matched_count == 0:
            await project_topics_collection.update_one(
                {"_id": topic["_id"]}, {"$set": {"status": "withdrawn", "taken_count": 0, "review_comment": None}})
            raise HTTPException(status.HTTP_409_CONFLICT, "This team already took a topic in the race.")
    msg = (f"Your idea \"{topic['title']}\" was approved for {project['title']}. You can start working!"
           if payload.approve else f"Your idea \"{topic['title']}\" needs changes: {comment}")
    members = await _team_members(team_id)
    for sid in members:
        await notify_user(sid, "new_project", msg, course_id=course["_id"], link=f"/projects/{project['_id']}")
    race = _utc(project.get("topics_open_at"))
    if payload.approve:
        paras = [f"Good news — your teacher approved your idea “{topic['title']}” for {project['title']}.",
                 "It is now your team's topic, so you don't need to join the topic race. You can start working!"]
    else:
        paras = [f"Your teacher reviewed your idea “{topic['title']}” for {project['title']} and asked for changes:",
                 f"“{comment}”",
                 ("You can send an improved idea" + (f" before {_utc(project['ideas_close_at']):%d %b %Y, %H:%M} UTC"
                                                    if project.get("ideas_close_at") and not _ideas_closed(project) else "")
                  + (f", or pick a topic when the race starts on {race:%d %b %Y, %H:%M} UTC." if race else ", or pick a topic from the list."))]
    await _email_users(members, f"Your project idea was {'approved' if payload.approve else 'reviewed'}: {topic['title']}",
                       "Idea approved 🎉" if payload.approve else "Your idea needs changes", paras,
                       button=("Open the project", app_link(f"/projects/{project['_id']}")))
    return await _topics_response(project, course, user)


# ---------- student ----------

async def _student_team_for_topics(project_id: str, user: dict[str, Any]):
    project, course = await _load_project_for(project_id, user)
    if _is_owner(course, user) or user["role"] == "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only students pick topics.")
    team = await _my_team(project, user)
    if team is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Join or create a team first.")
    if project.get("topics_locked"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Topic choices are locked by the teacher.")
    return project, course, team


@router.post("/project-topics/{topic_id}/claim", response_model=TopicsResponse, summary="Student: claim a topic for your team (first come, first served)")
async def claim_topic(topic_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TopicsResponse:
    topic = await _topic_or_404(topic_id)
    project, course, team = await _student_team_for_topics(str(topic["project_id"]), user)
    if topic.get("kind") != "listed":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This isn't a topic from the list.")
    if not project.get("topics_enabled"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This project doesn't use a topic list.")
    if not _topics_open(project):
        raise HTTPException(status.HTTP_409_CONFLICT, "Topic picking hasn't opened yet.")

    now = datetime.now(timezone.utc)
    # 1) Reserve the team's single topic slot — only if it's empty.
    reserved = await project_teams_collection.update_one(
        {"_id": team["_id"], "topic_id": None},
        {"$set": {"topic_id": topic["_id"], "topic_claimed_at": now, "topic_claimed_by": user["_id"]}},
    )
    if reserved.matched_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "Your team already has a topic.")
    # 2) Take a spot on the topic — only if one is left.
    spot = await project_topics_collection.update_one(
        {"_id": topic["_id"], "taken_count": {"$lt": topic["capacity"]}},
        {"$inc": {"taken_count": 1}},
    )
    if spot.modified_count == 0:
        await project_teams_collection.update_one({"_id": team["_id"], "topic_id": topic["_id"]},
                                                  {"$set": {"topic_id": None, "topic_claimed_at": None, "topic_claimed_by": None}})
        raise HTTPException(status.HTTP_409_CONFLICT, "Sorry — this topic was just taken by another team.")

    # A team that was still waiting for its own idea raced and won a topic → the idea is withdrawn.
    await project_topics_collection.update_many(
        {"proposed_by_team": team["_id"], "kind": "proposal", "status": "pending"},
        {"$set": {"status": "withdrawn", "review_comment": "Withdrawn automatically — the team took a topic in the race."}},
    )

    for sid in await _team_members(team["_id"]):
        if sid != user["_id"]:
            await notify_user(sid, "new_project", f"{user.get('name')} claimed \"{topic['title']}\" for your team.",
                              course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await _topics_response(project, course, user)


@router.post("/projects/{project_id}/topics/release", response_model=TopicsResponse, summary="Student: give back your listed topic")
async def release_topic(project_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TopicsResponse:
    project, course, team = await _student_team_for_topics(project_id, user)
    if not team.get("topic_id"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your team has no topic.")
    topic = await project_topics_collection.find_one({"_id": team["topic_id"]})
    if topic and topic.get("kind") == "proposal":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your own approved idea can't be released — ask your teacher.")
    if await project_submissions_collection.find_one({"team_id": team["_id"]}, {"_id": 1}):
        raise HTTPException(status.HTTP_409_CONFLICT, "Your team already submitted work on this topic.")
    res = await project_teams_collection.update_one(
        {"_id": team["_id"], "topic_id": team["topic_id"]},
        {"$set": {"topic_id": None, "topic_claimed_at": None, "topic_claimed_by": None}},
    )
    if res.modified_count and topic:
        await project_topics_collection.update_one({"_id": topic["_id"], "taken_count": {"$gt": 0}}, {"$inc": {"taken_count": -1}})
    return await _topics_response(project, course, user)


@router.post("/projects/{project_id}/proposals", response_model=TopicsResponse, status_code=status.HTTP_201_CREATED,
             summary="Student: propose your own idea (needs the teacher's approval)")
async def propose_topic(project_id: str, payload: ProposalIn, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TopicsResponse:
    project, course, team = await _student_team_for_topics(project_id, user)
    if not project.get("allow_custom_topics"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This project doesn't accept own ideas.")
    if team.get("leader_id") != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team leader can send your team's idea.")
    if _ideas_closed(project):
        raise HTTPException(status.HTTP_409_CONFLICT, "The deadline for own ideas has passed — pick a topic from the list.")
    if team.get("topic_id"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Your team already has a topic.")
    if await project_topics_collection.find_one({"proposed_by_team": team["_id"], "status": "pending"}, {"_id": 1}):
        raise HTTPException(status.HTTP_409_CONFLICT, "Your team already has an idea waiting for review.")
    doc = {
        "project_id": project["_id"], "kind": "proposal", "status": "pending",
        "title": " ".join(payload.title.split()), "description": payload.description.strip(),
        "capacity": 1, "taken_count": 0, "proposed_by_team": team["_id"], "proposed_by": user["_id"],
        "created_at": datetime.now(timezone.utc),
    }
    await project_topics_collection.insert_one(doc)
    await notify_user(course["instructor_id"], "new_project",
                      f"{team['name']} proposed an idea for {project['title']}: \"{doc['title']}\"",
                      course_id=course["_id"], link=f"/projects/{project['_id']}")
    race = _utc(project.get("topics_open_at"))
    await _email_users(
        [course["instructor_id"]],
        f"New project idea to review: {doc['title']}",
        "A team proposed its own project idea",
        [f"{team['name']} ({course.get('title', '')} · {project['title']}) sent an idea and is waiting for your decision:",
         f"“{doc['title']}” — {doc['description']}",
         (f"Please review it before the topic race starts on {race:%d %b %Y, %H:%M} UTC, so the team knows whether to race."
          if race else "Please approve it or ask for changes so the team can start.")],
        button=("Review the idea", app_link(f"/projects/{project['_id']}")),
    )
    return await _topics_response(project, course, user)


@router.post("/project-topics/{topic_id}/withdraw", response_model=TopicsResponse, summary="Student: withdraw your pending idea")
async def withdraw_proposal(topic_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> TopicsResponse:
    topic = await _topic_or_404(topic_id)
    project, course, team = await _student_team_for_topics(str(topic["project_id"]), user)
    if team.get("leader_id") != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team leader can withdraw your team's idea.")
    res = await project_topics_collection.update_one(
        {"_id": topic["_id"], "kind": "proposal", "status": "pending", "proposed_by_team": team["_id"]},
        {"$set": {"status": "withdrawn"}},
    )
    if res.matched_count == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only your team's pending idea can be withdrawn.")
    return await _topics_response(project, course, user)



# ============================================================
# Step A4 — Milestone submissions
# ============================================================

MAX_FILES = 5


def _sub_out(sub: dict[str, Any], team_name: str, names: dict[ObjectId, str]) -> SubmissionOut:
    return SubmissionOut(
        id=str(sub["_id"]), team_id=str(sub["team_id"]), team_name=team_name, milestone_id=sub["milestone_id"],
        files=[SubFileOut(id=f["id"], filename=f["original_filename"], size=f.get("size", 0)) for f in sub.get("files", [])],
        note=sub.get("note"), submitted_by_name=names.get(sub.get("submitted_by")),
        submitted_at=_utc(sub.get("submitted_at") or sub.get("graded_at")), is_late=sub.get("is_late", False), version=sub.get("version", 1),
        grade=sub.get("grade"), feedback=sub.get("feedback"), graded_at=_utc(sub.get("graded_at")),
        no_submission=sub.get("no_submission", False),
        rubric_scores=sub.get("rubric_scores"),
    )


def _milestone(project: dict[str, Any], milestone_id: str) -> dict[str, Any]:
    m = next((m for m in project.get("milestones", []) if m["id"] == milestone_id), None)
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Milestone not found.")
    return m


def _milestone_status(project: dict[str, Any], team: Optional[dict[str, Any]], m: dict[str, Any],
                      sub: Optional[dict[str, Any]], out: Optional[SubmissionOut],
                      user_id: Optional[ObjectId] = None) -> MilestoneStatusOut:
    now = datetime.now(timezone.utc)
    due = _utc(m["due_date"])
    requires_topic = project.get("topics_enabled") or project.get("allow_custom_topics")
    reason = None
    if team is None:
        reason = "Join a team first."
    elif requires_topic and not team.get("topic_id"):
        reason = "Your topic must be approved first."
    elif user_id is not None and _submitter_id(team) != user_id:
        reason = "Only your team's submitter can upload — ask your team leader if that should change."
    elif sub is not None and sub.get("grade") is not None:
        reason = "Already graded."
    elif sub is not None and now > due:
        reason = "The due date has passed — no more changes."
    if sub is None:
        state = "overdue" if now > due else "open"
    elif sub.get("grade") is not None:
        state = "graded"
    else:
        state = "late" if sub.get("is_late") else "submitted"
    return MilestoneStatusOut(
        milestone=MilestoneOut(**{**m, "due_date": due}), state=state, submission=out,
        can_submit=reason is None, blocked_reason=reason,
    )


@router.post(
    "/projects/{project_id}/milestones/{milestone_id}/submit",
    response_model=MySubmissionsResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit (or replace) your team's work for a milestone",
)
async def submit_milestone(
    project_id: str,
    milestone_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
    files: list[UploadFile] = File(...),
    note: Optional[str] = Form(None),
) -> MySubmissionsResponse:
    project, course = await _load_project_for(project_id, user)
    if _is_owner(course, user) or user["role"] == "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only students submit project work.")
    if course.get("archived_at"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This course is archived — it's read-only now.")
    team = await _my_team(project, user)
    m = _milestone(project, milestone_id)
    existing = await project_submissions_collection.find_one(
        {"project_id": project["_id"], "team_id": team["_id"], "milestone_id": milestone_id}
    ) if team else None
    st = _milestone_status(project, team, m, existing, None, user["_id"])
    if not st.can_submit:
        raise HTTPException(status.HTTP_409_CONFLICT if team else status.HTTP_400_BAD_REQUEST, st.blocked_reason)

    # ---- validate files BEFORE touching the disk ----
    if not files or len(files) > MAX_FILES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Attach between 1 and {MAX_FILES} files.")
    payloads = []
    for f in files:
        ext = os.path.splitext(f.filename or "")[1].lower()
        if f.content_type not in ALLOWED_SUBMISSION_TYPES or ext not in ALLOWED_SUBMISSION_TYPES[f.content_type]:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                f"'{f.filename}' isn't allowed. Use PDF, Word, PowerPoint, Excel or ZIP.")
        data = await f.read()
        if len(data) > settings.MAX_UPLOAD_BYTES:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                                f"'{f.filename}' is larger than {settings.MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
        if not data:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"'{f.filename}' is empty.")
        payloads.append((f, ext, data))

    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    stored = []
    for f, ext, data in payloads:
        name = f"{uuid.uuid4().hex}{ext}"
        with open(os.path.join(settings.UPLOAD_DIR, name), "wb") as out:
            out.write(data)
        stored.append({"id": uuid.uuid4().hex[:10], "stored_name": name, "original_filename": f.filename,
                       "mime_type": f.content_type, "size": len(data)})

    now = datetime.now(timezone.utc)
    clean_note = (note or "").strip()[:2000] or None
    doc = {
        "files": stored, "note": clean_note, "submitted_by": user["_id"], "submitted_at": now,
        "is_late": now > _utc(m["due_date"]),
    }
    if existing:
        # Replace the previous version (delete its files — best effort).
        for old in existing.get("files", []):
            try:
                os.remove(os.path.join(settings.UPLOAD_DIR, old["stored_name"]))
            except OSError:
                pass
        await project_submissions_collection.update_one(
            {"_id": existing["_id"], "grade": None}, {"$set": doc, "$inc": {"version": 1}}
        )
    else:
        try:
            await project_submissions_collection.insert_one({
                **doc, "project_id": project["_id"], "team_id": team["_id"], "milestone_id": milestone_id,
                "version": 1, "grade": None, "feedback": None, "graded_at": None,
            })
        except DuplicateKeyError:  # a teammate submitted at the same moment
            for s_ in stored:
                try:
                    os.remove(os.path.join(settings.UPLOAD_DIR, s_["stored_name"]))
                except OSError:
                    pass
            raise HTTPException(status.HTTP_409_CONFLICT, "A teammate just submitted — reload and try again.")

    for sid in await _team_members(team["_id"]):
        if sid != user["_id"]:
            await notify_user(sid, "new_project",
                              f"{user.get('name')} {'updated' if existing else 'submitted'} \"{m['title']}\" for your team.",
                              course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await my_submissions(project_id, user)


@router.get("/projects/{project_id}/submissions/mine", response_model=MySubmissionsResponse,
            summary="Student: my team's status for every milestone")
async def my_submissions(project_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> MySubmissionsResponse:
    project, course = await _load_project_for(project_id, user)
    team = None if _is_owner(course, user) or user["role"] == "admin" else await _my_team(project, user)
    subs: dict[str, dict[str, Any]] = {}
    names: dict[ObjectId, str] = {}
    topic_title = None
    if team:
        for s_ in await project_submissions_collection.find({"team_id": team["_id"]}).to_list(None):
            subs[s_["milestone_id"]] = s_
        ids = {s_.get("submitted_by") for s_ in subs.values()}
        names = {u["_id"]: u["name"] for u in await users_collection.find({"_id": {"$in": list(ids)}}, {"name": 1}).to_list(None)}
        if team.get("topic_id"):
            t = await project_topics_collection.find_one({"_id": team["topic_id"]}, {"title": 1})
            topic_title = t["title"] if t else None
    rows = []
    for m in project.get("milestones", []):
        sub = subs.get(m["id"])
        rows.append(_milestone_status(project, team, m, sub, _sub_out(sub, team["name"], names) if sub else None,
                                      user["_id"] if team else None))
    max_by_id = {m["id"]: m["max_points"] for m in project.get("milestones", [])}
    graded = [s_ for s_ in subs.values() if s_.get("grade") is not None]
    submitter = _submitter_id(team) if team else None
    submitter_name = None
    if submitter:
        u = await users_collection.find_one({"_id": submitter}, {"name": 1})
        submitter_name = u.get("name") if u else None
    return MySubmissionsResponse(
        team_id=str(team["_id"]) if team else None, team_name=team["name"] if team else None,
        topic_title=topic_title,
        submitter_name=submitter_name, is_submitter=bool(team and submitter == user["_id"]),
        requires_topic=bool(project.get("topics_enabled") or project.get("allow_custom_topics")),
        milestones=rows,
        earned_points=round(sum(s_["grade"] for s_ in graded), 2),
        graded_max_points=sum(max_by_id.get(s_["milestone_id"], 0) for s_ in graded),
        total_max_points=sum(max_by_id.values()),
    )


@router.get("/projects/{project_id}/submissions", response_model=TeacherSubmissionsResponse,
            summary="Teacher: every team × every milestone")
async def all_submissions(project_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> TeacherSubmissionsResponse:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    if not (_is_owner(course, user) or user["role"] == "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the instructor who teaches this course can see all submissions.")
    await _ensure_individual_teams(project)
    teams = await project_teams_collection.find({"project_id": project["_id"]}).sort("created_at", 1).to_list(None)
    members = await project_memberships_collection.find({"project_id": project["_id"]}).to_list(None)
    subs = await project_submissions_collection.find({"project_id": project["_id"]}).to_list(None)
    ids = {m["student_id"] for m in members} | {s_.get("submitted_by") for s_ in subs}
    names = {u["_id"]: u["name"] for u in await users_collection.find({"_id": {"$in": list(ids)}}, {"name": 1}).to_list(None)}
    topics = {t["_id"]: t["title"] for t in await project_topics_collection.find({"project_id": project["_id"]}, {"title": 1}).to_list(None)}
    by_team: dict[ObjectId, list[str]] = {}
    for m in members:
        by_team.setdefault(m["team_id"], []).append(names.get(m["student_id"], "Unknown"))
    cell: dict[tuple[ObjectId, str], dict[str, Any]] = {(s_["team_id"], s_["milestone_id"]): s_ for s_ in subs}

    return TeacherSubmissionsResponse(
        milestones=[MilestoneOut(**{**m, "due_date": _utc(m["due_date"])}) for m in project.get("milestones", [])],
        teams=[TeamSubmissionsRow(
            team_id=str(t["_id"]), team_name=t["name"], members=by_team.get(t["_id"], []),
            topic_title=topics.get(t.get("topic_id")),
            cells={m["id"]: (_sub_out(cell[(t["_id"], m["id"])], t["name"], names) if (t["_id"], m["id"]) in cell else None)
                   for m in project.get("milestones", [])},
            earned_points=round(sum(s_.get("grade") or 0 for (tid, _), s_ in cell.items() if tid == t["_id"]), 2),
            graded_count=sum(1 for (tid, _), s_ in cell.items() if tid == t["_id"] and s_.get("grade") is not None),
        ) for t in teams],
        total_max_points=sum(m["max_points"] for m in project.get("milestones", [])),
    )


@router.get("/project-submissions/{submission_id}/files/{file_id}", summary="Download a submitted file")
async def download_project_file(submission_id: str, file_id: str,
                                user: Annotated[dict[str, Any], Depends(get_current_user)]) -> FileResponse:
    sub = await project_submissions_collection.find_one({"_id": _oid(submission_id, "submission id")})
    if sub is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Submission not found.")
    project = await projects_collection.find_one({"_id": sub["project_id"]})
    course = await _get_course_or_404(project["course_id"]) if project else None
    allowed = user["role"] == "admin" or (course and _is_owner(course, user)) or await project_memberships_collection.find_one(
        {"team_id": sub["team_id"], "student_id": user["_id"]})
    if not allowed:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the team and its teacher can download this file.")
    f = next((f for f in sub.get("files", []) if f["id"] == file_id), None)
    if f is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found.")
    path = os.path.join(settings.UPLOAD_DIR, f["stored_name"])
    if not os.path.exists(path):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The file is missing on the server.")
    return FileResponse(path, media_type=f.get("mime_type") or "application/octet-stream", filename=f["original_filename"])



# ============================================================
# Step A5 — Grading & feedback
# ============================================================

@router.put(
    "/projects/{project_id}/teams/{team_id}/milestones/{milestone_id}/grade",
    response_model=TeacherSubmissionsResponse,
    summary="Teacher: grade a team's milestone (+ feedback)",
)
async def grade_milestone(
    project_id: str,
    team_id: str,
    milestone_id: str,
    payload: ProjectGradeIn,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> TeacherSubmissionsResponse:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    _require_owner(course, user)
    team = await _team_or_404(team_id)
    if team["project_id"] != project["_id"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That team belongs to another project.")
    m = _milestone(project, milestone_id)
    rubric_scores = None
    grade_value = payload.grade
    if m.get("rubric"):
        scores = payload.rubric_scores or {}
        ids = {c["id"] for c in m["rubric"]}
        if set(scores) != ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Score every rubric criterion.")
        for c in m["rubric"]:
            v = scores[c["id"]]
            if v < 0 or v > c["max_points"]:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, f"'{c['title']}' is out of {c['max_points']:g}.")
        rubric_scores = {k: round(float(v), 2) for k, v in scores.items()}
        grade_value = round(sum(rubric_scores.values()), 2)  # the server decides the total
    if grade_value > m["max_points"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"'{m['title']}' is out of {m['max_points']:g} — {grade_value:g} is too high.")

    now = datetime.now(timezone.utc)
    feedback = (payload.feedback or "").strip() or None
    existing = await project_submissions_collection.find_one(
        {"project_id": project["_id"], "team_id": team["_id"], "milestone_id": milestone_id}
    )
    fields = {"grade": round(grade_value, 2), "feedback": feedback, "graded_at": now, "graded_by": user["_id"],
              "rubric_scores": rubric_scores}
    if existing:
        await project_submissions_collection.update_one({"_id": existing["_id"]}, {"$set": fields})
    else:
        # Nothing was submitted — record the grade anyway (e.g. 0 for missing work).
        try:
            await project_submissions_collection.insert_one({
                **fields, "project_id": project["_id"], "team_id": team["_id"], "milestone_id": milestone_id,
                "files": [], "note": None, "submitted_by": None, "submitted_at": None,
                "is_late": False, "version": 0, "no_submission": True,
            })
        except DuplicateKeyError:  # the team submitted at this exact moment
            await project_submissions_collection.update_one(
                {"project_id": project["_id"], "team_id": team["_id"], "milestone_id": milestone_id}, {"$set": fields})

    regraded = existing is not None and existing.get("grade") is not None
    msg = (f"{'Updated grade' if regraded else 'Graded'}: \"{m['title']}\" in {project['title']} — "
           f"{grade_value:g}/{m['max_points']:g}" + (" · see the feedback" if feedback else ""))
    for sid in await _team_members(team["_id"]):
        await notify_user(sid, "grade_posted", msg, course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await all_submissions(project_id, user)



# ============================================================
# Step B1 — Peer evaluation
# ============================================================

FACTOR_MIN, FACTOR_MAX = 0.5, 1.2  # suggested factor is clamped to this range


def _round_out(r: dict[str, Any]) -> PeerRoundOut:
    closes = _utc(r["closes_at"])
    is_open = not r.get("closed") and datetime.now(timezone.utc) < closes
    return PeerRoundOut(id=r["id"], title=r["title"], closes_at=closes, is_open=is_open, closed_manually=bool(r.get("closed")))


def _round(project: dict[str, Any], round_id: str) -> dict[str, Any]:
    r = next((r for r in project.get("peer_rounds", []) if r["id"] == round_id), None)
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review round not found.")
    return r


def _no_individual(project: dict[str, Any]) -> None:
    if project["team_max"] == 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Peer review is for team projects.")


@router.post("/projects/{project_id}/peer-rounds", response_model=PeerResultsResponse, status_code=status.HTTP_201_CREATED,
             summary="Teacher: open a peer-review round")
async def open_peer_round(project_id: str, payload: PeerRoundCreate,
                          user: Annotated[dict[str, Any], Depends(require_instructor)]) -> PeerResultsResponse:
    project, course = await _owner_topics_project(project_id, user)
    _no_individual(project)
    closes = _utc(payload.closes_at)
    if closes <= datetime.now(timezone.utc):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The deadline must be in the future.")
    rnd = {"id": uuid.uuid4().hex[:10], "title": " ".join(payload.title.split()), "closes_at": closes,
           "closed": False, "created_at": datetime.now(timezone.utc)}
    await projects_collection.update_one({"_id": project["_id"]}, {"$push": {"peer_rounds": rnd}})
    students = await project_memberships_collection.find({"project_id": project["_id"]}, {"student_id": 1}).to_list(None)
    for m in students:
        await notify_user(m["student_id"], "new_project",
                          f"Peer review is open for {project['title']}: rate your teammates before {closes:%d %b %H:%M} UTC.",
                          course_id=course["_id"], link=f"/projects/{project['_id']}")
    return await peer_results(project_id, user, rnd["id"])


@router.post("/projects/{project_id}/peer-rounds/{round_id}/state", response_model=PeerResultsResponse,
             summary="Teacher: close or reopen a round")
async def set_peer_round_state(project_id: str, round_id: str, payload: PeerRoundState,
                               user: Annotated[dict[str, Any], Depends(require_instructor)]) -> PeerResultsResponse:
    project, course = await _owner_topics_project(project_id, user)
    _round(project, round_id)
    await projects_collection.update_one({"_id": project["_id"], "peer_rounds.id": round_id},
                                         {"$set": {"peer_rounds.$.closed": payload.closed}})
    return await peer_results(project_id, user, round_id)


@router.get("/projects/{project_id}/peer-review", response_model=MyPeerResponse, summary="Student: rate your teammates")
async def my_peer_review(project_id: str, user: Annotated[dict[str, Any], Depends(get_current_user)]) -> MyPeerResponse:
    project, course = await _load_project_for(project_id, user)
    if project["team_max"] == 1:
        return MyPeerResponse(is_individual=True, has_team=False, rounds=[])
    team = None if _is_owner(course, user) else await _my_team(project, user)
    if team is None:
        return MyPeerResponse(is_individual=False, has_team=False, rounds=[])
    mates = [sid for sid in await _team_members(team["_id"]) if sid != user["_id"]]
    names = {u["_id"]: u["name"] for u in await users_collection.find({"_id": {"$in": mates}}, {"name": 1}).to_list(None)}
    given = {(r["round_id"], r["ratee_id"]): r for r in await project_peer_reviews_collection.find(
        {"project_id": project["_id"], "rater_id": user["_id"]}).to_list(None)}
    rounds = []
    for r in sorted(project.get("peer_rounds", []), key=lambda r: r["created_at"], reverse=True):
        targets = []
        for sid in mates:
            g = given.get((r["id"], sid))
            targets.append(MyPeerTarget(student_id=str(sid), name=names.get(sid, "Unknown"),
                                        scores=PeerScores(**g["scores"]) if g else None, comment=g.get("comment") if g else None))
        rounds.append(MyPeerRound(round=_round_out(r), teammates=targets, completed=bool(mates) and all(t.scores for t in targets)))
    return MyPeerResponse(is_individual=False, has_team=True, rounds=rounds)


@router.put("/projects/{project_id}/peer-rounds/{round_id}/reviews", response_model=MyPeerResponse,
            summary="Student: submit (or update) your ratings for every teammate")
async def submit_peer_reviews(project_id: str, round_id: str, payload: PeerReviewsSubmit,
                              user: Annotated[dict[str, Any], Depends(get_current_user)]) -> MyPeerResponse:
    project, course = await _load_project_for(project_id, user)
    _no_individual(project)
    if _is_owner(course, user) or user["role"] == "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only team members rate each other.")
    rnd = _round(project, round_id)
    if not _round_out(rnd).is_open:
        raise HTTPException(status.HTTP_409_CONFLICT, "This review round is closed.")
    team = await _my_team(project, user)
    if team is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You're not in a team.")
    mates = {str(sid) for sid in await _team_members(team["_id"]) if sid != user["_id"]}
    ratees = [r.ratee_id for r in payload.reviews]
    if len(set(ratees)) != len(ratees):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Each teammate can be rated only once.")
    if str(user["_id"]) in ratees:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't rate yourself.")
    if set(ratees) != mates:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Rate every teammate (and only your teammates).")
    now = datetime.now(timezone.utc)
    for r in payload.reviews:
        await project_peer_reviews_collection.update_one(
            {"round_id": round_id, "rater_id": user["_id"], "ratee_id": ObjectId(r.ratee_id)},
            {"$set": {"scores": r.scores.model_dump(), "comment": (r.comment or "").strip() or None, "updated_at": now,
                      "team_id": team["_id"]},
             "$setOnInsert": {"project_id": project["_id"], "created_at": now}},
            upsert=True,
        )
    return await my_peer_review(project_id, user)


@router.get("/projects/{project_id}/peer-review/results", response_model=PeerResultsResponse,
            summary="Teacher: peer-review results and contribution factors")
async def peer_results(project_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)],
                       round_id: Optional[str] = None) -> PeerResultsResponse:
    project = await _get_project_or_404(project_id)
    course = await _get_course_or_404(project["course_id"])
    if not (_is_owner(course, user) or user["role"] == "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the instructor who teaches this course can see peer reviews.")
    _no_individual(project)
    rounds = sorted(project.get("peer_rounds", []), key=lambda r: r["created_at"], reverse=True)
    rid = round_id or (rounds[0]["id"] if rounds else None)
    total_max = sum(m["max_points"] for m in project.get("milestones", []))

    teams = await project_teams_collection.find({"project_id": project["_id"]}).sort("created_at", 1).to_list(None)
    members = await project_memberships_collection.find({"project_id": project["_id"]}).to_list(None)
    names = {u["_id"]: u["name"] for u in await users_collection.find(
        {"_id": {"$in": [m["student_id"] for m in members]}}, {"name": 1}).to_list(None)}
    reviews = await project_peer_reviews_collection.find({"round_id": rid}).to_list(None) if rid else []
    subs = await project_submissions_collection.find({"project_id": project["_id"], "grade": {"$ne": None}}, {"team_id": 1, "grade": 1}).to_list(None)
    team_points: dict[ObjectId, float] = {}
    for s_ in subs:
        team_points[s_["team_id"]] = team_points.get(s_["team_id"], 0) + s_["grade"]

    out_teams = []
    for t in teams:
        ms = [m for m in members if m["team_id"] == t["_id"]]
        ids = [m["student_id"] for m in ms]
        rows: list[dict[str, Any]] = []
        for m in ms:
            sid = m["student_id"]
            got = [r for r in reviews if r["ratee_id"] == sid and r["rater_id"] in ids]
            avgs = {c: (round(sum(r["scores"][c] for r in got) / len(got), 2) if got else None) for c in PEER_CRITERIA}
            overall = round(sum(v for v in avgs.values()) / len(PEER_CRITERIA), 2) if got else None
            gave = {r["ratee_id"] for r in reviews if r["rater_id"] == sid}
            rows.append({
                "m": m, "sid": sid, "avgs": avgs, "overall": overall, "received": len(got),
                "expected": max(len(ids) - 1, 0), "reviewed": bool(ids) and set(ids) - {sid} <= gave,
                "comments": [PeerComment(rater_name=names.get(r["rater_id"], "?"), comment=r["comment"]) for r in got if r.get("comment")],
            })
        rated = [r["overall"] for r in rows if r["overall"] is not None]
        team_avg = round(sum(rated) / len(rated), 2) if rated else None
        pts = round(team_points.get(t["_id"], 0), 2)
        students = []
        for r in rows:
            suggested = None
            if r["overall"] is not None and team_avg:
                suggested = round(min(max(r["overall"] / team_avg, FACTOR_MIN), FACTOR_MAX), 2)
            factor = r["m"].get("adjustment", 1.0)
            flag = None
            if suggested is not None and suggested <= 0.8:
                flag = "low_contribution"
            elif suggested is not None and suggested >= 1.15:
                flag = "high_contribution"
            students.append(PeerStudentResult(
                student_id=str(r["sid"]), name=names.get(r["sid"], "Unknown"), averages=r["avgs"], overall=r["overall"],
                ratings_received=r["received"], expected_ratings=r["expected"], reviewed_others=r["reviewed"],
                suggested_factor=suggested, factor=factor, factor_reason=r["m"].get("adjustment_reason"),
                flag=flag, comments=r["comments"],
                individual_points=round(min(pts * factor, total_max), 2) if pts else None,
            ))
        out_teams.append(PeerTeamResult(team_id=str(t["_id"]), team_name=t["name"], team_average=team_avg,
                                        team_points=pts, students=students))

    return PeerResultsResponse(rounds=[_round_out(r) for r in rounds], round_id=rid, total_max_points=total_max, teams=out_teams)


@router.put("/projects/{project_id}/students/{student_id}/adjustment", response_model=PeerResultsResponse,
            summary="Teacher: set a student's individual factor (1.0 = team grade)")
async def set_adjustment(project_id: str, student_id: str, payload: AdjustmentIn,
                         user: Annotated[dict[str, Any], Depends(require_instructor)], round_id: Optional[str] = None) -> PeerResultsResponse:
    project, course = await _owner_topics_project(project_id, user)
    _no_individual(project)
    reason = (payload.reason or "").strip() or None
    if abs(payload.factor - 1.0) > 1e-9 and not reason:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Give a reason when changing a student's share of the team grade.")
    res = await project_memberships_collection.update_one(
        {"project_id": project["_id"], "student_id": _oid(student_id, "student id")},
        {"$set": {"adjustment": round(payload.factor, 2), "adjustment_reason": reason if abs(payload.factor - 1.0) > 1e-9 else None}},
    )
    if res.matched_count == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This student isn't in a team for this project.")
    return await peer_results(project_id, user, round_id)



# ============================================================
# Step B2 — Rubrics
# ============================================================

@router.put("/projects/{project_id}/milestones/{milestone_id}/rubric", response_model=ProjectResponse,
            summary="Teacher: set (or remove) a milestone's rubric")
async def set_rubric(project_id: str, milestone_id: str, payload: RubricIn,
                     user: Annotated[dict[str, Any], Depends(require_instructor)]) -> ProjectResponse:
    project, course = await _owner_topics_project(project_id, user)
    m = _milestone(project, milestone_id)
    if await project_submissions_collection.find_one(
        {"project_id": project["_id"], "milestone_id": milestone_id, "grade": {"$ne": None}}, {"_id": 1}
    ):
        raise HTTPException(status.HTTP_409_CONFLICT, "Someone was already graded on this milestone — the rubric is locked.")
    old_ids = {c["id"] for c in (m.get("rubric") or [])}
    criteria = [{
        "id": c.id if c.id in old_ids else uuid.uuid4().hex[:8],
        "title": " ".join(c.title.split()),
        "description": (c.description or "").strip() or None,
        "max_points": c.max_points,
        "levels": [{"label": lv.label.strip(), "points": lv.points, "description": (lv.description or "").strip() or None}
                   for lv in c.levels],
    } for c in payload.criteria]
    update: dict[str, Any] = {"milestones.$.rubric": criteria or None}
    if criteria:
        update["milestones.$.max_points"] = round(sum(c["max_points"] for c in criteria), 2)
    await projects_collection.update_one({"_id": project["_id"], "milestones.id": milestone_id}, {"$set": update})
    project = await projects_collection.find_one({"_id": project["_id"]})
    return _to_response(project, course, user)
