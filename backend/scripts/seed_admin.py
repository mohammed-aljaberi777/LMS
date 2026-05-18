"""
One-off script to create the first admin user.

Run from the `backend/` folder with the conda env active:

    python -m scripts.seed_admin

You can override the defaults by setting these env vars before running:

    set ADMIN_NAME=Mohammed Aljubeh
    set ADMIN_EMAIL=admin@lms.local
    set ADMIN_PASSWORD=ChangeMe123!
    python -m scripts.seed_admin

If a user with the same email already exists, the script promotes them
to admin instead of failing — convenient for re-runs during development.
"""

import asyncio
import os
from datetime import datetime, timezone

from app.core.security import hash_password
from app.database import create_indexes, users_collection


ADMIN_NAME = os.getenv("ADMIN_NAME", "Admin User")
# Avoid reserved TLDs like .local / .test — Pydantic's EmailStr rejects them.
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@lms.com")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "ChangeMe123!")


async def main() -> None:
    # Make sure indexes exist (script can run before the API ever started).
    await create_indexes()

    email_lower = ADMIN_EMAIL.lower()
    existing = await users_collection.find_one({"email": email_lower})

    if existing is not None:
        if existing["role"] == "admin":
            print(f"OK: admin already exists ({email_lower}). Nothing to do.")
            return
        await users_collection.update_one(
            {"_id": existing["_id"]},
            {"$set": {"role": "admin"}},
        )
        print(f"OK: existing user {email_lower} promoted to admin.")
        return

    doc = {
        "name": ADMIN_NAME,
        "email": email_lower,
        "hashed_password": hash_password(ADMIN_PASSWORD),
        "role": "admin",
        "created_at": datetime.now(timezone.utc),
    }
    await users_collection.insert_one(doc)
    print(f"OK: admin created  -> {email_lower}")
    print(f"    password used  -> {ADMIN_PASSWORD}")
    print("    (CHANGE THIS PASSWORD before going to production!)")


if __name__ == "__main__":
    asyncio.run(main())
