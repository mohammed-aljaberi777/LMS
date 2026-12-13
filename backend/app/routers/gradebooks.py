"""
Gradebook endpoints (Grades feature).

Step 2 — configuration:
  GET /me/gradebooks                       -> teacher: my courses + gradebook status (Grades home)
  GET /courses/{course_id}/gradebook/config -> owner, admin, or enrolled student (read)
  PUT /courses/{course_id}/gradebook/config -> course OWNER only (create / replace items + weights)

Step 3 — grade entry:
  GET  /courses/{course_id}/gradebook        -> owner or admin: the full table (students × items + results)
  PUT  /courses/{course_id}/gradebook/grades -> owner: save cell changes as a DRAFT (not visible to students)
  POST /courses/{course_id}/gradebook/import -> owner: parse a CSV and return a PREVIEW (saves nothing)

Step 6 — student view (only THEIR OWN marks, only what the teacher has shown):
  GET /me/grades                       -> one card per enrolled course
  GET /courses/{course_id}/gradebook/mine -> my items + official result (after publishing)

Step 10 — analytics:
  GET /courses/{course_id}/gradebook/analytics -> owner or admin: class statistics + at-risk students

Step 7 — admin corrections (the ONLY way to change a published result):
  GET   /admin/gradebooks                                   -> published gradebooks
  PATCH /admin/gradebooks/{course_id}/students/{student_id} -> correct one student (reason required, logged)

Letter grades always come from the university scale (admin → Grading Scale).

Security rules enforced here (not just in the UI):
  - Only the instructor who owns the course can change its grading setup.
  - Weights must total 100% (model validation).
  - Linked assignments must belong to this course.
  - Once final grades are published the setup is LOCKED (409).
  - Changes that would delete entered marks need explicit confirmation (409 → confirm).
"""

import csv
import io
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.core.dependencies import get_current_user, require_admin, require_instructor
from app.database import (
    project_memberships_collection,
    project_submissions_collection,
    projects_collection,
    assignments_collection,
    grade_audit_logs_collection,
    courses_collection,
    enrollments_collection,
    grade_records_collection,
    gradebooks_collection,
    submissions_collection,
    users_collection,
)
from app.models.grading import (
    AdminGradebookSummary,
    AnalyticsResponse,
    AtRiskStudent,
    CellOut,
    ChangeOut,
    ComponentStats,
    ComponentOut,
    CorrectionLogEntry,
    CorrectionRequest,
    ComponentPublishRequest,
    GradebookConfigResponse,
    GradebookConfigUpdate,
    GradebookResponse,
    GradebookSummary,
    GradeChange,
    GradeChangesRequest,
    ImportPreview,
    IncompleteRequest,
    MyCourseGrades,
    MyGradeSummary,
    MyItem,
    MyResult,
    PublishRequest,
    ResultOut,
    ReviewIssue,
    ReviewResponse,
    ReviewRow,
    StudentRow,
)
from app.services.audit import cell_label, log_grade_event
from app.services.notifications import notify_course_students, notify_user
from app.routers.courses import thumbnail_url  # the stored file name → URL (was reading a field that doesn't exist)
from app.services.attendance import ng_students
from app.services.grading import compute_final, get_grading_settings, letter_for, linked_cell, project_cell

router = APIRouter(tags=["gradebooks"])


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
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


async def _get_course_or_404(course_oid: ObjectId) -> dict[str, Any]:
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return course


def _is_owner(course: dict[str, Any], user: dict[str, Any]) -> bool:
    return course["instructor_id"] == user["_id"]


async def _require_read_access(course: dict[str, Any], user: dict[str, Any]) -> None:
    """Owner, admin, or a student enrolled in the course."""
    if user["role"] == "admin" or _is_owner(course, user):
        return
    enrolled = await enrollments_collection.find_one(
        {"course_id": course["_id"], "student_id": user["_id"]}
    )
    if enrolled is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have access to this course's grades.")


def _require_owner(course: dict[str, Any], user: dict[str, Any]) -> None:
    if not _is_owner(course, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the instructor who teaches this course can manage its grades.",
        )


async def _components_with_grades(course_oid: ObjectId, component_ids: list[str]) -> set[str]:
    """Which of these components already have at least one mark entered."""
    found: set[str] = set()
    for cid in component_ids:
        if await grade_records_collection.find_one(
            {"course_id": course_oid, f"scores.{cid}": {"$exists": True}}, {"_id": 1}
        ):
            found.add(cid)
    return found


async def _config_response(
    course: dict[str, Any], gradebook: Optional[dict[str, Any]], user: dict[str, Any]
) -> GradebookConfigResponse:
    settings = await get_grading_settings()
    student_count = await enrollments_collection.count_documents({"course_id": course["_id"]})

    if gradebook is None:
        return GradebookConfigResponse(
            course_id=str(course["_id"]),
            course_title=course["title"],
            status="not_configured",
            components=[],
            weights_total=0,
            effective_scale=settings["scale"],
            effective_pass_mark=settings["pass_mark"],
            student_count=student_count,
            can_edit=_is_owner(course, user),
        )

    comps = gradebook.get("components", [])
    graded = await _components_with_grades(course["_id"], [c["id"] for c in comps])

    return GradebookConfigResponse(
        course_id=str(course["_id"]),
        course_title=course["title"],
        status=gradebook.get("status", "draft"),
        components=[ComponentOut(**c, has_grades=c["id"] in graded) for c in comps],
        weights_total=round(sum(c["weight"] for c in comps), 2),
        effective_scale=settings["scale"],
        effective_pass_mark=settings["pass_mark"],
        student_count=student_count,
        can_edit=_is_owner(course, user) and gradebook.get("status") != "published",
        updated_at=_utc(gradebook.get("updated_at")),
    )


# ============================================================
# GET /me/gradebooks  — teacher's Grades home
# ============================================================

