"""
Background worker — runs inside the API process, started in main.py (lifespan).

Every WORKER_INTERVAL seconds it:
  1. creates reminder notifications/emails for classes starting soon (services/reminders.py)
  2. places students still without a team once a project's teams deadline passes
  3. reminds teachers about project ideas still waiting ~1 day before the topic race
  4. sends queued emails (services/email.py)

One loop for all periodic jobs keeps things simple: no extra service to run.
"""

import asyncio
import logging

from app.services.email import process_outbox
from app.services.reminders import send_due_reminders

log = logging.getLogger("lms.worker")
WORKER_INTERVAL = 30  # seconds


async def run_worker() -> None:
    while True:
        try:
            from app.routers.projects import auto_assign_after_deadline, remind_pending_ideas  # late import: avoids a circular import

            await send_due_reminders()
            await auto_assign_after_deadline()
            await remind_pending_ideas()
            await process_outbox()
        except Exception as exc:  # never let one bad cycle stop the worker
            log.exception("Worker cycle failed: %s", exc)
        await asyncio.sleep(WORKER_INTERVAL)
