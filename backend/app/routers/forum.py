"""
Per-course discussion forum.

GET    /courses/{course_id}/forum/threads   -> list (search, filter, limit)
POST   /courses/{course_id}/forum/threads   -> new thread
GET    /forum/threads/{thread_id}           -> thread + all replies
PATCH  /forum/threads/{thread_id}           -> author edits title/body; instructor pins/locks
DELETE /forum/threads/{thread_id}           -> author or instructor (deletes replies too)
POST   /forum/threads/{thread_id}/replies   -> reply (blocked if locked, except for the instructor)
PATCH  /forum/replies/{reply_id}            -> author edits own reply
DELETE /forum/replies/{reply_id}            -> author or instructor
POST   /forum/threads/{thread_id}/accept    -> thread author or instructor marks the accepted answer

Access: the course's instructor, admins, and enrolled students only.
"Moderator" = course instructor or admin.
"""

import re
from datetime import datetime, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.dependencies import get_current_user
from app.database import (
    courses_collection,
    enrollments_collection,
    forum_replies_collection,
    forum_threads_collection,
    users_collection,
)
from app.models.forum import (
    AcceptRequest,
    AuthorOut,
    ReplyCreate,
    ReplyResponse,
    ReplyUpdate,
    ThreadCreate,
    ThreadDetailResponse,
    ThreadFilter,
    ThreadResponse,
    ThreadUpdate,
)
from app.services.notifications import notify_course_students, notify_user


router = APIRouter(tags=["forum"])


# ============================================================
# Helpers
# ============================================================

def _oid(raw: str, name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Invalid {name} format.")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _thread_link(thread_id: Any) -> str:
    return f"/forum/threads/{thread_id}"


async def _get_course_or_404(course_oid: ObjectId) -> dict[str, Any]:
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return course


async def _get_thread_or_404(thread_oid: ObjectId) -> dict[str, Any]:
    thread = await forum_threads_collection.find_one({"_id": thread_oid})
    if thread is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Discussion not found.")
    return thread


def _is_moderator(course: dict[str, Any], user: dict[str, Any]) -> bool:
    return course["instructor_id"] == user["_id"] or user["role"] == "admin"


async def _require_access(course: dict[str, Any], user: dict[str, Any]) -> bool:
    """Returns is_moderator. Raises 403 if the user can't use this forum."""
    if _is_moderator(course, user):
        return True
    enrolled = await enrollments_collection.find_one(
        {"course_id": course["_id"], "student_id": user["_id"]}
    )
    if enrolled is None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "You must be enrolled in this course to use its discussion forum.",
        )
    return False


async def _authors_by_id(ids: set[ObjectId]) -> dict[ObjectId, dict[str, Any]]:
    """One query for all authors on a page (no N+1)."""
    if not ids:
        return {}
    users = await users_collection.find(
        {"_id": {"$in": list(ids)}}, {"name": 1, "role": 1}
    ).to_list(length=None)
    return {u["_id"]: u for u in users}


def _author_out(author_id: ObjectId, authors: dict, course: dict[str, Any]) -> AuthorOut:
    u = authors.get(author_id)
    return AuthorOut(
        id=str(author_id),
        name=u["name"] if u else "Deleted user",
        role=u["role"] if u else "student",
        is_course_instructor=author_id == course["instructor_id"],
    )


def _thread_fields(
    t: dict[str, Any], user: dict[str, Any], course: dict[str, Any], authors: dict, is_mod: bool
) -> dict[str, Any]:
    is_author = t["author_id"] == user["_id"]
    locked = t.get("is_locked", False)
    return dict(
        id=str(t["_id"]),
        course_id=str(t["course_id"]),
        author=_author_out(t["author_id"], authors, course),
        title=t["title"],
        body=t["body"],
        is_pinned=t.get("is_pinned", False),
        is_locked=locked,
        is_resolved=t.get("accepted_reply_id") is not None,
        accepted_reply_id=str(t["accepted_reply_id"]) if t.get("accepted_reply_id") else None,
        reply_count=t.get("reply_count", 0),
        last_activity_at=_utc(t.get("last_activity_at") or t["created_at"]),
        created_at=_utc(t["created_at"]),
        edited_at=_utc(t.get("edited_at")),
        can_edit=is_author,
        can_delete=is_author or is_mod,
        can_moderate=is_mod,
        can_accept=is_author or is_mod,
        can_reply=(not locked) or is_mod,
    )


def _reply_out(
    r: dict[str, Any], thread: dict[str, Any], user: dict[str, Any],
    course: dict[str, Any], authors: dict, is_mod: bool,
) -> ReplyResponse:
    is_author = r["author_id"] == user["_id"]
    return ReplyResponse(
        id=str(r["_id"]),
        thread_id=str(r["thread_id"]),
        author=_author_out(r["author_id"], authors, course),
        body=r["body"],
        created_at=_utc(r["created_at"]),
        edited_at=_utc(r.get("edited_at")),
        is_accepted=thread.get("accepted_reply_id") == r["_id"],
        can_edit=is_author,
        can_delete=is_author or is_mod,
    )


