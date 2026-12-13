"""
Notification creation helpers.

notify_course_students() -> fan-out to every student enrolled in a course.
    Used by: materials, assignments, live sessions, announcements, quizzes,
             instructor forum threads.

notify_user() -> a single notification for one specific user.
    Used by: grading, forum replies, accepted answers, gradebook changes.

Both accept an optional `link` (a frontend path like "/forum/threads/abc")
so clicking the notification opens the exact page, not just the course.

Centralising this in a service module prevents code drift between callers.
"""

from datetime import datetime, timezone
from typing import Literal, Optional

from bson import ObjectId

from app.database import enrollments_collection, notifications_collection


NotificationType = Literal[
    "new_material",
    "new_assignment",
    "new_lecture",
    "announcement",
    "grade_posted",
    "new_quiz",
    "forum_thread",
    "forum_reply",
    "grade_published",   # an assessment's marks became visible / a visible mark changed
    "final_grades",      # final results published
    "grade_corrected",   # admin corrected a published result
    "new_project",       # a course project was published
    "session_reminder",  # a class starts soon
    "session_changed",   # a class was rescheduled or cancelled
    "attendance",        # absence warnings, NG, medical report decisions
]


async def notify_course_students(
    course_id: ObjectId,
    notif_type: NotificationType,
    message: str,
    link: Optional[str] = None,
    exclude_user_id: Optional[ObjectId] = None,
) -> int:
    """
    Create one notification per student enrolled in `course_id`.
    Returns the number of notifications created.
    """
    enrollments = await enrollments_collection.find(
        {"course_id": course_id}
    ).to_list(length=None)

    now = datetime.now(timezone.utc)
    docs = [
        {
            "user_id": e["student_id"],
            "type": notif_type,
            "message": message,
            "course_id": course_id,
            "link": link,
            "is_read": False,
            "created_at": now,
        }
        for e in enrollments
        if e["student_id"] != exclude_user_id
    ]

    if not docs:
        return 0

    await notifications_collection.insert_many(docs)
    return len(docs)


async def notify_user(
    user_id: ObjectId,
    notif_type: NotificationType,
    message: str,
    course_id: Optional[ObjectId] = None,
    link: Optional[str] = None,
) -> None:
    """Create a single notification for one user."""
    await notifications_collection.insert_one(
        {
            "user_id": user_id,
            "type": notif_type,
            "message": message,
            "course_id": course_id,
            "link": link,
            "is_read": False,
            "created_at": datetime.now(timezone.utc),
        }
    )
