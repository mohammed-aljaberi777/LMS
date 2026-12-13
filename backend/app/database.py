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
quizzes_collection = db["quizzes"]
quiz_attempts_collection = db["quiz_attempts"]
forum_threads_collection = db["forum_threads"]
forum_replies_collection = db["forum_replies"]
grading_settings_collection = db["grading_settings"]
gradebooks_collection = db["gradebooks"]        # one per course: items, weights, scale, status
grade_records_collection = db["grade_records"]  # one per (course, student): the marks
grade_audit_logs_collection = db["grade_audit_logs"]  # history of important grade changes
projects_collection = db["projects"]                       # course projects + milestones
project_teams_collection = db["project_teams"]             # teams (name, leader, invite code, topic)
project_memberships_collection = db["project_memberships"] # one row per (project, student)
project_topics_collection = db["project_topics"]           # topics for the topic race
project_submissions_collection = db["project_submissions"] # one per (team, milestone)
project_peer_reviews_collection = db["project_peer_reviews"] # one per (round, rater, ratee)
email_outbox_collection = db["email_outbox"]               # every email: queued → sent / skipped / failed
attendance_events_collection = db["attendance_events"]     # JaaS webhooks: who joined / left which class, when
attendance_overrides_collection = db["attendance_overrides"] # teacher corrections, one per (session, student)
trash_collection = db["trash"]                             # deleted courses / projects / assignments (restorable)
app_settings_collection = db["app_settings"]               # university-wide settings (term, absence rules)
attendance_checkins_collection = db["attendance_checkins"] # in-person QR / code check-ins, one per (class, student)
attendance_warnings_collection = db["attendance_warnings"] # absence warnings already sent (never twice)
attendance_excuses_collection = db["attendance_excuses"]   # medical reports uploaded by students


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
    await quizzes_collection.create_index("course_id")
    await quiz_attempts_collection.create_index([("quiz_id", 1), ("student_id", 1)])
    await forum_threads_collection.create_index(
        [("course_id", 1), ("is_pinned", -1), ("last_activity_at", -1)]
    )
    await forum_replies_collection.create_index([("thread_id", 1), ("created_at", 1)])
    await gradebooks_collection.create_index("course_id", unique=True)
    await grade_records_collection.create_index(
        [("course_id", 1), ("student_id", 1)], unique=True
    )
    await grade_audit_logs_collection.create_index([("course_id", 1), ("created_at", -1)])
    await projects_collection.create_index("course_id")
    await project_teams_collection.create_index("project_id")
    await project_teams_collection.create_index("invite_code", unique=True, sparse=True)
    # A student can be in only ONE team per project — enforced by the database itself.
    await project_memberships_collection.create_index([("project_id", 1), ("student_id", 1)], unique=True)
    await project_memberships_collection.create_index("team_id")
    await project_topics_collection.create_index("project_id")
    await project_submissions_collection.create_index(
        [("project_id", 1), ("team_id", 1), ("milestone_id", 1)], unique=True
    )
    await project_peer_reviews_collection.create_index(
        [("round_id", 1), ("rater_id", 1), ("ratee_id", 1)], unique=True
    )
    await project_peer_reviews_collection.create_index("project_id")
    await email_outbox_collection.create_index([("status", 1), ("next_attempt_at", 1)])
    await email_outbox_collection.create_index([("created_at", -1)])
    # JaaS may send the same webhook twice → the idempotency key makes the 2nd insert fail (ignored).
    await attendance_events_collection.create_index("idempotency_key", unique=True)
    await attendance_events_collection.create_index([("session_id", 1), ("at", 1)])
    await attendance_overrides_collection.create_index([("session_id", 1), ("student_id", 1)], unique=True)
    await trash_collection.create_index([("owner_id", 1), ("deleted_at", -1)])
    await trash_collection.create_index("course_id")
    await attendance_checkins_collection.create_index([("session_id", 1), ("student_id", 1)], unique=True)
    await attendance_warnings_collection.create_index([("course_id", 1), ("student_id", 1), ("level", 1)], unique=True)
    await attendance_excuses_collection.create_index([("session_id", 1), ("student_id", 1)], unique=True)
    await attendance_excuses_collection.create_index([("course_id", 1), ("status", 1)])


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
