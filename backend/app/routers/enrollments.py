"""
Enrollment endpoints.

POST /courses/{course_id}/enroll  -> the calling user joins the course
GET  /me/courses                  -> list courses the calling user is enrolled in
"""

from datetime import datetime, timezone
from typing import Annotated, Any

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.errors import DuplicateKeyError

from app.core.dependencies import get_current_user
from app.database import courses_collection, enrollments_collection
from app.models.course import CourseResponse
from app.models.enrollment import EnrollmentResponse


router = APIRouter(tags=["enrollments"])


def _parse_object_id(raw: str, field_name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field_name} format.",
        )


@router.post(
    "/courses/{course_id}/enroll",
    response_model=EnrollmentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Enroll the current user in a course",
)
async def enroll_in_course(
    course_id: str,
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> EnrollmentResponse:
    """
    Any authenticated user can enroll in any course, with two exceptions:
      - The course must exist (else 404).
      - The caller cannot enroll in a course they own (else 400).
    The unique DB index on (student_id, course_id) blocks double enrollment.
    """
    course_oid = _parse_object_id(course_id, "course id")

    # 1. The course must exist.
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found.",
        )

    # 2. Instructors cannot enroll in their own course.
    if course["instructor_id"] == current_user["_id"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot enroll in a course you own.",
        )

    # 3. Insert the enrollment. The unique index handles "already enrolled".
    enrollment_doc: dict[str, Any] = {
        "student_id": current_user["_id"],
        "course_id": course_oid,
        "enrolled_at": datetime.now(timezone.utc),
    }
    try:
        result = await enrollments_collection.insert_one(enrollment_doc)
    except DuplicateKeyError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You are already enrolled in this course.",
        )

    return EnrollmentResponse(
        id=str(result.inserted_id),
        student_id=str(current_user["_id"]),
        course_id=str(course_oid),
        enrolled_at=enrollment_doc["enrolled_at"],
    )


@router.get(
    "/me/courses",
    response_model=list[CourseResponse],
    summary="List courses the current user is enrolled in",
)
async def my_enrolled_courses(
    current_user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[CourseResponse]:
    """
    Identity comes from the JWT — never from the URL or query string.
    This is the safe pattern for all "my X" endpoints.
    """
    # 1. Fetch all enrollments for THIS user.
    enrollments = await enrollments_collection.find(
        {"student_id": current_user["_id"]}
    ).to_list(length=None)

    if not enrollments:
        return []

    # 2. Look up the courses for those enrollments in one batch query.
    course_ids = [e["course_id"] for e in enrollments]
    course_docs = await courses_collection.find(
        {"_id": {"$in": course_ids}}
    ).to_list(length=None)

    return [
        CourseResponse(
            id=str(c["_id"]),
            title=c["title"],
            description=c["description"],
            instructor_id=str(c["instructor_id"]),
            category=c.get("category"),
            created_at=c["created_at"],
        )
        for c in course_docs
    ]
