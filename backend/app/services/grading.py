"""
Grading service — the ONE place where grade maths lives.

Every page (teacher table, student view, publishing, analytics) calls these
helpers, so the same student can never get two different results.

Step 1 adds: default settings + percent → letter conversion.
Later steps add: weighted final calculation, excused redistribution, etc.
"""

from datetime import datetime, timezone
from typing import Any, Optional

from bson import ObjectId

from app.database import grading_settings_collection

SETTINGS_ID = "global"  # single settings document

# Built-in defaults until the admin saves their own (the admin can change all of it).
DEFAULT_SCALE: list[dict[str, Any]] = [
    {"letter": "A", "min_percent": 90, "points": 4.0},
    {"letter": "B+", "min_percent": 85, "points": 3.5},
    {"letter": "B", "min_percent": 80, "points": 3.0},
    {"letter": "C+", "min_percent": 75, "points": 2.5},
    {"letter": "C", "min_percent": 70, "points": 2.0},
    {"letter": "D+", "min_percent": 65, "points": 1.5},
    {"letter": "D", "min_percent": 60, "points": 1.0},
    {"letter": "F", "min_percent": 0, "points": 0.0},
]
DEFAULT_PASS_MARK = 60.0


async def get_grading_settings() -> dict[str, Any]:
    """Return the saved settings, or the built-in defaults if none are saved."""
    doc = await grading_settings_collection.find_one({"_id": SETTINGS_ID})
    if doc is None:
        return {
            "scale": DEFAULT_SCALE,
            "pass_mark": DEFAULT_PASS_MARK,
            "updated_at": None,
            "updated_by_name": None,
            "is_default": True,
        }
    doc["is_default"] = False
    return doc


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


# ============================================================
# Linked assignments → component score
# ============================================================

def linked_cell(
    component: dict[str, Any],
    student_id: ObjectId,
    assignments: dict[str, dict[str, Any]],
    submissions: dict[tuple[str, ObjectId], dict[str, Any]],
    now: datetime,
) -> dict[str, Any]:
    """
    Score of a "Linked assignments" component for one student.

    Per assignment:
      graded submission        -> counts (grade / max_points)
      submitted, not graded    -> 'ungraded' (teacher must grade it before publishing)
      no submission, due passed-> counts as 0
      no submission, not due   -> 'pending' (not counted yet)

    method "equal":  average of the percentages (each assignment counts the same)
    method "points": total earned / total possible (bigger assignments count more)
    """
    earned, possible, ratios = 0.0, 0.0, []
    pending = ungraded = 0
    for aid in component.get("assignment_ids", []):
        a = assignments.get(aid)
        if a is None:  # assignment was deleted → ignore it
            continue
        max_pts = float(a.get("max_points", 100)) or 100.0
        sub = submissions.get((aid, student_id))
        if sub is not None:
            if sub.get("grade") is None:
                ungraded += 1
                continue
            got = float(sub["grade"])
        elif _utc(a.get("due_date")) and _utc(a["due_date"]) < now:
            got = 0.0
        else:
            pending += 1
            continue
        earned += got
        possible += max_pts
        ratios.append(got / max_pts)

    value: Optional[float] = None
    if ratios and not pending and not ungraded:
        ratio = (sum(ratios) / len(ratios)) if component.get("assignment_method", "equal") == "equal" else earned / possible
        value = round(ratio * component["max_score"], 2)
    return {"value": value, "pending": pending, "ungraded": ungraded}


# ============================================================
# Linked project → component score
# ============================================================

def project_cell(component: dict[str, Any], student_id: ObjectId, projects: dict[str, dict[str, Any]], now: datetime) -> dict[str, Any]:
    """
    Score of a "Linked project" component for one student.

    individual points = team points × the student's share (peer evaluation),
                        capped at the project's total
    value             = individual points ÷ project total × component max

    Not ready yet:
      milestone not graded and its due date passed → 'ungraded' (blocks publishing)
      milestone not graded and not due yet         → 'pending'
      student in no team                            → no value (teacher enters / excuses it)
    """
    p = projects.get(component.get("project_id") or "")
    if p is None:
        return {"value": None, "pending": 0, "ungraded": 0}
    member = p["members"].get(student_id)
    if member is None or not p["milestones"]:
        return {"value": None, "pending": 0, "ungraded": 0}
    team_id, factor = member
    grades = p["team_grades"].get(team_id, {})
    pending = ungraded = 0
    for m in p["milestones"]:
        if m["id"] in grades:
            continue
        if _utc(m["due_date"]) and _utc(m["due_date"]) < now:
            ungraded += 1
        else:
            pending += 1
    if pending or ungraded or not p["total"]:
        return {"value": None, "pending": pending, "ungraded": ungraded}
    individual = min(sum(grades.values()) * factor, p["total"])
    return {"value": round(individual / p["total"] * component["max_score"], 2), "pending": 0, "ungraded": 0}


# ============================================================
# Final percentage
# ============================================================

def compute_final(components: list[dict[str, Any]], cells: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """
    Weighted final result for one student.

    cells[cid] = {"value": float|None, "excused": bool}

    - Excused items are removed and their weight is shared by the others in
      proportion (e.g. Midterm 40 / Final 60, Midterm excused → Final = 100%).
    - final_percent is only set when every non-excused item has a mark.
    - current_percent = result so far over the items that DO have marks
      (used by the teacher table and, later, by the student tools).
    """
    counted_weight = earned = graded_weight = 0.0
    missing: list[str] = []
    for c in components:
        cell = cells.get(c["id"]) or {}
        if cell.get("excused"):
            continue
        counted_weight += c["weight"]
        v = cell.get("value")
        if v is None:
            missing.append(c["id"])
            continue
        earned += (float(v) / c["max_score"]) * c["weight"]
        graded_weight += c["weight"]

    final = round(earned / counted_weight * 100, 2) if counted_weight and not missing else None
    current = round(earned / graded_weight * 100, 2) if graded_weight else None
    return {
        "final_percent": final,
        "current_percent": current,
        "complete": final is not None,
        "missing": missing,
        # Points earned out of 100 so far (weights already applied) — e.g. "42 / 100".
        "earned_points": round(earned / counted_weight * 100, 2) if counted_weight else 0.0,
        "all_excused": counted_weight == 0,
    }


def letter_for(percent: Optional[float], scale: list[dict[str, Any]]) -> Optional[str]:
    """
    Convert a percentage to a letter using a scale.
    The scale is checked from the highest threshold down; the first threshold
    the student reaches wins. 89.99 stays B+ (no silent rounding up).
    """
    if percent is None:
        return None
    pct = round(percent, 2)
    for entry in sorted(scale, key=lambda e: e["min_percent"], reverse=True):
        if pct >= entry["min_percent"]:
            return entry["letter"]
    return None