@router.get(
    "/me/gradebooks",
    response_model=list[GradebookSummary],
    summary="Courses I teach + the status of each gradebook",
)
async def list_my_gradebooks(
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> list[GradebookSummary]:
    courses = await courses_collection.find({"instructor_id": user["_id"]}).sort("created_at", -1).to_list(None)
    if not courses:
        return []
    ids = [c["_id"] for c in courses]

    books = {
        b["course_id"]: b
        for b in await gradebooks_collection.find({"course_id": {"$in": ids}}).to_list(None)
    }
    counts = {
        row["_id"]: row["n"]
        for row in await enrollments_collection.aggregate(
            [{"$match": {"course_id": {"$in": ids}}}, {"$group": {"_id": "$course_id", "n": {"$sum": 1}}}]
        ).to_list(None)
    }

    out = []
    for c in courses:
        b = books.get(c["_id"])
        out.append(
            GradebookSummary(
                course_id=str(c["_id"]),
                course_title=c["title"],
                thumbnail_url=thumbnail_url(c),
                status=b.get("status", "draft") if b else "not_configured",
                component_count=len(b.get("components", [])) if b else 0,
                student_count=counts.get(c["_id"], 0),
                updated_at=_utc(b.get("updated_at")) if b else None,
            )
        )
    return out


# ============================================================
# GET /courses/{course_id}/gradebook/config
# ============================================================

@router.get(
    "/courses/{course_id}/gradebook/config",
    response_model=GradebookConfigResponse,
    summary="Read a course's grading setup",
)
async def get_gradebook_config(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> GradebookConfigResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    await _require_read_access(course, user)
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    return await _config_response(course, gradebook, user)


# ============================================================
# PUT /courses/{course_id}/gradebook/config
# ============================================================

@router.put(
    "/courses/{course_id}/gradebook/config",
    response_model=GradebookConfigResponse,
    summary="Create or replace a course's grading setup (course owner)",
)
async def save_gradebook_config(
    course_id: str,
    payload: GradebookConfigUpdate,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> GradebookConfigResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    _require_owner(course, user)

    existing = await gradebooks_collection.find_one({"course_id": course["_id"]})
    if existing and existing.get("status") == "published":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Final grades are published — the grading setup is locked.",
        )
    old_by_id = {c["id"]: c for c in (existing or {}).get("components", [])}

    # 1) Linked assignments must exist AND belong to this course.
    linked = {a for c in payload.components for a in c.assignment_ids}
    if linked:
        oids = [_oid(a, "assignment id") for a in linked]
        found = await assignments_collection.count_documents(
            {"_id": {"$in": oids}, "course_id": course["_id"]}
        )
        if found != len(oids):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "Some linked assignments don't belong to this course.",
            )

    # 1b) Linked projects must belong to this course.
    proj_ids = [c.project_id for c in payload.components if c.project_id]
    if proj_ids:
        found = await projects_collection.count_documents(
            {"_id": {"$in": [_oid(p_, "project id") for p_ in proj_ids]}, "course_id": course["_id"]}
        )
        if found != len(proj_ids):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The linked project doesn't belong to this course.")

    # 2) Build the new component list (keep ids of existing items).
    new_components: list[dict[str, Any]] = []
    for c in payload.components:
        keep = c.id if c.id in old_by_id else None
        old = old_by_id.get(keep) if keep else None
        new_components.append(
            {
                "id": keep or uuid.uuid4().hex[:10],
                "name": c.name,
                "category": c.category,
                "weight": round(c.weight, 2),
                "max_score": c.max_score,
                "source": c.source,
                "assignment_ids": c.assignment_ids,
                "project_id": c.project_id,
                "assignment_method": c.assignment_method,
                "is_published": old.get("is_published", False) if old else False,
            }
        )
    new_by_id = {c["id"]: c for c in new_components}

    # 3) Protect entered marks.
    graded = await _components_with_grades(course["_id"], list(old_by_id))
    destructive: list[str] = []
    for cid in graded:
        old = old_by_id[cid]
        new = new_by_id.get(cid)
        if new is None:
            destructive.append(f"'{old['name']}' will be deleted with its marks")
        elif new["source"] != old["source"]:
            destructive.append(f"'{old['name']}' changes type — its entered marks will be cleared")
        elif new["max_score"] < old["max_score"]:
            too_high = await grade_records_collection.find_one(
                {"course_id": course["_id"], f"scores.{cid}.value": {"$gt": new["max_score"]}},
                {"_id": 1},
            )
            if too_high:
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"'{new['name']}': some students already have marks above {new['max_score']:g}. "
                    "Fix those marks first or keep a higher maximum.",
                )

    if destructive and not payload.confirm_destructive:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail={"code": "confirm_required", "changes": destructive},
        )

    # 4) Clear marks of removed / re-typed components.
    to_clear = [
        cid for cid in graded
        if cid not in new_by_id or new_by_id[cid]["source"] != old_by_id[cid]["source"]
    ]
    if to_clear:
        await grade_records_collection.update_many(
            {"course_id": course["_id"]},
            {"$unset": {f"scores.{cid}": "" for cid in to_clear}},
        )

    # 5) Save.
    now = datetime.now(timezone.utc)
    doc = {
        "components": new_components,
        "updated_at": now,
        "updated_by": user["_id"],
    }
    await gradebooks_collection.update_one(
        {"course_id": course["_id"]},
        {"$set": doc, "$setOnInsert": {"course_id": course["_id"], "status": "draft", "created_at": now}},
        upsert=True,
    )
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    return await _config_response(course, gradebook, user)


# ============================================================
# Step 3 — Grade entry
# ============================================================

