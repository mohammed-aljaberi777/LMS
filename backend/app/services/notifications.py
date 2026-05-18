"""
Notification creation helpers.

Used by:
  - materials.py — when a new material is uploaded.
  - notifications.py — when an instructor posts an announcement.

Centralising this in a service module prevents code drift between the
two callers.
"""

from datetime import datetime, timezone
from typing import Literal

from bson import ObjectId

from app.database import enrollments_collection, notifications_collection


async def notify_course_students(
    course_id: ObjectId,
    notif_type: Literal["new_material", "new_assignment", "new_lecture", "announcement"],
    message: str,
) -> int:
    """
    Create one notification per student enrolled in `course_id`.
    Returns the number of notifications created.
    """
    enrollments = await enrollments_collection.find(
        {"course_id": course_id}
    ).to_list(length=None)

    if not enrollments:
        return 0

    now = datetime.now(timezone.utc)
    docs = [
        {
            "user_id": e["student_id"],
            "type": notif_type,
            "message": message,
            "course_id": course_id,
            "is_read": False,
            "created_at": now,
        }
        for e in enrollments
    ]

    await notifications_collection.insert_many(docs)
    return len(docs)
