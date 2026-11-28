"""
University-wide grading settings.

GET /grading-settings  -> any logged-in user (students/teachers need the scale to read results)
PUT /grading-settings  -> admin only (replace scale + pass mark)

Note: published course results keep a snapshot of the letter they got, so
changing this scale later never rewrites official results.
"""

from datetime import datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends

from app.core.dependencies import get_current_user, require_admin
from app.database import grading_settings_collection
from app.models.grading import GradingSettingsResponse, GradingSettingsUpdate
from app.services.grading import SETTINGS_ID, get_grading_settings

router = APIRouter(prefix="/grading-settings", tags=["grading"])


def _to_response(doc: dict[str, Any]) -> GradingSettingsResponse:
    return GradingSettingsResponse(
        scale=doc["scale"],
        pass_mark=doc["pass_mark"],
        updated_at=doc.get("updated_at"),
        updated_by_name=doc.get("updated_by_name"),
        is_default=doc.get("is_default", False),
    )


@router.get("", response_model=GradingSettingsResponse, summary="Get the default grading scale")
async def read_grading_settings(
    _user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> GradingSettingsResponse:
    return _to_response(await get_grading_settings())


@router.put("", response_model=GradingSettingsResponse, summary="Update the default grading scale (admin)")
async def update_grading_settings(
    payload: GradingSettingsUpdate,
    admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> GradingSettingsResponse:
    doc = {
        "scale": [e.model_dump() for e in payload.scale],  # already validated + sorted
        "pass_mark": payload.pass_mark,
        "updated_at": datetime.now(timezone.utc),
        "updated_by": str(admin["_id"]),
        "updated_by_name": admin.get("name"),
    }
    await grading_settings_collection.update_one({"_id": SETTINGS_ID}, {"$set": doc}, upsert=True)
    return _to_response({**doc, "is_default": False})