def _require_draft(gradebook: Optional[dict[str, Any]]) -> dict[str, Any]:
    if gradebook is None or not gradebook.get("components"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set up the grading configuration first.")
    if gradebook.get("status") == "published":
        raise HTTPException(status.HTTP_409_CONFLICT, "Final grades are published — marks are locked.")
    return gradebook


async def _enrolled_students(course_oid: ObjectId) -> list[dict[str, Any]]:
    ids = [
        e["student_id"]
        for e in await enrollments_collection.find({"course_id": course_oid}, {"student_id": 1}).to_list(None)
    ]
    if not ids:
        return []
    users = await users_collection.find({"_id": {"$in": ids}}, {"name": 1, "email": 1}).to_list(None)
    return sorted(users, key=lambda u: (u.get("name") or "").lower())


def _live_cells(
    comps: list[dict[str, Any]],
    student_id: ObjectId,
    scores: dict[str, Any],
    assignments: dict[str, dict[str, Any]],
    submissions: dict[tuple[str, ObjectId], dict[str, Any]],
    now: datetime,
    projects: Optional[dict[str, dict[str, Any]]] = None,
) -> dict[str, CellOut]:
    """One student's cells, calculated live (used by the teacher table AND the student view)."""
    cells: dict[str, CellOut] = {}
    for c in comps:
        stored = scores.get(c["id"])
        if c["source"] == "manual":
            cells[c["id"]] = CellOut(
                value=stored.get("value") if stored else None,
                excused=bool(stored and stored.get("excused")),
                source="manual",
            )
            continue
        auto = (project_cell(c, student_id, projects or {}, now) if c["source"] == "project"
                else linked_cell(c, student_id, assignments, submissions, now))
        if stored:  # teacher override (a mark, or excused)
            cells[c["id"]] = CellOut(
                value=None if stored.get("excused") else stored.get("value"),
                excused=bool(stored.get("excused")),
                source="override",
                auto_value=auto["value"],
                pending=auto["pending"],
                ungraded=auto["ungraded"],
                reason=stored.get("reason"),
            )
        else:
            cells[c["id"]] = CellOut(
                value=auto["value"],
                source="linked",
                auto_value=auto["value"],
                pending=auto["pending"],
                ungraded=auto["ungraded"],
            )
    return cells


async def _project_data(comps: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """For every linked project: milestones, total, each student's team + share, graded points per team."""
    out: dict[str, dict[str, Any]] = {}
    for c in comps:
        pid = c.get("project_id") if c.get("source") == "project" else None
        if not pid or pid in out:
            continue
        project = await projects_collection.find_one({"_id": ObjectId(pid)})
        if project is None:
            continue
        members = {
            m["student_id"]: (m["team_id"], float(m.get("adjustment", 1.0)))
            for m in await project_memberships_collection.find({"project_id": project["_id"]}).to_list(None)
        }
        team_grades: dict[ObjectId, dict[str, float]] = {}
        for sub in await project_submissions_collection.find(
            {"project_id": project["_id"], "grade": {"$ne": None}}, {"team_id": 1, "milestone_id": 1, "grade": 1}
        ).to_list(None):
            team_grades.setdefault(sub["team_id"], {})[sub["milestone_id"]] = float(sub["grade"])
        ms = project.get("milestones", [])
        out[pid] = {"milestones": ms, "total": float(sum(m["max_points"] for m in ms)),
                    "members": members, "team_grades": team_grades}
    return out


async def _linked_data(
    comps: list[dict[str, Any]], student_ids: list[ObjectId]
) -> tuple[dict[str, dict[str, Any]], dict[tuple[str, ObjectId], dict[str, Any]]]:
    """Assignments linked to the gradebook + these students' submissions (2 queries)."""
    linked_ids = {aid for c in comps if c["source"] == "assignments" for aid in c["assignment_ids"]}
    assignments: dict[str, dict[str, Any]] = {}
    submissions: dict[tuple[str, ObjectId], dict[str, Any]] = {}
    if linked_ids:
        a_oids = [ObjectId(a) for a in linked_ids]
        for a in await assignments_collection.find({"_id": {"$in": a_oids}}).to_list(None):
            assignments[str(a["_id"])] = a
        for sub in await submissions_collection.find(
            {"assignment_id": {"$in": a_oids}, "student_id": {"$in": student_ids}},
            {"assignment_id": 1, "student_id": 1, "grade": 1},
        ).to_list(None):
            submissions[(str(sub["assignment_id"]), sub["student_id"])] = sub
    return assignments, submissions


MARK_ACTIONS = ["mark_changed", "admin_correction"]
RESULT_ACTIONS = ["result_corrected", "incomplete_resolved"]


async def _history(
    course_oid: ObjectId, student_id: Optional[ObjectId] = None, for_student: bool = False
) -> tuple[dict[tuple[str, str], list[ChangeOut]], dict[str, list[ChangeOut]]]:
    """
    Recorded changes for a course (optionally one student), newest first.
    Returns ({(student_id, component_id): [...]}, {student_id: [...result changes]}).
    Students don't see who made the change — only the role.
    """
    query: dict[str, Any] = {"course_id": course_oid, "action": {"$in": MARK_ACTIONS + RESULT_ACTIONS}}
    if student_id is not None:
        query["student_id"] = student_id
    marks: dict[tuple[str, str], list[ChangeOut]] = {}
    results: dict[str, list[ChangeOut]] = {}
    for log in await grade_audit_logs_collection.find(query).sort("created_at", -1).to_list(None):
        ch = ChangeOut(
            old_value=log.get("old_value"), new_value=log.get("new_value"), reason=log.get("reason"),
            changed_at=_utc(log["created_at"]),
            actor_name=None if for_student else log.get("actor_name"),
            actor_role=log.get("actor_role"),
        )
        sid = str(log.get("student_id"))
        if log["action"] in MARK_ACTIONS and log.get("component_id"):
            marks.setdefault((sid, log["component_id"]), []).append(ch)
        elif log["action"] in RESULT_ACTIONS:
            results.setdefault(sid, []).append(ch)
    return marks, results


async def _build_gradebook(
    course: dict[str, Any], gradebook: dict[str, Any], user: dict[str, Any]
) -> GradebookResponse:
    """Assemble the whole table: every enrolled student × every item, with results."""
    settings = await get_grading_settings()
    comps = gradebook.get("components", [])
    students = await _enrolled_students(course["_id"])
    student_ids = [s["_id"] for s in students]

    assignments, submissions = await _linked_data(comps, student_ids)
    projects = await _project_data(comps)

    records = {
        r["student_id"]: r
        for r in await grade_records_collection.find({"course_id": course["_id"]}).to_list(None)
    }

    now = datetime.now(timezone.utc)
    published = gradebook.get("status") == "published"
    # Too many absences → NG, whatever the marks (admin's absence rule, services/attendance.py).
    ng = set() if published else await ng_students(course["_id"])
    rows: list[StudentRow] = []
    complete = 0
    for s in students:
        rec = records.get(s["_id"], {})

        # After publishing, show the official SNAPSHOT — never recalculate.
        if published:
            final = rec.get("final")
            if final is None:  # enrolled after publishing
                rows.append(StudentRow(
                    student_id=str(s["_id"]), name=s.get("name") or "", email=s.get("email") or "",
                    cells={c["id"]: CellOut() for c in comps}, result=ResultOut(), late_enrollment=True,
                ))
                continue
            complete += bool(final["result"].get("complete"))
            rows.append(StudentRow(
                student_id=str(s["_id"]), name=s.get("name") or "", email=s.get("email") or "",
                cells={c["id"]: CellOut(**final["cells"].get(c["id"], {})) for c in comps},
                result=ResultOut(**final["result"]),
                incomplete=bool(final.get("incomplete")),
                incomplete_reason=rec.get("incomplete_reason"),
            ))
            continue

        cells = _live_cells(comps, s["_id"], rec.get("scores", {}), assignments, submissions, now, projects)

        res = compute_final(comps, {cid: cell.model_dump() for cid, cell in cells.items()})
        complete += res["complete"]
        rows.append(
            StudentRow(
                student_id=str(s["_id"]),
                name=s.get("name") or "",
                email=s.get("email") or "",
                cells=cells,
                result=ResultOut(
                    final_percent=res["final_percent"],
                    current_percent=res["current_percent"],
                    earned_points=res["earned_points"],
                    letter="NG" if s["_id"] in ng else letter_for(res["final_percent"], settings["scale"]),
                    complete=res["complete"],
                    missing_count=len(res["missing"]),
                    all_excused=res["all_excused"],
                    ng=s["_id"] in ng,
                ),
                incomplete=bool(rec.get("incomplete")),
                incomplete_reason=rec.get("incomplete_reason"),
            )
        )

    # Attach the change history (published marks + admin corrections).
    mark_hist, result_hist = await _history(course["_id"])
    for row in rows:
        for cid, cell in row.cells.items():
            cell.history = mark_hist.get((row.student_id, cid), [])
        row.result_history = result_hist.get(row.student_id, [])

    graded = await _components_with_grades(course["_id"], [c["id"] for c in comps])
    return GradebookResponse(
        course_id=str(course["_id"]),
        course_title=course["title"],
        status=gradebook.get("status", "draft"),
        can_edit=_is_owner(course, user) and gradebook.get("status") != "published",
        components=[ComponentOut(**c, has_grades=c["id"] in graded) for c in comps],
        scale=gradebook.get("published_scale") or settings["scale"],
        pass_mark=gradebook.get("published_pass_mark", settings["pass_mark"]),
        students=rows,
        complete_count=complete,
        published_at=_utc(gradebook.get("published_at")),
    )


@router.get(
    "/courses/{course_id}/gradebook",
    response_model=GradebookResponse,
    summary="The full grade table (course owner or admin)",
)
async def get_gradebook(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> GradebookResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    if not (_is_owner(course, user) or user["role"] == "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the instructor who teaches this course can see its gradebook.")
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    if gradebook is None or not gradebook.get("components"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set up the grading configuration first.")
    return await _build_gradebook(course, gradebook, user)


@router.put(
    "/courses/{course_id}/gradebook/grades",
    response_model=GradebookResponse,
    summary="Save mark changes as a draft (course owner)",
)
async def save_grades(
    course_id: str,
    payload: GradeChangesRequest,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> GradebookResponse:
    """
    Rules:
      - Only the course owner, only while the gradebook is a draft.
      - The student must be enrolled; the item must exist.
      - 0 ≤ mark ≤ the item's max score.
      - Overriding (or excusing) a LINKED item needs a reason.
      - Changing a mark students can ALREADY SEE (published item) needs a reason
        and is written to the audit log.
    Unpublished marks are drafts and are never shown to students.
    """
    course = await _get_course_or_404(_oid(course_id, "course id"))
    _require_owner(course, user)
    gradebook = _require_draft(await gradebooks_collection.find_one({"course_id": course["_id"]}))

    comps = {c["id"]: c for c in gradebook["components"]}
    enrolled = {
        str(e["student_id"]): e["student_id"]
        for e in await enrollments_collection.find({"course_id": course["_id"]}, {"student_id": 1}).to_list(None)
    }

    records = {
        r["student_id"]: r
        for r in await grade_records_collection.find({"course_id": course["_id"]}).to_list(None)
    }
    names = {u["_id"]: u for u in await _enrolled_students(course["_id"])}

    now = datetime.now(timezone.utc)
    sets: dict[ObjectId, dict[str, Any]] = {}
    unsets: dict[ObjectId, dict[str, str]] = {}
    audit: list[dict[str, Any]] = []
    for ch in payload.changes:
        comp = comps.get(ch.component_id)
        if comp is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "One of the assessment items no longer exists — reload the page.")
        sid = enrolled.get(ch.student_id)
        if sid is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "One of the students is not enrolled in this course.")
        if ch.value is not None and ch.value > comp["max_score"]:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"'{comp['name']}' is out of {comp['max_score']:g} — {ch.value:g} is too high.",
            )

        key = f"scores.{comp['id']}"
        reason = (ch.reason or "").strip() or None
        old_cell = records.get(sid, {}).get("scores", {}).get(comp["id"])
        if comp.get("is_published"):
            if reason is None or len(reason) < 3:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    f"Students can already see '{comp['name']}' — give a reason for changing it.",
                )
            new_label = "EX" if ch.excused else (None if ch.value is None else f"{ch.value:g}")
            if new_label != cell_label(old_cell):
                audit.append({"student": names.get(sid, {"_id": sid}), "component": comp,
                              "old_value": cell_label(old_cell), "new_value": new_label, "reason": reason})

        if ch.value is None and not ch.excused:
            unsets.setdefault(sid, {})[key] = ""  # clear (linked → back to automatic)
            continue

        is_linked = comp["source"] != "manual"
        if is_linked and (reason is None or len(reason) < 3):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"'{comp['name']}' is calculated automatically — give a reason to override it.",
            )
        sets.setdefault(sid, {})[key] = {
            "value": None if ch.excused else round(ch.value, 2),
            "excused": ch.excused,
            "override": is_linked,
            "reason": reason,
            "updated_at": now,
            "updated_by": user["_id"],
        }

    for sid in set(sets) | set(unsets):
        update: dict[str, Any] = {
            "$setOnInsert": {"course_id": course["_id"], "student_id": sid, "created_at": now},
        }
        if sid in sets:
            update["$set"] = {**sets[sid], "updated_at": now}
        if sid in unsets:
            update["$unset"] = unsets[sid]
            update.setdefault("$set", {})["updated_at"] = now
        await grade_records_collection.update_one(
            {"course_id": course["_id"], "student_id": sid}, update, upsert=True
        )

    for a in audit:
        await log_grade_event(course_id=course["_id"], action="mark_changed", actor=user, **a)
        await notify_user(
            a["student"]["_id"], "grade_published",
            f"Your {a['component']['name']} mark in {course['title']} was updated "
            f"({a['old_value'] or 'empty'} → {a['new_value'] or 'empty'}).",
            course_id=course["_id"], link=f"/my-grades/{course['_id']}",
        )

    await gradebooks_collection.update_one({"_id": gradebook["_id"]}, {"$set": {"grades_updated_at": now}})
    return await _build_gradebook(course, gradebook, user)


