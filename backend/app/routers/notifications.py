"""
Notification endpoints + course announcements.

GET    /notifications                        -> list my notifications (newest first)
PATCH  /notifications/{notification_id}/read -> mark one of mine as read
POST   /courses/{course_id}/announcements    -> instructor sends announcement
                                             (in-app for everyone; optionally by email too)
"""

from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status

from app.core.dependencies import get_current_user, require_instructor
from app.database import courses_collection, enrollments_collection, notifications_collection, users_collection
from app.models.notification import AnnouncementCreate, NotificationResponse
from app.services.email import app_link, is_allowed, queue_many, render
from app.services.notifications import notify_course_students


router = APIRouter(tags=["notifications"])


def _parse_object_id(raw: str, field_name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field_name} format.",
        )


def _notification_to_response(n: dict[str, Any]) -> NotificationResponse:
    return NotificationResponse(
        id=str(n["_id"]),
        user_id=str(n["user_id"]),
        type=n["type"],
        message=n["message"],
        course_id=str(n["course_id"]) if n.get("course_id") else None,
        link=n.get("link"),
        is_read=n["is_read"],
        created_at=n["created_at"],
    )


@router.get(
    "/notifications",
    response_model=list[NotificationResponse],
    summary="List the current user's notifications (newest first)",
)
async def list_my_notifications(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[NotificationResponse]:
    """
    Per-user scoped: never reveal anyone else's notifications.
    Identity comes from the JWT.
    """
    docs = await notifications_collection.find(
        {"user_id": current_user["_id"]}
    ).sort("created_at", -1).to_list(length=None)
    return [_notification_to_response(n) for n in docs]


@router.post(
    "/notifications/mark-all-read",
    summary="Mark all of my unread notifications as read",
)
async def mark_all_notifications_read(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> dict[str, Any]:
    """
    Bulk-update every unread notification for the calling user.
    Returns how many were affected.
    """
    result = await notifications_collection.update_many(
        {"user_id": current_user["_id"], "is_read": False},
        {"$set": {"is_read": True}},
    )
    return {"marked_read": result.modified_count}


@router.patch(
    "/notifications/{notification_id}/read",
    response_model=NotificationResponse,
    summary="Mark one of my notifications as read",
)
async def mark_notification_read(
    notification_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> NotificationResponse:
    notif_oid = _parse_object_id(notification_id, "notification id")

    notif = await notifications_collection.find_one({"_id": notif_oid})
    if notif is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )

    # Ownership rule: only the recipient can mark it read.
    if notif["user_id"] != current_user["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only modify your own notifications.",
        )

    if notif["is_read"]:
        # Already read — no-op, return as-is.
        return _notification_to_response(notif)

    await notifications_collection.update_one(
        {"_id": notif_oid},
        {"$set": {"is_read": True}},
    )
    notif["is_read"] = True
    return _notification_to_response(notif)


@router.post(
    "/courses/{course_id}/announcements",
    status_code=status.HTTP_201_CREATED,
    summary="Send an announcement to all enrolled students (owning instructor only)",
)
async def post_announcement(
    course_id: str,
    payload: AnnouncementCreate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> dict[str, Any]:
    """
    Creates one notification per enrolled student in the course.
    Returns a summary, not the notifications themselves.
    """
    course_oid = _parse_object_id(course_id, "course id")

    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )
    if course["instructor_id"] != instructor["_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only announce to courses you own.",
        )

    message = payload.message.strip()
    count = await notify_course_students(
        course_oid,
        "announcement",
        message,
        link=f"/courses/{course_id}",
    )

    emailed = skipped = 0
    if payload.send_email:
        ids = [e["student_id"] for e in await enrollments_collection.find({"course_id": course_oid}, {"student_id": 1}).to_list(None)]
        emails = [u["email"] for u in await users_collection.find({"_id": {"$in": ids}}, {"email": 1}).to_list(None) if u.get("email")]
        skipped = sum(1 for e in emails if not is_allowed(e))
        subject = (payload.subject or "").strip() or f"New announcement — {course['title']}"
        html_body, text = render(
            subject,
            [f"{instructor.get('name', 'Your teacher')} posted an announcement in {course['title']}:", *[p for p in message.split("\n") if p.strip()]],
            button=("Open the course", app_link(f"/courses/{course_id}")),
            footer=f"You receive this email because you're enrolled in {course['title']}. Reply to contact your teacher.",
        )
        emailed = await queue_many(emails, f"{course['title']}: {subject}" if payload.subject else subject, html_body, text,
                                   kind="announcement", meta={"course_id": course_id, "reply_to": instructor.get("email")})
        emailed -= skipped  # the skipped ones are recorded in the outbox but not delivered

    return {
        "message": "Announcement sent.",
        "recipients": count,
        "emailed": emailed,
        "email_skipped": skipped,
    }
