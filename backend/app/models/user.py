"""
Pydantic models for user-related API requests and responses.

Why TWO separate models?
  - UserRegister  -> what the CLIENT sends to /auth/register
  - UserResponse  -> what the SERVER sends back (NO password!)

Never reuse one model for both. Mixing them is how passwords leak
into API responses by accident.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field


# ---------------- Requests ----------------

class UserRegister(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1)  # don't reveal real min length here


class BecomeInstructorRequest(BaseModel):
    access_code: str = Field(..., min_length=1, max_length=64)


class RoleUpdateRequest(BaseModel):
    # Admin can move users between Student and Instructor.
    # "admin" is intentionally NOT allowed — admins are seeded only.
    role: Literal["student", "instructor"]


class ProfileUpdateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)


# ---------------- Responses ----------------

class UserResponse(BaseModel):
    id: str
    name: str
    email: EmailStr
    role: Literal["student", "instructor", "admin"]
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
