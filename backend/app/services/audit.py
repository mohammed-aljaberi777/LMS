"""
Grade audit log — who changed what, from what, to what, why, and when.

We only record IMPORTANT events (not every keystroke in a draft):
  - changing a mark that students can already see (published item)
  - marking a student Incomplete / removing it
  - publishing an item / publishing final grades
  - admin corrections after publishing (Step 7)

The History screen that reads this comes in Phase 3.
"""

from datetime import datetime, timezone
from typing import Any, Optional

from bson import ObjectId

from app.database import grade_audit_logs_collection


def cell_label(cell: Optional[dict[str, Any]]) -> Optional[str]:
    """Readable form of a stored cell: '42', 'EX', or None (empty / automatic)."""
    if not cell:
        return None
    if cell.get("excused"):
        return "EX"
    v = cell.get("value")
    return None if v is None else f"{v:g}"


async def log_grade_event(
    *,
    course_id: ObjectId,
    action: str,  # "mark_changed" | "incomplete_set" | "incomplete_cleared" | "item_published" | "final_published" | "admin_correction"
    actor: dict[str, Any],
    student: Optional[dict[str, Any]] = None,
    component: Optional[dict[str, Any]] = None,
    old_value: Optional[str] = None,
    new_value: Optional[str] = None,
    reason: Optional[str] = None,
) -> None:
    await grade_audit_logs_collection.insert_one(
        {
            "course_id": course_id,
            "action": action,
            "student_id": student["_id"] if student else None,
            "student_name": student.get("name") if student else None,
            "component_id": component["id"] if component else None,
            "component_name": component["name"] if component else None,
            "old_value": old_value,
            "new_value": new_value,
            "reason": reason,
            "actor_id": actor["_id"],
            "actor_name": actor.get("name"),
            "actor_role": actor.get("role"),
            "created_at": datetime.now(timezone.utc),
        }
    )
