"""
Email service — Outbox pattern + background delivery.

Why an outbox?
  Sending 60 emails inside a web request would make the teacher wait, and a
  temporary network error would lose emails. Instead:

    queue_email()     -> saves the email in MongoDB with status "queued" (instant)
    process_outbox()  -> the background worker sends queued emails, retrying
                         failures with growing delays (1 → 5 → 15 minutes)
                         before giving up ("failed")

Safety:
  - EMAIL_MODE=console prints emails in the terminal instead of sending them.
  - EMAIL_ALLOWED_DOMAINS: real emails go only to these domains; anything else
    (e.g. fake test accounts like ahmed@lms.com) is marked "skipped".
  - Every recipient gets their OWN email — addresses are never shown to others.
"""

import asyncio
import html
import logging
import smtplib
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr
from typing import Any, Optional

from pymongo import ReturnDocument

from app.config import settings
from app.database import email_outbox_collection

log = logging.getLogger("lms.email")

RETRY_DELAYS = [timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=15)]
MAX_ATTEMPTS = len(RETRY_DELAYS) + 1


def allowed_domains() -> set[str]:
    return {d.strip().lower() for d in settings.EMAIL_ALLOWED_DOMAINS.split(",") if d.strip()}


def is_allowed(address: str) -> bool:
    domain = address.rsplit("@", 1)[-1].lower() if "@" in address else ""
    allowed = allowed_domains()
    return not allowed or domain in allowed


def app_link(path: str) -> str:
    return settings.FRONTEND_URL.rstrip("/") + "/" + path.lstrip("/")


# ------------------------------------------------------------------ templates

def render(title: str, paragraphs: list[str], button: Optional[tuple[str, str]] = None,
           footer: Optional[str] = None) -> tuple[str, str]:
    """One consistent, simple HTML layout + a plain-text version."""
    esc = html.escape
    body = "".join(f'<p style="margin:0 0 14px;line-height:1.55">{esc(p)}</p>' for p in paragraphs)
    btn = ""
    if button:
        label, url = button
        btn = (f'<p style="margin:22px 0"><a href="{esc(url)}" style="background:#2f7d63;color:#ffffff;'
               f'padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">'
               f'{esc(label)}</a></p>')
    foot = esc(footer or f"You receive this email because you use {settings.EMAIL_FROM_NAME}.")
    html_body = f"""<!doctype html><html><body style="margin:0;background:#f4f5f3;font-family:Segoe UI,Arial,sans-serif;color:#1e221c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e3e6e1">
<tr><td style="padding:18px 26px;border-bottom:1px solid #e3e6e1;font-weight:700;color:#2f7d63">{esc(settings.EMAIL_FROM_NAME)}</td></tr>
<tr><td style="padding:26px"><h2 style="margin:0 0 16px;font-size:20px">{esc(title)}</h2>{body}{btn}</td></tr>
<tr><td style="padding:14px 26px;border-top:1px solid #e3e6e1;font-size:12px;color:#6b7068">{foot}</td></tr>
</table></td></tr></table></body></html>"""
    text = "\n\n".join([title, *paragraphs] + ([f"{button[0]}: {button[1]}"] if button else []) + ["--", footer or settings.EMAIL_FROM_NAME])
    return html_body, text


# ------------------------------------------------------------------ queue

async def queue_email(to: str, subject: str, html_body: str, text_body: str,
                      kind: str = "general", meta: Optional[dict[str, Any]] = None) -> None:
    now = datetime.now(timezone.utc)
    await email_outbox_collection.insert_one({
        "to": to.strip().lower(), "subject": subject, "html": html_body, "text": text_body,
        "kind": kind, "meta": meta or {}, "status": "queued", "attempts": 0,
        "next_attempt_at": now, "created_at": now, "sent_at": None, "error": None,
    })


async def queue_many(recipients: list[str], subject: str, html_body: str, text_body: str,
                     kind: str = "general", meta: Optional[dict[str, Any]] = None) -> int:
    """One separate email per recipient (privacy: nobody sees the other addresses)."""
    seen: set[str] = set()
    for r in recipients:
        r = (r or "").strip().lower()
        if r and r not in seen:
            seen.add(r)
            await queue_email(r, subject, html_body, text_body, kind, meta)
    return len(seen)


# ------------------------------------------------------------------ delivery

def _smtp_send(to: str, subject: str, html_body: str, text_body: str, reply_to: Optional[str] = None) -> None:
    msg = EmailMessage()
    msg["From"] = formataddr((settings.EMAIL_FROM_NAME, settings.SMTP_USER))
    msg["To"] = to
    msg["Subject"] = subject
    if reply_to:
        msg["Reply-To"] = reply_to  # replies go to the teacher, not to the system account
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=20) as smtp:
        smtp.starttls()
        smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        smtp.send_message(msg)


async def _deliver(doc: dict[str, Any]) -> str:
    """Returns the final status for this attempt: sent | skipped. Raises on failure."""
    if not is_allowed(doc["to"]):
        return "skipped"
    if settings.EMAIL_MODE.lower() != "smtp":
        print(
            "\n" + "=" * 64 + f"\n📧  EMAIL (console mode — not sent)\nTo:      {doc['to']}\n"
            + (f"Reply-To: {(doc.get('meta') or {}).get('reply_to')}\n" if (doc.get('meta') or {}).get('reply_to') else "")
            +
            f"Subject: {doc['subject']}\n" + "-" * 64 + f"\n{doc['text']}\n" + "=" * 64 + "\n",
            flush=True,
        )
        return "sent"
    if not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        raise RuntimeError("SMTP_USER / SMTP_PASSWORD are not set in .env")
    await asyncio.to_thread(_smtp_send, doc["to"], doc["subject"], doc["html"], doc["text"],
                            (doc.get("meta") or {}).get("reply_to"))
    return "sent"


async def process_outbox(batch: int = 50) -> int:
    """Send due emails. Each one is CLAIMED atomically, so two workers never send it twice."""
    # Recovery: an email left "sending" (server stopped mid-send) goes back to the queue.
    stale = datetime.now(timezone.utc) - timedelta(minutes=10)
    await email_outbox_collection.update_many(
        {"status": "sending", "claimed_at": {"$lt": stale}}, {"$set": {"status": "queued"}}
    )
    done = 0
    for _ in range(batch):
        now = datetime.now(timezone.utc)
        doc = await email_outbox_collection.find_one_and_update(
            {"status": "queued", "next_attempt_at": {"$lte": now}},
            {"$set": {"status": "sending", "claimed_at": now}, "$inc": {"attempts": 1}},
            sort=[("next_attempt_at", 1)],
            return_document=ReturnDocument.AFTER,
        )
        if doc is None:
            break
        try:
            result = await _deliver(doc)
            await email_outbox_collection.update_one(
                {"_id": doc["_id"]},
                {"$set": {"status": result, "sent_at": now if result == "sent" else None,
                          "error": None if result == "sent" else "Recipient domain is not in EMAIL_ALLOWED_DOMAINS"}},
            )
        except Exception as exc:  # network error, wrong password, Gmail limit, ...
            attempt = doc["attempts"]
            final = attempt >= MAX_ATTEMPTS
            await email_outbox_collection.update_one(
                {"_id": doc["_id"]},
                {"$set": {"status": "failed" if final else "queued", "error": str(exc)[:300],
                          "next_attempt_at": now + (RETRY_DELAYS[min(attempt - 1, len(RETRY_DELAYS) - 1)] if not final else timedelta(0))}},
            )
            log.warning("Email to %s failed (attempt %s): %s", doc["to"], attempt, exc)
        done += 1
    return done
