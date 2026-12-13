"""
FastAPI application entry point.

Run locally with:
    uvicorn app.main:app --reload
"""

import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import create_indexes, seed_default_categories
from app.services.worker import run_worker
from app.routers import assignments as assignments_router
from app.routers import auth as auth_router
from app.routers import categories as categories_router
from app.routers import courses as courses_router
from app.routers import enrollments as enrollments_router
from app.routers import forum as forum_router
from app.routers import grading_settings as grading_settings_router
from app.routers import gradebooks as gradebooks_router
from app.routers import projects as projects_router
from app.routers import emails as emails_router
from app.routers import attendance as attendance_router
from app.routers import trash as trash_router
from app.routers import term as term_router
from app.routers import register as register_router
from app.routers import live_sessions as live_sessions_router
from app.routers import materials as materials_router
from app.routers import me as me_router
from app.routers import notifications as notifications_router
from app.routers import quizzes as quizzes_router
from app.routers import submissions as submissions_router
from app.routers import users as users_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ---- startup ----
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    os.makedirs(settings.THUMBNAIL_DIR, exist_ok=True)
    await create_indexes()
    await seed_default_categories()
    worker = asyncio.create_task(run_worker())  # emails (and soon reminders) in the background
    yield
    # ---- shutdown ----
    worker.cancel()


app = FastAPI(
    title="Online LMS API",
    description="Graduation project — Online Learning Management System",
    version="0.1.0",
    lifespan=lifespan,
)

# Register feature routers
app.include_router(auth_router.router)
app.include_router(users_router.router)
app.include_router(courses_router.router)
app.include_router(enrollments_router.router)
app.include_router(materials_router.router)
app.include_router(notifications_router.router)
app.include_router(assignments_router.router)
app.include_router(submissions_router.router)
app.include_router(live_sessions_router.router)
app.include_router(categories_router.router)
app.include_router(quizzes_router.router)
app.include_router(forum_router.router)
app.include_router(grading_settings_router.router)
app.include_router(gradebooks_router.router)
app.include_router(projects_router.router)
app.include_router(emails_router.router)
app.include_router(attendance_router.router)
app.include_router(trash_router.router)
app.include_router(term_router.router)
app.include_router(register_router.router)
app.include_router(me_router.router)

# Static mount for course thumbnails (no auth needed; thumbnails are public).
# Files live in `uploads/thumbnails/` and are served at /static/thumbnails/<filename>.
# We ensure the dir exists BEFORE the mount because StaticFiles validates it
# at construction time (before lifespan runs).
os.makedirs(settings.THUMBNAIL_DIR, exist_ok=True)
app.mount(
    "/static/thumbnails",
    StaticFiles(directory=settings.THUMBNAIL_DIR),
    name="thumbnails",
)

# Allow the React frontend (running on a different port) to call the API.
# We'll tighten this list before going to production.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",  # Create React App default
        "http://localhost:5173",  # Vite default
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["meta"])
async def root():
    """Friendly landing endpoint."""
    return {"message": "Welcome to the LMS API"}


@app.get("/health", tags=["meta"])
async def health_check():
    """
    Health-check endpoint used to confirm the server is alive.
    We will extend this later to also check the database connection.
    """
    return {"status": "ok"}
