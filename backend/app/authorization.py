from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import PermissionLevel, organization_access, organizations


def ensure_access(db: Session, org_id: UUID, patient_id: UUID, write: bool = False):
    org = db.get(organizations, org_id)
    if org is None or not org.is_active:
        raise HTTPException(404, "Patient not found")
    grant = db.scalar(select(organization_access).where(
        organization_access.organization_id == org_id,
        organization_access.patient_id == patient_id,
        organization_access.revoked_at.is_(None)))
    if grant is None or (write and grant.level != PermissionLevel.write):
        raise HTTPException(404, "Patient not found")
    return grant


def ensure_owner(record, org_id: UUID):
    if record.organization_id != org_id:
        raise HTTPException(404, "Record not found")