# ---------- CSV import (preview only) ----------

_EMAIL_HEADERS = {"email", "e-mail", "student email", "student_email", "mail"}
_IGNORED_HEADERS = {"name", "student", "student name", "student_name", "final", "final %", "letter", "id", "#"}
_EXCUSED_WORDS = {"ex", "exc", "excused"}
MAX_IMPORT_BYTES = 1024 * 1024  # 1 MB


@router.post(
    "/courses/{course_id}/gradebook/import",
    response_model=ImportPreview,
    summary="Read a CSV of marks and return a preview (saves nothing)",
)
async def import_grades_preview(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
    file: UploadFile = File(...),
) -> ImportPreview:
    """
    Expected CSV (first row = headers):
        email, Midterm, Quiz 1, Quiz 2
        sara@uni.edu, 42, 18, EX
    - Students are matched by email; columns by item name (case-insensitive).
    - Empty cell = skip, EX = excused. Only MANUAL items can be imported.
    The teacher reviews the preview, then the frontend saves it with PUT /grades.
    """
    course = await _get_course_or_404(_oid(course_id, "course id"))
    _require_owner(course, user)
    gradebook = _require_draft(await gradebooks_collection.find_one({"course_id": course["_id"]}))

    raw = await file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "The file is larger than 1 MB.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = raw.decode("cp1256")  # Arabic Windows / Excel
        except UnicodeDecodeError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Couldn't read the file — save it as CSV (UTF-8).")

    try:
        dialect = csv.Sniffer().sniff(text[:2048], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    table = [row for row in csv.reader(io.StringIO(text), dialect) if any(cell.strip() for cell in row)]
    if len(table) < 2:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The file needs a header row and at least one student.")

    headers = [h.strip() for h in table[0]]
    lower = [h.lower() for h in headers]
    email_col = next((i for i, h in enumerate(lower) if h in _EMAIL_HEADERS), None)
    if email_col is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add an 'email' column so students can be matched.")

    issues: list[str] = []
    by_name = {c["name"].lower(): c for c in gradebook["components"]}
    columns: dict[int, dict[str, Any]] = {}
    for i, h in enumerate(lower):
        if i == email_col or not h or h in _IGNORED_HEADERS:
            continue
        comp = by_name.get(h)
        if comp is None:
            issues.append(f"Column '{headers[i]}' doesn't match any assessment item — skipped.")
        elif comp["source"] != "manual":
            issues.append(f"'{comp['name']}' comes from assignments — skipped.")
        else:
            columns[i] = comp
    if not columns:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No column matches a manual assessment item by name.")

    students = {(s.get("email") or "").lower(): s for s in await _enrolled_students(course["_id"])}
    changes: list[GradeChange] = []
    matched: set[str] = set()
    for line_no, row in enumerate(table[1:], start=2):
        email = row[email_col].strip().lower() if email_col < len(row) else ""
        student = students.get(email)
        if student is None:
            issues.append(f"Row {line_no}: '{email or '(empty)'}' is not enrolled in this course.")
            continue
        matched.add(email)
        for i, comp in columns.items():
            cell = row[i].strip() if i < len(row) else ""
            if not cell:
                continue
            if cell.lower() in _EXCUSED_WORDS:
                changes.append(GradeChange(student_id=str(student["_id"]), component_id=comp["id"], excused=True))
                continue
            try:
                value = float(cell.replace(",", "."))
            except ValueError:
                issues.append(f"Row {line_no}, {comp['name']}: '{cell}' is not a number.")
                continue
            if not 0 <= value <= comp["max_score"]:
                issues.append(f"Row {line_no}, {comp['name']}: {value:g} is outside 0–{comp['max_score']:g}.")
                continue
            changes.append(GradeChange(student_id=str(student["_id"]), component_id=comp["id"], value=value))

    return ImportPreview(changes=changes, matched_students=len(matched), issues=issues[:50])


# ============================================================
# Step 5 — Publish items, Incomplete, Review, Publish final grades
# ============================================================

async def _owner_draft(course_id: str, user: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    _require_owner(course, user)
    gradebook = _require_draft(await gradebooks_collection.find_one({"course_id": course["_id"]}))
    return course, gradebook


@router.post(
    "/courses/{course_id}/gradebook/components/{component_id}/publish",
    response_model=GradebookResponse,
    summary="Show (or hide) one item's marks to students, e.g. the Midterm",
)
async def publish_component(
    course_id: str,
    component_id: str,
    payload: ComponentPublishRequest,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> GradebookResponse:
    course, gradebook = await _owner_draft(course_id, user)
    comp = next((c for c in gradebook["components"] if c["id"] == component_id), None)
    if comp is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Assessment item not found.")

    await gradebooks_collection.update_one(
        {"_id": gradebook["_id"], "components.id": component_id},
        {"$set": {"components.$.is_published": payload.publish}},
    )
    if payload.publish and not comp.get("is_published"):
        # Notify only the FIRST time this item is shown (hide → show again stays quiet).
        shown_before = await grade_audit_logs_collection.find_one(
            {"course_id": course["_id"], "action": "item_published", "component_id": comp["id"]}, {"_id": 1}
        )
        await log_grade_event(course_id=course["_id"], action="item_published", actor=user, component=comp)
    if payload.publish and not comp.get("is_published") and not shown_before:
        await notify_course_students(
            course["_id"], "grade_published",
            f"{comp['name']} marks are now available for {course['title']}.",
            link=f"/my-grades/{course['_id']}",
        )
    gradebook = await gradebooks_collection.find_one({"_id": gradebook["_id"]})
    return await _build_gradebook(course, gradebook, user)


@router.patch(
    "/courses/{course_id}/gradebook/students/{student_id}/incomplete",
    response_model=GradebookResponse,
    summary="Mark a student Incomplete (I) — their result is finalised later by the admin",
)
async def set_incomplete(
    course_id: str,
    student_id: str,
    payload: IncompleteRequest,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> GradebookResponse:
    course, gradebook = await _owner_draft(course_id, user)
    sid = _oid(student_id, "student id")
    if not await enrollments_collection.find_one({"course_id": course["_id"], "student_id": sid}):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This student is not enrolled in this course.")
    reason = (payload.reason or "").strip() or None
    if payload.incomplete and (reason is None or len(reason) < 3):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Give a reason for marking this student Incomplete.")

    now = datetime.now(timezone.utc)
    await grade_records_collection.update_one(
        {"course_id": course["_id"], "student_id": sid},
        {
            "$set": {"incomplete": payload.incomplete, "incomplete_reason": reason if payload.incomplete else None, "updated_at": now},
            "$setOnInsert": {"course_id": course["_id"], "student_id": sid, "created_at": now},
        },
        upsert=True,
    )
    student = await users_collection.find_one({"_id": sid}, {"name": 1})
    await log_grade_event(
        course_id=course["_id"],
        action="incomplete_set" if payload.incomplete else "incomplete_cleared",
        actor=user, student=student, reason=reason,
    )
    return await _build_gradebook(course, gradebook, user)


def _review(book: GradebookResponse, pass_mark: float) -> dict[str, Any]:
    """Readiness checks + results preview, from an assembled gradebook."""
    comps = {c.id: c for c in book.components}
    issues: list[ReviewIssue] = []
    rows: list[ReviewRow] = []
    dist: dict[str, int] = {}
    finals: list[float] = []
    passed = failed = incomplete = 0

    for s in book.students:
        if s.late_enrollment:
            continue
        if s.incomplete:
            incomplete += 1
            rows.append(ReviewRow(student_id=s.student_id, name=s.name, email=s.email, letter="I", incomplete=True))
            continue
        if s.result.ng:   # NG from absences: the result is fixed, missing marks don't block publishing
            failed += 1
            dist["NG"] = dist.get("NG", 0) + 1
            rows.append(ReviewRow(student_id=s.student_id, name=s.name, email=s.email,
                                  final_percent=s.result.final_percent, letter="NG", passed=False))
            continue
        missing, ungraded, pending = [], [], []
        for cid, cell in s.cells.items():
            if cell.excused or cell.value is not None:
                continue
            name = comps[cid].name
            if cell.ungraded:
                ungraded.append(name)
            elif cell.pending:
                pending.append(name)
            else:
                missing.append(name)
        for kind, items in (("missing", missing), ("ungraded", ungraded), ("pending", pending)):
            if items:
                issues.append(ReviewIssue(student_id=s.student_id, name=s.name, kind=kind, items=items))

        r = s.result
        ok = None if r.final_percent is None else r.final_percent >= pass_mark
        if r.final_percent is not None:
            finals.append(r.final_percent)
            passed += ok
            failed += not ok
        if r.letter:
            dist[r.letter] = dist.get(r.letter, 0) + 1
        rows.append(ReviewRow(student_id=s.student_id, name=s.name, email=s.email,
                              final_percent=r.final_percent, letter=r.letter, passed=ok))

    def count(kind: str) -> int:
        return len({i.student_id for i in issues if i.kind == kind})

    blockers = []
    total = len([s for s in book.students if not s.late_enrollment])
    if total == 0:
        blockers.append("No students are enrolled in this course.")
    if count("missing"):
        blockers.append(f"{count('missing')} student(s) are missing marks — enter them, use EX, or mark the student Incomplete.")
    if count("ungraded"):
        blockers.append(f"{count('ungraded')} student(s) have assignment submissions that aren't graded yet.")
    if count("pending"):
        blockers.append(f"{count('pending')} student(s) have linked assignments that aren't due yet.")
    if total and all(s.result.all_excused for s in book.students if not s.incomplete and not s.late_enrollment) and total > incomplete:
        blockers.append("Every item is excused for all students — there is nothing to grade.")

    return {
        "ready": not blockers,
        "blockers": blockers,
        "issues": issues,
        "students_total": total,
        "complete_count": len(finals),
        "incomplete_count": incomplete,
        "average": round(sum(finals) / len(finals), 2) if finals else None,
        "pass_count": passed,
        "fail_count": failed,
        "distribution": dist,
        "rows": rows,
    }


@router.get(
    "/courses/{course_id}/gradebook/review",
    response_model=ReviewResponse,
    summary="Is everything ready to publish? + results preview (owner or admin)",
)
async def review_gradebook(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> ReviewResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    if not (_is_owner(course, user) or user["role"] == "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the instructor who teaches this course can review its grades.")
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    if gradebook is None or not gradebook.get("components"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set up the grading configuration first.")

    book = await _build_gradebook(course, gradebook, user)
    pass_mark = gradebook.get("published_pass_mark", book.pass_mark)
    data = _review(book, pass_mark)
    published = gradebook.get("status") == "published"
    if published:
        data["ready"], data["blockers"], data["issues"] = False, [], []
    return ReviewResponse(
        status=gradebook.get("status", "draft"),
        pass_mark=pass_mark,
        published_at=_utc(gradebook.get("published_at")),
        published_by_name=gradebook.get("published_by_name"),
        **data,
    )


@router.post(
    "/courses/{course_id}/gradebook/publish",
    response_model=ReviewResponse,
    summary="Publish FINAL grades — official, visible to students, and locked (course owner)",
)
async def publish_final_grades(
    course_id: str,
    payload: PublishRequest,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> ReviewResponse:
    """
    1. Re-checks readiness on the server (never trusts the browser).
    2. Saves a SNAPSHOT of every student's marks, %, letter and pass/fail.
       Later changes to assignments or to the university scale can't alter it.
    3. Sets the gradebook to Published → every edit endpoint now returns 409.
    After this, only the admin can correct a result (with a recorded reason).
    """
    if not payload.confirm:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Please confirm that results become official and locked.")
    course, gradebook = await _owner_draft(course_id, user)

    settings = await get_grading_settings()
    book = await _build_gradebook(course, gradebook, user)
    data = _review(book, settings["pass_mark"])
    if not data["ready"]:
        raise HTTPException(status.HTTP_409_CONFLICT, detail={"code": "not_ready", "blockers": data["blockers"]})

    now = datetime.now(timezone.utc)
    points = {e["letter"]: e.get("points") for e in settings["scale"]}
    for s in book.students:
        sid = ObjectId(s.student_id)
        if s.incomplete:
            result = ResultOut(letter="I").model_dump()
            passed = None
        elif s.result.ng:
            result = s.result.model_dump()
            passed = False
        else:
            result = s.result.model_dump()
            passed = s.result.final_percent >= settings["pass_mark"]
        await grade_records_collection.update_one(
            {"course_id": course["_id"], "student_id": sid},
            {
                "$set": {
                    "final": {
                        "cells": {cid: cell.model_dump(exclude={"history"}) for cid, cell in s.cells.items()},
                        "result": result,
                        "passed": passed,
                        "points": None if s.incomplete else (0.0 if s.result.ng else points.get(s.result.letter)),
                        "incomplete": s.incomplete,
                        "published_at": now,
                    },
                    "updated_at": now,
                },
                "$setOnInsert": {"course_id": course["_id"], "student_id": sid, "created_at": now},
            },
            upsert=True,
        )

    await gradebooks_collection.update_one(
        {"_id": gradebook["_id"]},
        {
            "$set": {
                "status": "published",
                "published_at": now,
                "published_by": user["_id"],
                "published_by_name": user.get("name"),
                "published_scale": settings["scale"],
                "published_pass_mark": settings["pass_mark"],
                "components": [{**c, "is_published": True} for c in gradebook["components"]],
            }
        },
    )
    await log_grade_event(course_id=course["_id"], action="final_published", actor=user)
    await notify_course_students(
        course["_id"], "final_grades",
        f"Your teacher has published your final grade for {course['title']}.",
        link=f"/my-grades/{course['_id']}",
    )
    return await review_gradebook(course_id, user)



# ============================================================
# Step 6 — Student view
# ============================================================

def _my_items(comps: list[dict[str, Any]], cells: dict[str, CellOut]) -> list[MyItem]:
    """Hide every item the teacher hasn't shown. Unpublished marks never leave the server."""
    out = []
    for c in comps:
        cell = cells.get(c["id"]) or CellOut()
        if not c.get("is_published"):
            item_status, value = "hidden", None
        elif cell.excused:
            item_status, value = "excused", None
        elif cell.value is None:
            item_status, value = "not_graded", None
        else:
            item_status, value = "graded", cell.value
        out.append(MyItem(
            id=c["id"], name=c["name"], category=c.get("category"), weight=c["weight"],
            max_score=c["max_score"], source=c["source"], status=item_status, value=value,
        ))
    return out


def _my_result(gradebook: dict[str, Any], record: dict[str, Any]) -> Optional[MyResult]:
    """Official result from the publish-time snapshot — None before publishing."""
    if gradebook.get("status") != "published":
        return None
    final = record.get("final")
    if final is None:  # enrolled after publishing
        return None
    res = final.get("result", {})
    return MyResult(
        final_percent=None if final.get("incomplete") else res.get("final_percent"),
        letter=res.get("letter"),
        passed=final.get("passed"),
        incomplete=bool(final.get("incomplete")),
        published_at=_utc(final.get("published_at")),
    )


async def _my_cells(gradebook: dict[str, Any], student_id: ObjectId, record: dict[str, Any]) -> dict[str, CellOut]:
    comps = gradebook.get("components", [])
    if gradebook.get("status") == "published" and record.get("final"):
        return {cid: CellOut(**c) for cid, c in record["final"].get("cells", {}).items()}
    assignments, submissions = await _linked_data(comps, [student_id])
    projects = await _project_data(comps)
    return _live_cells(comps, student_id, record.get("scores", {}), assignments, submissions, datetime.now(timezone.utc), projects)


@router.get(
    "/me/grades",
    response_model=list[MyGradeSummary],
    summary="Student: my grades in every course I'm enrolled in",
)
async def list_my_grades(
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[MyGradeSummary]:
    enrolls = await enrollments_collection.find({"student_id": user["_id"]}).sort("enrolled_at", -1).to_list(None)
    if not enrolls:
        return []
    ids = [e["course_id"] for e in enrolls]
    courses = {c["_id"]: c for c in await courses_collection.find({"_id": {"$in": ids}}).to_list(None)}
    books = {b["course_id"]: b for b in await gradebooks_collection.find({"course_id": {"$in": ids}}).to_list(None)}
    records = {
        r["course_id"]: r
        for r in await grade_records_collection.find({"course_id": {"$in": ids}, "student_id": user["_id"]}).to_list(None)
    }

    out = []
    for cid in ids:
        course = courses.get(cid)
        if course is None:
            continue
        book = books.get(cid)
        comps = (book or {}).get("components", [])
        out.append(MyGradeSummary(
            course_id=str(cid),
            course_title=course["title"],
            thumbnail_url=thumbnail_url(course),
            status=(book.get("status", "draft") if book and comps else "not_configured"),
            visible_count=sum(1 for c in comps if c.get("is_published")),
            total_count=len(comps),
            result=_my_result(book, records.get(cid, {})) if book else None,
        ))
    return out


@router.get(
    "/courses/{course_id}/gradebook/mine",
    response_model=MyCourseGrades,
    summary="Student: my marks in one course (only items the teacher has shown)",
)
async def get_my_course_grades(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> MyCourseGrades:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    if not await enrollments_collection.find_one({"course_id": course["_id"], "student_id": user["_id"]}):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only see grades for courses you're enrolled in.")

    settings = await get_grading_settings()
    instructor = await users_collection.find_one({"_id": course["instructor_id"]}, {"name": 1})
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    comps = (gradebook or {}).get("components", [])
    if gradebook is None or not comps:
        return MyCourseGrades(
            course_id=str(course["_id"]), course_title=course["title"],
            instructor_name=(instructor or {}).get("name"), status="not_configured", items=[],
            scale=settings["scale"], pass_mark=settings["pass_mark"], visible_count=0, total_count=0,
        )

    record = await grade_records_collection.find_one({"course_id": course["_id"], "student_id": user["_id"]}) or {}
    cells = await _my_cells(gradebook, user["_id"], record)
    items = _my_items(comps, cells)
    mark_hist, result_hist = await _history(course["_id"], user["_id"], for_student=True)
    for item in items:
        if item.status != "hidden":
            item.history = mark_hist.get((str(user["_id"]), item.id), [])
    result = _my_result(gradebook, record)
    if result is not None:
        result.history = result_hist.get(str(user["_id"]), [])
    return MyCourseGrades(
        course_id=str(course["_id"]),
        course_title=course["title"],
        instructor_name=(instructor or {}).get("name"),
        status=gradebook.get("status", "draft"),
        items=items,
        result=result,
        scale=gradebook.get("published_scale") or settings["scale"],
        pass_mark=gradebook.get("published_pass_mark", settings["pass_mark"]),
        visible_count=sum(1 for i in items if i.status != "hidden"),
        total_count=len(items),
    )



# ============================================================
# Step 7 — Admin corrections after publishing
# ============================================================

@router.get(
    "/admin/gradebooks",
    response_model=list[AdminGradebookSummary],
    summary="Admin: every course whose final grades are published",
)
async def list_published_gradebooks(
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> list[AdminGradebookSummary]:
    books = await gradebooks_collection.find({"status": "published"}).sort("published_at", -1).to_list(None)
    if not books:
        return []
    ids = [b["course_id"] for b in books]
    courses = {c["_id"]: c for c in await courses_collection.find({"_id": {"$in": ids}}).to_list(None)}
    instructors = {
        u["_id"]: u
        for u in await users_collection.find(
            {"_id": {"$in": [c["instructor_id"] for c in courses.values()]}}, {"name": 1}
        ).to_list(None)
    }
    counts: dict[ObjectId, list[int]] = {}
    for r in await grade_records_collection.find(
        {"course_id": {"$in": ids}, "final": {"$exists": True}}, {"course_id": 1, "final.incomplete": 1}
    ).to_list(None):
        n = counts.setdefault(r["course_id"], [0, 0])
        n[0] += 1
        n[1] += bool(r["final"].get("incomplete"))

    out = []
    for b in books:
        course = courses.get(b["course_id"])
        if course is None:
            continue
        total, inc = counts.get(b["course_id"], [0, 0])
        out.append(AdminGradebookSummary(
            course_id=str(course["_id"]),
            course_title=course["title"],
            instructor_name=instructors.get(course["instructor_id"], {}).get("name"),
            published_at=_utc(b.get("published_at")),
            student_count=total,
            incomplete_count=inc,
        ))
    return out


def _result_label(final: Optional[dict[str, Any]]) -> Optional[str]:
    if not final:
        return None
    if final.get("incomplete"):
        return "I"
    r = final.get("result", {})
    return f"{r.get('letter')} ({r.get('final_percent'):g}%)" if r.get("final_percent") is not None else r.get("letter")


@router.patch(
    "/admin/gradebooks/{course_id}/students/{student_id}",
    response_model=GradebookResponse,
    summary="Admin: correct a published result (reason required, every change logged)",
)
async def admin_correct_student(
    course_id: str,
    student_id: str,
    payload: CorrectionRequest,
    admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> GradebookResponse:
    """
    Used for mistakes found after publishing and to finalise Incomplete (I) students.
      - Only works on PUBLISHED gradebooks (before that, the teacher edits normally).
      - Recalculates with the scale & pass mark saved at publish time.
      - An Incomplete student becomes a normal result once every item has a mark or EX.
      - Writes one audit entry per changed mark + one for the result.
    """
    course = await _get_course_or_404(_oid(course_id, "course id"))
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    if gradebook is None or gradebook.get("status") != "published":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "These grades aren't published yet — the instructor can still edit them.",
        )
    sid = _oid(student_id, "student id")
    if not await enrollments_collection.find_one({"course_id": course["_id"], "student_id": sid}):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This student is not enrolled in this course.")

    comps = {c["id"]: c for c in gradebook["components"]}
    record = await grade_records_collection.find_one({"course_id": course["_id"], "student_id": sid}) or {}
    old_final = record.get("final")
    old_cells: dict[str, dict[str, Any]] = (old_final or {}).get("cells", {})
    new_cells = {cid: dict(old_cells.get(cid) or CellOut().model_dump()) for cid in comps}

    now = datetime.now(timezone.utc)
    changed: list[tuple[dict[str, Any], Optional[str], Optional[str]]] = []
    for ch in payload.cells:
        comp = comps.get(ch.component_id)
        if comp is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "One of the assessment items doesn't exist.")
        if ch.value is not None and ch.value > comp["max_score"]:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"'{comp['name']}' is out of {comp['max_score']:g} — {ch.value:g} is too high.",
            )
        old_label = cell_label(old_cells.get(comp["id"]))
        new_label = "EX" if ch.excused else (None if ch.value is None else f"{ch.value:g}")
        if old_label == new_label:
            continue
        new_cells[comp["id"]] = CellOut(
            value=None if ch.excused or ch.value is None else round(ch.value, 2),
            excused=ch.excused,
            source="override" if comp["source"] != "manual" else "manual",
            reason=payload.reason,
        ).model_dump(exclude={"history"})
        changed.append((comp, old_label, new_label))

    if not changed:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Nothing changed.")

    # Recalculate with the scale saved at publish time.
    scale = gradebook.get("published_scale") or (await get_grading_settings())["scale"]
    pass_mark = gradebook.get("published_pass_mark", 60)
    res = compute_final(gradebook["components"], new_cells)
    was_incomplete = bool((old_final or {}).get("incomplete"))

    if res["complete"]:
        letter = letter_for(res["final_percent"], scale)
        points = {e["letter"]: e.get("points") for e in scale}
        final = {
            "cells": new_cells,
            "result": ResultOut(
                final_percent=res["final_percent"], current_percent=res["current_percent"],
                earned_points=res["earned_points"], letter=letter, complete=True,
                missing_count=0, all_excused=res["all_excused"],
            ).model_dump(),
            "passed": res["final_percent"] >= pass_mark,
            "points": points.get(letter),
            "incomplete": False,
        }
    elif was_incomplete:
        # Still waiting for other marks — stays "I".
        final = {"cells": new_cells, "result": ResultOut(letter="I").model_dump(),
                 "passed": None, "points": None, "incomplete": True}
    else:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "After this correction the result would be incomplete — every item needs a mark or EX.",
        )

    final.update({
        "published_at": (old_final or {}).get("published_at") or now,
        "corrected_at": now,
        "corrected_by": admin["_id"],
        "corrected_by_name": admin.get("name"),
    })
    await grade_records_collection.update_one(
        {"course_id": course["_id"], "student_id": sid},
        {
            "$set": {"final": final, "updated_at": now, **({"incomplete": False} if not final["incomplete"] else {})},
            "$setOnInsert": {"course_id": course["_id"], "student_id": sid, "created_at": now},
        },
        upsert=True,
    )

    student = await users_collection.find_one({"_id": sid}, {"name": 1})
    for comp, old_label, new_label in changed:
        await log_grade_event(
            course_id=course["_id"], action="admin_correction", actor=admin, student=student,
            component=comp, old_value=old_label, new_value=new_label, reason=payload.reason,
        )
    old_res, new_res = _result_label(old_final), _result_label(final)
    await notify_user(
        sid, "grade_corrected",
        (f"Your final result for {course['title']} is now available: {new_res}."
         if was_incomplete and not final["incomplete"]
         else f"Your grades in {course['title']} were corrected by the administration."),
        course_id=course["_id"], link=f"/my-grades/{course['_id']}",
    )
    if old_res != new_res:
        await log_grade_event(
            course_id=course["_id"],
            action="incomplete_resolved" if was_incomplete and not final["incomplete"] else "result_corrected",
            actor=admin, student=student, old_value=old_res, new_value=new_res, reason=payload.reason,
        )

    gradebook = await gradebooks_collection.find_one({"_id": gradebook["_id"]})
    return await _build_gradebook(course, gradebook, admin)



# ============================================================
# Step 10 — Teacher analytics
# ============================================================

@router.get(
    "/courses/{course_id}/gradebook/analytics",
    response_model=AnalyticsResponse,
    summary="Class statistics for the teacher (owner or admin)",
)
async def gradebook_analytics(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(require_instructor)],
) -> AnalyticsResponse:
    """
    Works during the term AND after publishing:
      - each student's percentage = their final result, or their result "so far"
        when some marks are still missing (flagged as partial);
      - Incomplete (I) students are left out of the statistics.
    """
    course = await _get_course_or_404(_oid(course_id, "course id"))
    if not (_is_owner(course, user) or user["role"] == "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the instructor who teaches this course can see its analytics.")
    gradebook = await gradebooks_collection.find_one({"course_id": course["_id"]})
    if gradebook is None or not gradebook.get("components"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Set up the grading configuration first.")

    book = await _build_gradebook(course, gradebook, user)
    pass_mark = book.pass_mark
    comps = book.components
    students = [s for s in book.students if not s.late_enrollment]
    active = [s for s in students if not s.incomplete]

    # ---- per-student percentage + at-risk ----
    percents: list[float] = []
    partial = 0
    at_risk: list[AtRiskStudent] = []
    for s in active:
        r = s.result
        pct = r.final_percent if r.complete else r.current_percent
        if pct is None:
            continue
        percents.append(pct)
        is_partial = not r.complete
        partial += is_partial

        reachable = None
        if is_partial:
            counted = sum(c.weight for c in comps if not s.cells[c.id].excused)
            missing_w = sum(c.weight for c in comps if not s.cells[c.id].excused and s.cells[c.id].value is None)
            reachable = round(r.earned_points + (missing_w / counted * 100 if counted else 0), 2)
        if pct < pass_mark:
            at_risk.append(AtRiskStudent(
                student_id=s.student_id, name=s.name, email=s.email, percent=pct, is_partial=is_partial,
                max_reachable=reachable,
                cannot_pass=(reachable is not None and reachable < pass_mark) or not is_partial,
            ))
    at_risk.sort(key=lambda a: a.percent if a.percent is not None else 0)

    n = len(percents)
    ordered = sorted(percents)
    median = None
    if n:
        median = ordered[n // 2] if n % 2 else (ordered[n // 2 - 1] + ordered[n // 2]) / 2
    passed = sum(p >= pass_mark for p in percents)

    # ---- letter distribution (scale order, highest first) ----
    scale = sorted(book.scale, key=lambda e: e.min_percent, reverse=True)
    counts: dict[str, int] = {e.letter: 0 for e in scale}
    for p in percents:
        letter = letter_for(p, [e.model_dump() for e in scale])
        if letter:
            counts[letter] += 1
    distribution = []
    for i, e in enumerate(scale):
        upper = 100 if i == 0 else scale[i - 1].min_percent
        distribution.append({"letter": e.letter, "count": counts[e.letter], "failing": upper <= pass_mark})

    # ---- histogram in 10-point buckets ----
    buckets = [0] * 10
    for p in percents:
        buckets[min(int(p // 10), 9)] += 1
    histogram = [{"range": f"{i * 10}–{i * 10 + 9 if i < 9 else 100}", "count": buckets[i]} for i in range(10)]

    # ---- per assessment item ----
    comp_stats: list[ComponentStats] = []
    for c in comps:
        vals, missing, excused, below = [], 0, 0, 0
        for s in active:
            cell = s.cells[c.id]
            if cell.excused:
                excused += 1
            elif cell.value is None:
                missing += 1
            else:
                vals.append(cell.value)
                below += (cell.value / c.max_score * 100) < pass_mark
        comp_stats.append(ComponentStats(
            id=c.id, name=c.name, category=c.category, weight=c.weight, max_score=c.max_score,
            average_pct=round(sum(vals) / len(vals) / c.max_score * 100, 2) if vals else None,
            highest=max(vals) if vals else None,
            lowest=min(vals) if vals else None,
            graded_count=len(vals), missing_count=missing, excused_count=excused, below_pass_count=below,
        ))

    return AnalyticsResponse(
        status=book.status,
        pass_mark=pass_mark,
        students_total=len(students),
        counted_students=n,
        partial_count=partial,
        incomplete_count=len(students) - len(active),
        average=round(sum(percents) / n, 2) if n else None,
        median=round(median, 2) if median is not None else None,
        highest=max(percents) if n else None,
        lowest=min(percents) if n else None,
        pass_count=passed,
        fail_count=n - passed,
        pass_rate=round(passed / n * 100, 1) if n else None,
        fail_rate=round((n - passed) / n * 100, 1) if n else None,
        letter_distribution=distribution,
        histogram=histogram,
        components=comp_stats,
        at_risk=at_risk,
    )



# ============================================================
# Step 11 — Recent corrections (admin)
# ============================================================

@router.get(
    "/admin/grade-corrections/log",
    response_model=list[CorrectionLogEntry],
    summary="Admin: the most recent corrections to published results",
)
async def recent_corrections(
    _admin: Annotated[dict[str, Any], Depends(require_admin)],
    limit: int = 50,
) -> list[CorrectionLogEntry]:
    limit = max(1, min(limit, 200))
    logs = await grade_audit_logs_collection.find(
        {"action": {"$in": ["admin_correction"] + RESULT_ACTIONS}}
    ).sort("created_at", -1).limit(limit).to_list(None)
    titles = {
        c["_id"]: c["title"]
        for c in await courses_collection.find(
            {"_id": {"$in": list({l["course_id"] for l in logs})}}, {"title": 1}
        ).to_list(None)
    }
    return [
        CorrectionLogEntry(
            course_id=str(l["course_id"]),
            course_title=titles.get(l["course_id"], "Deleted course"),
            student_name=l.get("student_name"),
            item=l.get("component_name"),
            old_value=l.get("old_value"),
            new_value=l.get("new_value"),
            reason=l.get("reason"),
            action=l["action"],
            actor_name=l.get("actor_name"),
            changed_at=_utc(l["created_at"]),
        )
        for l in logs
    ]