async def _thread_detail(
    thread: dict[str, Any], user: dict[str, Any], course: dict[str, Any], is_mod: bool
) -> ThreadDetailResponse:
    replies = await forum_replies_collection.find(
        {"thread_id": thread["_id"]}
    ).sort("created_at", 1).to_list(length=None)
    authors = await _authors_by_id({thread["author_id"], *(r["author_id"] for r in replies)})
    return ThreadDetailResponse(
        **_thread_fields(thread, user, course, authors, is_mod),
        course_title=course.get("title"),
        replies=[_reply_out(r, thread, user, course, authors, is_mod) for r in replies],
    )


# ============================================================
# Threads
# ============================================================

@router.get(
    "/courses/{course_id}/forum/threads",
    response_model=list[ThreadResponse],
    summary="List discussions in a course (pinned first, then most recent activity)",
)
async def list_threads(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
    search: Optional[str] = None,
    filter: ThreadFilter = "all",
    limit: Optional[int] = Query(None, ge=1, le=200),
) -> list[ThreadResponse]:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    is_mod = await _require_access(course, user)

    query: dict[str, Any] = {"course_id": course["_id"]}
    if search and search.strip():
        safe = re.escape(search.strip())
        query["$or"] = [
            {"title": {"$regex": safe, "$options": "i"}},
            {"body": {"$regex": safe, "$options": "i"}},
        ]
    if filter == "unresolved":
        query["accepted_reply_id"] = None
    elif filter == "pinned":
        query["is_pinned"] = True
    elif filter == "mine":
        query["author_id"] = user["_id"]

    cursor = forum_threads_collection.find(query).sort(
        [("is_pinned", -1), ("last_activity_at", -1)]
    )
    if limit:
        cursor = cursor.limit(limit)
    threads = await cursor.to_list(length=None)

    authors = await _authors_by_id({t["author_id"] for t in threads})
    return [ThreadResponse(**_thread_fields(t, user, course, authors, is_mod)) for t in threads]


@router.post(
    "/courses/{course_id}/forum/threads",
    response_model=ThreadDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Start a new discussion",
)
async def create_thread(
    course_id: str,
    payload: ThreadCreate,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ThreadDetailResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    is_mod = await _require_access(course, user)

    now = _now()
    doc: dict[str, Any] = {
        "course_id": course["_id"],
        "author_id": user["_id"],
        "title": payload.title.strip(),
        "body": payload.body.strip(),
        "is_pinned": False,
        "is_locked": False,
        "accepted_reply_id": None,
        "reply_count": 0,
        "last_activity_at": now,
        "created_at": now,
        "edited_at": None,
    }
    result = await forum_threads_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Only the INSTRUCTOR's new threads go to everyone (student threads would be spam).
    if course["instructor_id"] == user["_id"]:
        await notify_course_students(
            course["_id"],
            "forum_thread",
            f"New discussion from your instructor: {doc['title']}",
            link=_thread_link(doc["_id"]),
        )

    return await _thread_detail(doc, user, course, is_mod)


@router.get(
    "/forum/threads/{thread_id}",
    response_model=ThreadDetailResponse,
    summary="A discussion with all its replies (polled by the UI every ~10s)",
)
async def get_thread(
    thread_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ThreadDetailResponse:
    thread = await _get_thread_or_404(_oid(thread_id, "thread id"))
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)
    return await _thread_detail(thread, user, course, is_mod)


@router.patch(
    "/forum/threads/{thread_id}",
    response_model=ThreadDetailResponse,
    summary="Edit (author) or pin/lock (instructor) a discussion",
)
async def update_thread(
    thread_id: str,
    payload: ThreadUpdate,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ThreadDetailResponse:
    thread = await _get_thread_or_404(_oid(thread_id, "thread id"))
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)
    is_author = thread["author_id"] == user["_id"]

    update: dict[str, Any] = {}

    if payload.title is not None or payload.body is not None:
        if not is_author:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only edit your own discussions.")
        if payload.title is not None:
            update["title"] = payload.title.strip()
        if payload.body is not None:
            update["body"] = payload.body.strip()
        update["edited_at"] = _now()

    if payload.is_pinned is not None or payload.is_locked is not None:
        if not is_mod:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Only the course instructor can pin or lock discussions."
            )
        if payload.is_pinned is not None:
            update["is_pinned"] = payload.is_pinned
        if payload.is_locked is not None:
            update["is_locked"] = payload.is_locked

    if update:
        await forum_threads_collection.update_one({"_id": thread["_id"]}, {"$set": update})
        thread.update(update)

    return await _thread_detail(thread, user, course, is_mod)


