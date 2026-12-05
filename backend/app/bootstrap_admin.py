"""Interactively create the first platform administrator after database migrations."""
from getpass import getpass

from sqlalchemy import select

from app.audit import record as audit
from app.db import SessionLocal
from app.models import admin_accounts
from app.security import hash_password


def main() -> None:
    username = input("Initial administrator username: ").strip().casefold()
    password = getpass("Initial administrator password (12+ characters): ")
    confirmation = getpass("Confirm password: ")
    if len(password) < 12 or password != confirmation:
        raise SystemExit("Password must be at least 12 characters and both entries must match.")
    with SessionLocal.begin() as db:
        if db.scalar(select(admin_accounts.id).limit(1)) is not None:
            raise SystemExit("An administrator already exists; bootstrap is one-time.")
        account = admin_accounts(username=username, password_hash=hash_password(password), is_active=True)
        db.add(account)
        db.flush()
        audit(db, "admin", account.id, "admin.bootstrap", resource_type="admin", resource_id=account.id)
    print("Initial administrator created.")


if __name__ == "__main__":
    main()
