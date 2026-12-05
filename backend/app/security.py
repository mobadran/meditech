import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.models import AccountType, organizations, sessions

password_hash = PasswordHash.recommended()


def hash_password(raw: str) -> str:
    return password_hash.hash(raw)


def verify_password(raw: str, hashed: str) -> bool:
    try:
        return password_hash.verify(raw, hashed)
    except (ValueError, TypeError):
        return False


def token_digest(token: str) -> str:
    pepper = get_settings().session_token_pepper
    return hmac.new(pepper.encode(), token.encode(), hashlib.sha256).hexdigest()


def new_session(db: Session, kind: AccountType, subject_id: UUID) -> str:
    token = secrets.token_urlsafe(48)
    row = sessions(subject_type=kind, subject_id=subject_id, token_hash=token_digest(token),
                   expires_at=datetime.now(timezone.utc) + timedelta(days=7))
    db.add(row)
    db.flush()
    return token


def current_actor(request: Request, db: Session = Depends(get_db)) -> dict:
    token = request.cookies.get("meditech_session")
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        token = auth[7:].strip()
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")
    row = db.scalar(select(sessions).where(sessions.token_hash == token_digest(token),
                          sessions.revoked_at.is_(None), sessions.expires_at > datetime.now(timezone.utc)))
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")
    if row.subject_type == AccountType.organization:
        org = db.get(organizations, row.subject_id)
        if org is None or not org.is_active:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Organization is inactive")
    return {"type": row.subject_type.value, "id": row.subject_id, "session": row}


def require(kind: AccountType):
    def dependency(actor: dict = Depends(current_actor)) -> dict:
        if actor["type"] != kind.value:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient role")
        return actor
    return dependency


def require_csrf(request: Request) -> None:
    if request.headers.get("authorization", "").lower().startswith("bearer "):
        return
    if request.cookies.get("meditech_session"):
        cookie = request.cookies.get("meditech_csrf")
        header = request.headers.get("x-csrf-token")
        if not cookie or not header or not secrets.compare_digest(cookie, header):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "CSRF validation failed")

