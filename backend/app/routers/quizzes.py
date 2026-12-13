"""
Quiz endpoints.

Instructor (course owner):
  POST   /courses/{course_id}/quizzes      -> create a quiz (starts as a Draft)
  PATCH  /quizzes/{quiz_id}                -> edit / publish (questions lock after the first attempt)
  DELETE /quizzes/{quiz_id}                -> delete quiz + all its attempts
  GET    /quizzes/{quiz_id}/attempts       -> every student's attempts (results table)

Everyone with access (owner, admin, enrolled students):
  GET    /courses/{course_id}/quizzes      -> list (students only see PUBLISHED quizzes)
  GET    /quizzes/{quiz_id}                -> details (answers only for the owner)
  GET    /quiz-attempts/{attempt_id}       -> one attempt with per-question results

Students:
  POST   /quizzes/{quiz_id}/start          -> start (or resume) an attempt; returns questions WITHOUT answers
  POST   /quiz-attempts/{attempt_id}/submit-> server-side grading
  GET    /quizzes/{quiz_id}/attempts/mine  -> my attempts + results

Security rules:
  1. correct_index never reaches a student's browser before/while taking the quiz.
  2. Grading happens only on the server.
  3. The time limit is enforced on the server (deadline stored at start, 30s grace).
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status

from app.core.dependencies import get_current_user, require_instructor
from app.database import (
    courses_collection,
    enrollments_collection,
    quiz_attempts_collection,
    quizzes_collection,
    users_collection,
)
from app.models.quiz import (
    AttemptResponse,
    AttemptStartResponse,
    AttemptSubmit,
    QuestionIn,
    QuestionOut,
    QuestionResult,
    QuizCreate,
    QuizResponse,
    QuizUpdate,
)
from app.services.notifications import notify_course_students


router = APIRouter(tags=["quizzes"])

# Extra seconds accepted after the deadline (slow networks / clock drift).
GRACE_SECONDS = 30


# ============================================================
# Small helpers
# ============================================================

def _oid(raw: str, name: str = "id") -> ObjectId:
    try:
        return ObjectId(raw)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {name} format.",
        )


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    """MongoDB returns naive datetimes (UTC). Mark them as UTC explicitly."""
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _build_questions(questions: list[QuestionIn]) -> list[dict[str, Any]]:
    return [
        {
            "id": uuid.uuid4().hex[:10],
            "text": q.text,
            "options": q.options,
            "correct_index": q.correct_index,
            "points": q.points,
        }
        for q in questions
    ]


def _total_points(quiz: dict[str, Any]) -> float:
    return float(sum(q["points"] for q in quiz.get("questions", [])))


def _question_out(q: dict[str, Any], include_answer: bool) -> QuestionOut:
    return QuestionOut(
        id=q["id"],
        text=q["text"],
        options=q["options"],
        points=q["points"],
        correct_index=q["correct_index"] if include_answer else None,
    )


def _quiz_to_response(
    quiz: dict[str, Any],
    *,
    include_questions: bool = False,
    include_answers: bool = False,
    **extras: Any,
) -> QuizResponse:
    questions = quiz.get("questions", [])
    return QuizResponse(
        id=str(quiz["_id"]),
        course_id=str(quiz["course_id"]),
        instructor_id=str(quiz["instructor_id"]),
        title=quiz["title"],
        description=quiz.get("description"),
        time_limit_minutes=quiz.get("time_limit_minutes"),
        max_attempts=quiz.get("max_attempts", 1),
        show_answers_after_submit=quiz.get("show_answers_after_submit", True),
        is_published=quiz.get("is_published", False),
        question_count=len(questions),
        total_points=_total_points(quiz),
        questions=(
            [_question_out(q, include_answers) for q in questions]
            if include_questions
            else []
        ),
        created_at=_utc(quiz["created_at"]),
        published_at=_utc(quiz.get("published_at")),
        **extras,
    )


async def _get_course_or_404(course_oid: ObjectId) -> dict[str, Any]:
    course = await courses_collection.find_one({"_id": course_oid})
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    return course


async def _get_quiz_or_404(quiz_oid: ObjectId) -> dict[str, Any]:
    quiz = await quizzes_collection.find_one({"_id": quiz_oid})
    if quiz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Quiz not found.")
    return quiz


async def _is_enrolled(course_oid: ObjectId, user_oid: ObjectId) -> bool:
    return (
        await enrollments_collection.find_one(
            {"course_id": course_oid, "student_id": user_oid}
        )
        is not None
    )


def _is_owner(course: dict[str, Any], user: dict[str, Any]) -> bool:
    return course["instructor_id"] == user["_id"]


async def _require_owner(quiz: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    course = await _get_course_or_404(quiz["course_id"])
    if not _is_owner(course, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only manage quizzes in courses you own."
        )
    return course


async def _finalize_if_expired(attempt: dict[str, Any]) -> dict[str, Any]:
    """
    An in-progress attempt that passed its deadline (+ grace) is closed as
    'expired' with score 0. Done lazily whenever we read attempts — no cron job.
    """
    if attempt["status"] != "in_progress" or attempt.get("deadline") is None:
        return attempt
    deadline = _utc(attempt["deadline"])
    if _now() > deadline + timedelta(seconds=GRACE_SECONDS):
        update = {"status": "expired", "score": 0.0, "submitted_at": deadline, "answers": {}}
        await quiz_attempts_collection.update_one({"_id": attempt["_id"]}, {"$set": update})
        attempt.update(update)
    return attempt


def _grade(quiz: dict[str, Any], answers: dict[str, int]) -> float:
    score = 0.0
    for q in quiz.get("questions", []):
        if answers.get(q["id"]) == q["correct_index"]:
            score += q["points"]
    return score


def _attempt_to_response(
    attempt: dict[str, Any],
    quiz: dict[str, Any],
    *,
    student: Optional[dict[str, Any]] = None,
    include_results: bool = False,
    reveal_answers: bool = False,
) -> AttemptResponse:
    results: Optional[list[QuestionResult]] = None
    if include_results and attempt["status"] != "in_progress":
        answers = attempt.get("answers", {})
        results = []
        for q in quiz.get("questions", []):
            chosen = answers.get(q["id"])
            correct = chosen == q["correct_index"]
            results.append(
                QuestionResult(
                    question_id=q["id"],
                    text=q["text"],
                    options=q["options"],
                    chosen_index=chosen,
                    correct_index=q["correct_index"] if reveal_answers else None,
                    is_correct=correct if reveal_answers else None,
                    points=q["points"],
                    earned=(q["points"] if correct else 0.0) if reveal_answers else None,
                )
            )
    return AttemptResponse(
        id=str(attempt["_id"]),
        quiz_id=str(attempt["quiz_id"]),
        student_id=str(attempt["student_id"]),
        student_name=student.get("name") if student else None,
        student_email=student.get("email") if student else None,
        attempt_number=attempt["attempt_number"],
        status=attempt["status"],
        started_at=_utc(attempt["started_at"]),
        deadline=_utc(attempt.get("deadline")),
        submitted_at=_utc(attempt.get("submitted_at")),
        score=attempt.get("score"),
        max_score=attempt.get("max_score", _total_points(quiz)),
        results=results,
    )


# ============================================================
# Instructor: create / edit / delete
# ============================================================

@router.post(
    "/courses/{course_id}/quizzes",
    response_model=QuizResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a quiz (owning instructor) — starts as a Draft",
)
async def create_quiz(
    course_id: str,
    payload: QuizCreate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> QuizResponse:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    if not _is_owner(course, instructor):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only add quizzes to courses you own."
        )

    doc: dict[str, Any] = {
        "course_id": course["_id"],
        "instructor_id": instructor["_id"],
        "title": payload.title.strip(),
        "description": payload.description.strip() if payload.description else None,
        "time_limit_minutes": payload.time_limit_minutes,
        "max_attempts": payload.max_attempts,
        "show_answers_after_submit": payload.show_answers_after_submit,
        "is_published": False,
        "published_at": None,
        "questions": _build_questions(payload.questions),
        "created_at": _now(),
    }
    result = await quizzes_collection.insert_one(doc)
    doc["_id"] = result.inserted_id
    return _quiz_to_response(doc, include_questions=True, include_answers=True, attempt_count=0)


@router.patch(
    "/quizzes/{quiz_id}",
    response_model=QuizResponse,
    summary="Edit or publish a quiz (owning instructor)",
)
async def update_quiz(
    quiz_id: str,
    payload: QuizUpdate,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> QuizResponse:
    quiz = await _get_quiz_or_404(_oid(quiz_id, "quiz id"))
    course = await _require_owner(quiz, instructor)

    attempt_count = await quiz_attempts_collection.count_documents({"quiz_id": quiz["_id"]})
    update: dict[str, Any] = {}

    if payload.title is not None:
        update["title"] = payload.title.strip()
    if payload.description is not None:
        update["description"] = payload.description.strip() or None
    if payload.clear_time_limit:
        update["time_limit_minutes"] = None
    elif payload.time_limit_minutes is not None:
        update["time_limit_minutes"] = payload.time_limit_minutes
    if payload.max_attempts is not None:
        update["max_attempts"] = payload.max_attempts
    if payload.show_answers_after_submit is not None:
        update["show_answers_after_submit"] = payload.show_answers_after_submit

    if payload.questions is not None:
        # Changing questions after someone answered them would corrupt old scores.
        if attempt_count > 0:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Questions are locked because students have already attempted this quiz.",
            )
        update["questions"] = _build_questions(payload.questions)

    just_published = False
    if payload.is_published is not None and payload.is_published != quiz.get("is_published", False):
        if payload.is_published:
            question_count = len(update.get("questions", quiz.get("questions", [])))
            if question_count == 0:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, "Add at least one question before publishing."
                )
            update["published_at"] = _now()
            just_published = True
        update["is_published"] = payload.is_published

    if update:
        await quizzes_collection.update_one({"_id": quiz["_id"]}, {"$set": update})
        quiz.update(update)

    if just_published:
        await notify_course_students(
            course["_id"], "new_quiz", f"New quiz available: {quiz['title']}"
        )

    return _quiz_to_response(
        quiz, include_questions=True, include_answers=True, attempt_count=attempt_count
    )


@router.delete(
    "/quizzes/{quiz_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a quiz and all its attempts (owning instructor)",
)
async def delete_quiz(
    quiz_id: str,
    instructor: Annotated[dict[str, Any], Depends(require_instructor)],
) -> None:
    quiz = await _get_quiz_or_404(_oid(quiz_id, "quiz id"))
    await _require_owner(quiz, instructor)
    await quiz_attempts_collection.delete_many({"quiz_id": quiz["_id"]})
    await quizzes_collection.delete_one({"_id": quiz["_id"]})
    return None


# ============================================================
# Listing & details (role-aware)
# ============================================================

@router.get(
    "/courses/{course_id}/quizzes",
    response_model=list[QuizResponse],
    summary="List a course's quizzes (students see published ones only)",
)
async def list_course_quizzes(
    course_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[QuizResponse]:
    course = await _get_course_or_404(_oid(course_id, "course id"))
    owner_or_admin = _is_owner(course, user) or user["role"] == "admin"

    if owner_or_admin:
        quizzes = await quizzes_collection.find(
            {"course_id": course["_id"]}
        ).sort("created_at", -1).to_list(length=None)
        out = []
        for q in quizzes:
            count = await quiz_attempts_collection.count_documents(
                {"quiz_id": q["_id"], "status": {"$ne": "in_progress"}}
            )
            out.append(_quiz_to_response(q, attempt_count=count))
        return out

    if not await _is_enrolled(course["_id"], user["_id"]):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You must be enrolled in this course to view its quizzes."
        )

    quizzes = await quizzes_collection.find(
        {"course_id": course["_id"], "is_published": True}
    ).sort("published_at", -1).to_list(length=None)
    if not quizzes:
        return []

    # Fetch ALL of this student's attempts for these quizzes in one query.
    attempts = await quiz_attempts_collection.find(
        {"quiz_id": {"$in": [q["_id"] for q in quizzes]}, "student_id": user["_id"]}
    ).to_list(length=None)

    by_quiz: dict[ObjectId, list[dict[str, Any]]] = {}
    for a in attempts:
        a = await _finalize_if_expired(a)
        by_quiz.setdefault(a["quiz_id"], []).append(a)

    out = []
    for q in quizzes:
        mine = by_quiz.get(q["_id"], [])
        finished = [a for a in mine if a["status"] != "in_progress"]
        scores = [a["score"] for a in finished if a.get("score") is not None]
        out.append(
            _quiz_to_response(
                q,
                attempts_used=len(finished),
                best_score=max(scores) if scores else None,
                has_in_progress=any(a["status"] == "in_progress" for a in mine),
            )
        )
    return out


@router.get(
    "/quizzes/{quiz_id}",
    response_model=QuizResponse,
    summary="Quiz details (questions + answers for the owner only)",
)
async def get_quiz(
    quiz_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> QuizResponse:
    quiz = await _get_quiz_or_404(_oid(quiz_id, "quiz id"))
    course = await _get_course_or_404(quiz["course_id"])

    if _is_owner(course, user) or user["role"] == "admin":
        count = await quiz_attempts_collection.count_documents(
            {"quiz_id": quiz["_id"], "status": {"$ne": "in_progress"}}
        )
        return _quiz_to_response(
            quiz, include_questions=True, include_answers=True, attempt_count=count
        )

    # Students: must be enrolled; drafts are invisible (404, not 403).
    if not await _is_enrolled(course["_id"], user["_id"]) or not quiz.get("is_published"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Quiz not found.")

    attempts = await quiz_attempts_collection.find(
        {"quiz_id": quiz["_id"], "student_id": user["_id"]}
    ).to_list(length=None)
    attempts = [await _finalize_if_expired(a) for a in attempts]
    finished = [a for a in attempts if a["status"] != "in_progress"]
    scores = [a["score"] for a in finished if a.get("score") is not None]

    # Students never get the questions here — only via /start.
    return _quiz_to_response(
        quiz,
        attempts_used=len(finished),
        best_score=max(scores) if scores else None,
        has_in_progress=any(a["status"] == "in_progress" for a in attempts),
    )


# ============================================================
# Taking a quiz (students)
# ============================================================

@router.post(
    "/quizzes/{quiz_id}/start",
    response_model=AttemptStartResponse,
    summary="Start (or resume) an attempt — returns questions WITHOUT answers",
)
async def start_attempt(
    quiz_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> AttemptStartResponse:
    quiz = await _get_quiz_or_404(_oid(quiz_id, "quiz id"))
    course = await _get_course_or_404(quiz["course_id"])

    if _is_owner(course, user):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Instructors cannot take their own quiz.")
    if course.get("archived_at"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This course is archived — it's read-only now.")
    if not quiz.get("is_published"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Quiz not found.")
    if not await _is_enrolled(course["_id"], user["_id"]):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You must be enrolled in this course to take this quiz."
        )

    attempts = await quiz_attempts_collection.find(
        {"quiz_id": quiz["_id"], "student_id": user["_id"]}
    ).to_list(length=None)
    attempts = [await _finalize_if_expired(a) for a in attempts]

    questions_out = [_question_out(q, include_answer=False) for q in quiz.get("questions", [])]

    # Resume an unfinished attempt instead of burning a new one (e.g. page refresh).
    in_progress = next((a for a in attempts if a["status"] == "in_progress"), None)
    if in_progress is not None:
        return AttemptStartResponse(
            attempt_id=str(in_progress["_id"]),
            quiz_id=str(quiz["_id"]),
            quiz_title=quiz["title"],
            attempt_number=in_progress["attempt_number"],
            max_attempts=quiz.get("max_attempts", 1),
            started_at=_utc(in_progress["started_at"]),
            deadline=_utc(in_progress.get("deadline")),
            server_now=_now(),
            questions=questions_out,
        )

    used = len([a for a in attempts if a["status"] != "in_progress"])
    max_attempts = quiz.get("max_attempts", 1)
    if used >= max_attempts:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"No attempts left — you have used {used} of {max_attempts}.",
        )

    now = _now()
    limit = quiz.get("time_limit_minutes")
    doc: dict[str, Any] = {
        "quiz_id": quiz["_id"],
        "student_id": user["_id"],
        "attempt_number": used + 1,
        "status": "in_progress",
        "started_at": now,
        "deadline": now + timedelta(minutes=limit) if limit else None,
        "submitted_at": None,
        "answers": {},
        "score": None,
        "max_score": _total_points(quiz),
    }
    result = await quiz_attempts_collection.insert_one(doc)

    return AttemptStartResponse(
        attempt_id=str(result.inserted_id),
        quiz_id=str(quiz["_id"]),
        quiz_title=quiz["title"],
        attempt_number=doc["attempt_number"],
        max_attempts=max_attempts,
        started_at=now,
        deadline=doc["deadline"],
        server_now=now,
        questions=questions_out,
    )


@router.post(
    "/quiz-attempts/{attempt_id}/submit",
    response_model=AttemptResponse,
    summary="Submit answers — graded on the server",
)
async def submit_attempt(
    attempt_id: str,
    payload: AttemptSubmit,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> AttemptResponse:
    attempt = await quiz_attempts_collection.find_one({"_id": _oid(attempt_id, "attempt id")})
    if attempt is None or attempt["student_id"] != user["_id"]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found.")
    if attempt["status"] != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, "This attempt has already been submitted.")

    quiz = await _get_quiz_or_404(attempt["quiz_id"])

    # Server-side time limit.
    attempt = await _finalize_if_expired(attempt)
    if attempt["status"] == "expired":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Time limit exceeded — this attempt was closed with a score of 0.",
        )

    # Keep only answers for real questions with a valid option index.
    valid = {q["id"]: len(q["options"]) for q in quiz.get("questions", [])}
    answers = {
        qid: idx
        for qid, idx in payload.answers.items()
        if qid in valid and isinstance(idx, int) and 0 <= idx < valid[qid]
    }

    score = _grade(quiz, answers)
    update = {
        "status": "submitted",
        "submitted_at": _now(),
        "answers": answers,
        "score": score,
    }
    await quiz_attempts_collection.update_one({"_id": attempt["_id"]}, {"$set": update})
    attempt.update(update)

    return _attempt_to_response(
        attempt,
        quiz,
        include_results=True,
        reveal_answers=quiz.get("show_answers_after_submit", True),
    )


@router.get(
    "/quizzes/{quiz_id}/attempts/mine",
    response_model=list[AttemptResponse],
    summary="My attempts for a quiz, with results",
)
async def my_attempts(
    quiz_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[AttemptResponse]:
    quiz = await _get_quiz_or_404(_oid(quiz_id, "quiz id"))
    if not await _is_enrolled(quiz["course_id"], user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You must be enrolled in this course.")

    attempts = await quiz_attempts_collection.find(
        {"quiz_id": quiz["_id"], "student_id": user["_id"]}
    ).sort("attempt_number", 1).to_list(length=None)
    attempts = [await _finalize_if_expired(a) for a in attempts]

    reveal = quiz.get("show_answers_after_submit", True)
    return [
        _attempt_to_response(a, quiz, include_results=True, reveal_answers=reveal)
        for a in attempts
    ]


# ============================================================
# Results (instructor)
# ============================================================

@router.get(
    "/quizzes/{quiz_id}/attempts",
    response_model=list[AttemptResponse],
    summary="All attempts for a quiz (owning instructor / admin)",
)
async def list_quiz_attempts(
    quiz_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> list[AttemptResponse]:
    quiz = await _get_quiz_or_404(_oid(quiz_id, "quiz id"))
    course = await _get_course_or_404(quiz["course_id"])
    if not (_is_owner(course, user) or user["role"] == "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the course's instructor can view results.")

    attempts = await quiz_attempts_collection.find(
        {"quiz_id": quiz["_id"]}
    ).sort([("student_id", 1), ("attempt_number", 1)]).to_list(length=None)
    attempts = [await _finalize_if_expired(a) for a in attempts]

    # One query for all student names.
    students = await users_collection.find(
        {"_id": {"$in": list({a["student_id"] for a in attempts})}},
        {"name": 1, "email": 1},
    ).to_list(length=None)
    by_id = {s["_id"]: s for s in students}

    return [_attempt_to_response(a, quiz, student=by_id.get(a["student_id"])) for a in attempts]


@router.get(
    "/quiz-attempts/{attempt_id}",
    response_model=AttemptResponse,
    summary="One attempt with per-question results (owner sees everything)",
)
async def get_attempt(
    attempt_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> AttemptResponse:
    attempt = await quiz_attempts_collection.find_one({"_id": _oid(attempt_id, "attempt id")})
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found.")

    quiz = await _get_quiz_or_404(attempt["quiz_id"])
    course = await _get_course_or_404(quiz["course_id"])
    is_owner = _is_owner(course, user) or user["role"] == "admin"
    is_self = attempt["student_id"] == user["_id"]
    if not (is_owner or is_self):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found.")

    attempt = await _finalize_if_expired(attempt)
    student = await users_collection.find_one(
        {"_id": attempt["student_id"]}, {"name": 1, "email": 1}
    )
    return _attempt_to_response(
        attempt,
        quiz,
        student=student,
        include_results=True,
        # Owner always sees the answers; the student only if allowed.
        reveal_answers=is_owner or quiz.get("show_answers_after_submit", True),
    )
