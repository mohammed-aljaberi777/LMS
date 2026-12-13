"""
Trash — deleted courses, projects and assignments.

GET    /trash                -> teacher: their deleted items · admin: everything
POST   /trash/{id}/restore   -> teacher (own items) or admin: put it back exactly as it was
DELETE /trash/{id}?confirm=  -> admin only: delete forever (type the exact title to confirm)
"""

from datetime import datetime, timezone
from typing import Annotated, Any, Literal, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.core.dependencies import require_admin, require_instructor
from app.database import courses_collection, trash_collection, users_collection
from app.services.trash import purge, restore

router = APIRouter(prefix="/trash", tags=["trash"])


class TrashItem(BaseModel):
    id: str
    kind: Literal["course", "project", "assignment"]
    title: str
    course_title: Optional[str] = None   # for projects / assignments
    summary: str = ""                    # e.g. "12 students · 30 submissions" — what would be lost
    deleted_at: datetime
    deleted_by_name: Optional[str] = None
    owner_name: Optional[str] = None
    can_restore: bool
    can_purge: bool


def _utc(d: datetime) -> datetime:
    return d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d


async def _entry(entry_id: str, user: dict[str, Any]) -> dict[str, Any]:
    try:
        oid = ObjectId(entry_id)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid id.")
    e = await trash_collection.find_one({"_id": oid})
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not in the trash.")
    if user["role"] != "admin" and e["owner_id"] != user["_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This isn't yours.")
    return e


@router.get("", response_model=list[TrashItem], summary="Deleted items you can restore")
async def list_trash(user: Annotated[dict[str, Any], Depends(require_instructor)]) -> list[TrashItem]:
    q = {} if user["role"] == "admin" else {"owner_id": user["_id"]}
    entries = await trash_collection.find(q).sort("deleted_at", -1).to_list(None)
    people = {u["_id"]: u.get("name") for u in await users_collection.find(
        {"_id": {"$in": list({e["deleted_by"] for e in entries} | {e["owner_id"] for e in entries})}}, {"name": 1}).to_list(None)}
    course_ids = list({e["course_id"] for e in entries})
    titles = {c["_id"]: c["title"] for c in await courses_collection.find({"_id": {"$in": course_ids}}, {"title": 1}).to_list(None)}
    titles.update({e["item_id"]: e["title"] for e in entries if e["kind"] == "course"})
    return [TrashItem(
        id=str(e["_id"]), kind=e["kind"], title=e["title"],
        course_title=None if e["kind"] == "course" else titles.get(e["course_id"], "Deleted course"),
        summary=e.get("summary", ""), deleted_at=_utc(e["deleted_at"]),
        deleted_by_name=people.get(e["deleted_by"]), owner_name=people.get(e["owner_id"]),
        can_restore=True, can_purge=user["role"] == "admin",
    ) for e in entries]


@router.post("/{entry_id}/restore", status_code=status.HTTP_204_NO_CONTENT, summary="Restore an item")
async def restore_item(entry_id: str, user: Annotated[dict[str, Any], Depends(require_instructor)]) -> None:
    await restore(await _entry(entry_id, user))


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Admin: delete forever")
async def purge_item(entry_id: str, confirm: str, admin: Annotated[dict[str, Any], Depends(require_admin)]) -> None:
    e = await _entry(entry_id, admin)
    if confirm.strip() != e["title"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Type the exact title to confirm.")
    await purge(e)
