"""
MongoDB connection and collection handles.

We use Motor (the async MongoDB driver) so it plays nicely with FastAPI's
async endpoints. All collection helpers live here so we have ONE source of
truth — no scattered db["users"] strings everywhere.
"""

from motor.motor_asyncio import AsyncIOMotorClient

from app.config import settings


# Single client instance, reused across the whole app.
client: AsyncIOMotorClient = AsyncIOMotorClient(settings.MONGO_URI)
db = client[settings.DATABASE_NAME]

# Collection handles
users_collection = db["users"]
courses_collection = db["courses"]
enrollments_collection = db["enrollments"]
materials_collection = db["materials"]
notifications_collection = db["notifications"]
assignments_collection = db["assignments"]
submissions_collection = db["submissions"]
live_sessions_collection = db["live_sessions"]
categories_collection = db["categories"]


async def create_indexes() -> None:
    """
    Ensure database indexes exist. Safe to run on every startup —
    MongoDB will only create them once.
    """
    await users_collection.create_index("email", unique=True)
    await enrollments_collection.create_index(
        [("student_id", 1), ("course_id", 1)], unique=True
    )
    await materials_collection.create_index("course_id")
    await notifications_collection.create_index("user_id")
    await assignments_collection.create_index("course_id")
    await assignments_collection.create_index("due_date")
    await submissions_collection.create_index(
        [("assignment_id", 1), ("student_id", 1)], unique=True
    )
    await live_sessions_collection.create_index("course_id")
    await live_sessions_collection.create_index("start_time")
    await categories_collection.create_index("name", unique=True)


# Default categories seeded on startup. Idempotent — only inserts missing names.
DEFAULT_CATEGORIES = [
    "Programming",
    "Mathematics",
    "Physics",
    "Design",
    "Business",
]


async def seed_default_categories() -> None:
    """Insert default categories that don't exist yet. Safe to run on every startup."""
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    for name in DEFAULT_CATEGORIES:
        await categories_collection.update_one(
            {"name": name},
            {"$setOnInsert": {"name": name, "created_at": now}},
            upsert=True,
        )
