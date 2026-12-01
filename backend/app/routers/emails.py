"""
Admin: email delivery dashboard.

GET  /admin/emails/config  -> mode, sender, allowed domains (never the password)
GET  /admin/emails         -> latest emails in the outbox with their status
POST /admin/emails/test    -> queue a test email to any address
POST /admin/emails/{id}/retry -> put a failed email back in the queue
"""

from datetime import datetime, timezone
from typing import Annotated, Any, Literal, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr

from app.config import settings
from app.core.dependencies import require_admin
from app.database import email_outbox_collection
from app.services.email import allowed_domains, app_link, is_allowed, queue_email, render

router = APIRouter(prefix="/admin/emails", tags=["emails"])

EmailStatus = Literal["queued", "sending", "sent", "skipped", "failed"]


class EmailConfigOut(BaseModel):
    mode: str
    sender: Optional[str] = None
    smtp_host: str
    smtp_ready: bool
    allowed_domains: list[str]


class EmailOut(BaseModel):
    id: str
    to: str
    subject: str
    kind: str
    status: EmailStatus
    attempts: int
    error: Optional[str] = None
    created_at: datetime
    sent_at: Optional[datetime] = None


class TestEmailIn(BaseModel):
    to: EmailStr


def _utc(dt):
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _out(d: dict[str, Any]) -> EmailOut:
    return EmailOut(id=str(d["_id"]), to=d["to"], subject=d["subject"], kind=d.get("kind", "general"),
                    status=d["status"], attempts=d.get("attempts", 0), error=d.get("error"),
                    created_at=_utc(d["created_at"]), sent_at=_utc(d.get("sent_at")))


@router.get("/config", response_model=EmailConfigOut, summary="Email settings (no secrets)")
async def email_config(_admin: Annotated[dict[str, Any], Depends(require_admin)]) -> EmailConfigOut:
    return EmailConfigOut(
        mode=settings.EMAIL_MODE.lower(),
        sender=settings.SMTP_USER or None,
        smtp_host=settings.SMTP_HOST,
        smtp_ready=bool(settings.SMTP_USER and settings.SMTP_PASSWORD),
        allowed_domains=sorted(allowed_domains()),
    )


@router.get("", response_model=list[EmailOut], summary="Latest emails and their delivery status")
async def list_emails(_admin: Annotated[dict[str, Any], Depends(require_admin)], limit: int = 50) -> list[EmailOut]:
    limit = max(1, min(limit, 200))
    docs = await email_outbox_collection.find({}).sort("created_at", -1).limit(limit).to_list(None)
    return [_out(d) for d in docs]


@router.post("/test", status_code=status.HTTP_202_ACCEPTED, summary="Queue a test email")
async def send_test(payload: TestEmailIn, admin: Annotated[dict[str, Any], Depends(require_admin)]) -> dict[str, str]:
    html_body, text = render(
        "Test email",
        [f"Hello! This is a test email sent by {admin.get('name')} from the {settings.EMAIL_FROM_NAME} admin panel.",
         "If you can read this, email delivery works."],
        button=("Open the LMS", app_link("/home")),
    )
    await queue_email(payload.to, f"[{settings.EMAIL_FROM_NAME}] Test email", html_body, text, kind="test")
    note = "" if is_allowed(payload.to) else " Note: this domain is not allowed, so it will be skipped."
    return {"message": f"Queued — it will be processed within about 30 seconds.{note}"}


@router.post("/{email_id}/retry", response_model=EmailOut, summary="Retry a failed email")
async def retry_email(email_id: str, _admin: Annotated[dict[str, Any], Depends(require_admin)]) -> EmailOut:
    try:
        oid = ObjectId(email_id)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid email id.")
    doc = await email_outbox_collection.find_one_and_update(
        {"_id": oid, "status": "failed"},
        {"$set": {"status": "queued", "attempts": 0, "next_attempt_at": datetime.now(timezone.utc), "error": None}},
        return_document=True,
    )
    if doc is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only failed emails can be retried.")
    return _out(doc)
