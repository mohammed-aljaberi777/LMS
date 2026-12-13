"""
Trash (soft delete) + archive helpers.

Deleting a course / project / assignment no longer destroys anything:
  - the document is MOVED into the `trash` collection (same _id, untouched),
  - everything that belongs to it (enrollments, submissions, grades, teams...)
    stays where it is — it's simply unreachable while its parent is in the trash,
  - "Restore" moves the document back → everything is visible again, exactly as before.
Only an admin can delete permanently ("Empty from trash"), which then removes
the item AND everything that belongs to it.

Why move instead of a `deleted: true` flag? Every existing query keeps working
unchanged: a course in the trash is simply "not found" everywhere.
"""

import os
from datetime import datetime, timezone
from typing import Any, Optional

from bson import ObjectId
from fastapi import HTTPException, status

from app.config import settings
from app.database import (
    assignments_collection,
    attendance_events_collection,
    attendance_overrides_collection,
    courses_collection,
    enrollments_collection,
    forum_replies_collection,
    forum_threads_collection,
    grade_audit_logs_collection,
    grade_records_collection,
    gradebooks_collection,
    live_sessions_collection,
    materials_collection,
    project_memberships_collection,
    project_peer_reviews_collection,
    project_submissions_collection,
    project_teams_collection,
    project_topics_collection,
    projects_collection,
    quiz_attempts_collection,
    quizzes_collection,
    submissions_collection,
    trash_collection,
)

COLLECTIONS = {"course": courses_collection, "project": projects_collection, "assignment": assignments_collection}


async def ensure_course_active(course_id: ObjectId) -> None:
    """Archived courses are read-only: no new enrolments, submissions or attempts."""
    c = await courses_collection.find_one({"_id": course_id}, {"archived_at": 1})
    if c and c.get("archived_at"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This course is archived — it's read-only now.")


async def linked_in_gradebook(course_id: ObjectId, *, assignment_id: Optional[str] = None,
                              project_id: Optional[str] = None) -> Optional[str]:
    """Name of the gradebook item that uses this assignment / project (deleting it would change grades)."""
    book = await gradebooks_collection.find_one({"course_id": course_id}, {"components": 1})
    for comp in (book or {}).get("components", []):
        if assignment_id and assignment_id in (comp.get("assignment_ids") or []):
            return comp.get("name")
        if project_id and comp.get("project_id") == project_id:
            return comp.get("name")
    return None


async def move_to_trash(kind: str, doc: dict[str, Any], user: dict[str, Any], *, course_id: ObjectId,
                        title: str, owner_id: ObjectId, summary: str = "") -> None:
    now = datetime.now(timezone.utc)
    await trash_collection.insert_one({
        "kind": kind, "item_id": doc["_id"], "doc": doc,
        "course_id": course_id, "title": title, "owner_id": owner_id, "summary": summary,
        "deleted_at": now, "deleted_by": user["_id"],
    })
    await COLLECTIONS[kind].delete_one({"_id": doc["_id"]})


async def restore(entry: dict[str, Any]) -> None:
    kind = entry["kind"]
    if kind != "course" and not await courses_collection.find_one({"_id": entry["course_id"]}, {"_id": 1}):
        raise HTTPException(status.HTTP_409_CONFLICT, "Its course is in the trash too — restore the course first.")
    if await COLLECTIONS[kind].find_one({"_id": entry["item_id"]}, {"_id": 1}) is None:
        await COLLECTIONS[kind].insert_one(entry["doc"])
    await trash_collection.delete_one({"_id": entry["_id"]})


def _rm(folder: str, name: Optional[str]) -> None:
    if not name:
        return
    try:
        p = os.path.join(folder, name)
        if os.path.exists(p):
            os.remove(p)
    except OSError:
        pass


async def _purge_project(pid: ObjectId) -> None:
    for coll in (project_submissions_collection, project_topics_collection, project_memberships_collection,
                 project_teams_collection, project_peer_reviews_collection):
        await coll.delete_many({"project_id": pid})
    await projects_collection.delete_one({"_id": pid})


async def _purge_assignment(a: dict[str, Any]) -> None:
    async for s in submissions_collection.find({"assignment_id": a["_id"]}, {"file_path": 1}):
        _rm(settings.UPLOAD_DIR, s.get("file_path"))
    await submissions_collection.delete_many({"assignment_id": a["_id"]})
    _rm(settings.UPLOAD_DIR, a.get("file_path"))
    await assignments_collection.delete_one({"_id": a["_id"]})


async def _purge_course(course: dict[str, Any]) -> None:
    cid = course["_id"]
    async for a in assignments_collection.find({"course_id": cid}):
        await _purge_assignment(a)
    async for p in projects_collection.find({"course_id": cid}, {"_id": 1}):
        await _purge_project(p["_id"])
    quiz_ids = [q["_id"] async for q in quizzes_collection.find({"course_id": cid}, {"_id": 1})]
    await quiz_attempts_collection.delete_many({"quiz_id": {"$in": quiz_ids}})
    thread_ids = [t["_id"] async for t in forum_threads_collection.find({"course_id": cid}, {"_id": 1})]
    await forum_replies_collection.delete_many({"thread_id": {"$in": thread_ids}})
    session_ids = [s["_id"] async for s in live_sessions_collection.find({"course_id": cid}, {"_id": 1})]
    await attendance_events_collection.delete_many({"session_id": {"$in": session_ids}})
    await attendance_overrides_collection.delete_many({"session_id": {"$in": session_ids}})
    async for m in materials_collection.find({"course_id": cid}, {"file_path": 1}):
        _rm(settings.UPLOAD_DIR, m.get("file_path"))
    for coll in (quizzes_collection, forum_threads_collection, live_sessions_collection, materials_collection,
                 enrollments_collection, gradebooks_collection, grade_records_collection, grade_audit_logs_collection):
        await coll.delete_many({"course_id": cid})
    _rm(settings.THUMBNAIL_DIR, course.get("thumbnail_path"))
    # anything of this course that was trashed separately goes too
    async for e in trash_collection.find({"course_id": cid, "kind": {"$ne": "course"}}):
        await purge(e)


async def purge(entry: dict[str, Any]) -> None:
    """Admin: delete forever — the item and everything that belongs to it."""
    kind, doc = entry["kind"], entry["doc"]
    if kind == "course":
        await _purge_course(doc)
    elif kind == "project":
        await _purge_project(doc["_id"])
    else:
        await _purge_assignment(doc)
    await trash_collection.delete_one({"_id": entry["_id"]})
