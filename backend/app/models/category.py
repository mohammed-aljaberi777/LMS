"""
Pydantic models for course categories.

Categories are a small admin-managed catalog. Courses store the
category NAME (not id) so queries stay simple — renames are handled
by a bulk update on courses.
"""

from datetime import datetime

from pydantic import BaseModel, Field


class CategoryCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=60)


class CategoryUpdate(BaseModel):
    name: str = Field(..., min_length=2, max_length=60)


class CategoryResponse(BaseModel):
    id: str
    name: str
    created_at: datetime
