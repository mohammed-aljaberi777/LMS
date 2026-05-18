"""
Pydantic models for materials.

VideoMaterialCreate -> body of POST /courses/{id}/materials/video
MaterialResponse    -> shape returned for any material (document or video)

File uploads come via multipart/form-data and don't have a Pydantic body
model — the title and file come straight from FastAPI's Form/File helpers.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, HttpUrl


class VideoMaterialCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    video_url: HttpUrl


class MaterialResponse(BaseModel):
    id: str
    course_id: str
    title: str
    type: Literal["document", "video_link"]
    # Set for documents:
    mime_type: Optional[str] = None
    original_filename: Optional[str] = None
    file_path: Optional[str] = None        # UUID-named filename on disk
    # Set for video links:
    video_url: Optional[str] = None
    uploaded_at: datetime