@router.delete(
    "/forum/threads/{thread_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a discussion and all its replies (author or instructor)",
)
async def delete_thread(
    thread_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> None:
    thread = await _get_thread_or_404(_oid(thread_id, "thread id"))
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)
    if not (is_mod or thread["author_id"] == user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only delete your own discussions.")

    await forum_replies_collection.delete_many({"thread_id": thread["_id"]})
    await forum_threads_collection.delete_one({"_id": thread["_id"]})
    return None


# ============================================================
# Replies
# ============================================================

@router.post(
    "/forum/threads/{thread_id}/replies",
    response_model=ReplyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Reply to a discussion",
)
async def create_reply(
    thread_id: str,
    payload: ReplyCreate,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ReplyResponse:
    thread = await _get_thread_or_404(_oid(thread_id, "thread id"))
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)

    if thread.get("is_locked") and not is_mod:
        raise HTTPException(status.HTTP_409_CONFLICT, "This discussion is locked.")

    now = _now()
    doc: dict[str, Any] = {
        "thread_id": thread["_id"],
        "course_id": course["_id"],
        "author_id": user["_id"],
        "body": payload.body.strip(),
        "created_at": now,
        "edited_at": None,
    }
    result = await forum_replies_collection.insert_one(doc)
    doc["_id"] = result.inserted_id

    # Denormalized counters → the list page needs no extra queries.
    await forum_threads_collection.update_one(
        {"_id": thread["_id"]},
        {"$inc": {"reply_count": 1}, "$set": {"last_activity_at": now}},
    )

    # Tell the thread's author (but not if they replied to themselves).
    if thread["author_id"] != user["_id"]:
        await notify_user(
            thread["author_id"],
            "forum_reply",
            f"{user['name']} replied to your discussion: {thread['title']}",
            course_id=course["_id"],
            link=_thread_link(thread["_id"]),
        )

    authors = await _authors_by_id({user["_id"]})
    return _reply_out(doc, thread, user, course, authors, is_mod)


@router.patch(
    "/forum/replies/{reply_id}",
    response_model=ReplyResponse,
    summary="Edit your own reply",
)
async def update_reply(
    reply_id: str,
    payload: ReplyUpdate,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ReplyResponse:
    reply = await forum_replies_collection.find_one({"_id": _oid(reply_id, "reply id")})
    if reply is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reply not found.")
    thread = await _get_thread_or_404(reply["thread_id"])
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)

    if reply["author_id"] != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only edit your own replies.")

    update = {"body": payload.body.strip(), "edited_at": _now()}
    await forum_replies_collection.update_one({"_id": reply["_id"]}, {"$set": update})
    reply.update(update)

    authors = await _authors_by_id({user["_id"]})
    return _reply_out(reply, thread, user, course, authors, is_mod)


@router.delete(
    "/forum/replies/{reply_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a reply (author or instructor)",
)
async def delete_reply(
    reply_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> None:
    reply = await forum_replies_collection.find_one({"_id": _oid(reply_id, "reply id")})
    if reply is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reply not found.")
    thread = await _get_thread_or_404(reply["thread_id"])
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)

    if not (is_mod or reply["author_id"] == user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only delete your own replies.")

    await forum_replies_collection.delete_one({"_id": reply["_id"]})

    thread_update: dict[str, Any] = {"$inc": {"reply_count": -1}}
    if thread.get("accepted_reply_id") == reply["_id"]:
        thread_update["$set"] = {"accepted_reply_id": None}  # thread becomes unresolved
    await forum_threads_collection.update_one({"_id": thread["_id"]}, thread_update)
    return None


@router.post(
    "/forum/threads/{thread_id}/accept",
    response_model=ThreadDetailResponse,
    summary="Mark (or clear) the accepted answer — thread author or instructor",
)
async def accept_reply(
    thread_id: str,
    payload: AcceptRequest,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> ThreadDetailResponse:
    thread = await _get_thread_or_404(_oid(thread_id, "thread id"))
    course = await _get_course_or_404(thread["course_id"])
    is_mod = await _require_access(course, user)

    if not (is_mod or thread["author_id"] == user["_id"]):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the person who asked or the instructor can choose the accepted answer.",
        )

    accepted_oid: Optional[ObjectId] = None
    reply: Optional[dict[str, Any]] = None
    if payload.reply_id:
        accepted_oid = _oid(payload.reply_id, "reply id")
        reply = await forum_replies_collection.find_one(
            {"_id": accepted_oid, "thread_id": thread["_id"]}
        )
        if reply is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Reply not found in this discussion.")

    await forum_threads_collection.update_one(
        {"_id": thread["_id"]}, {"$set": {"accepted_reply_id": accepted_oid}}
    )
    thread["accepted_reply_id"] = accepted_oid

    # A little recognition for the person who helped.
    if reply is not None and reply["author_id"] != user["_id"]:
        await notify_user(
            reply["author_id"],
            "forum_reply",
            f"Your reply was marked as the accepted answer in: {thread['title']}",
            course_id=course["_id"],
            link=_thread_link(thread["_id"]),
        )

    return await _thread_detail(thread, user, course, is_mod)
