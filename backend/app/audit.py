from uuid import UUID

from sqlalchemy.orm import Session

from app.models import audit_events


def record(db: Session, actor_type: str, actor_id: UUID | None, action: str,
           patient_id: UUID | None = None, organization_id: UUID | None = None,
           resource_type: str | None = None, resource_id: UUID | None = None,
           metadata: dict | None = None) -> None:
    db.add(audit_events(actor_type=actor_type, actor_id=actor_id, action=action,
                        patient_id=patient_id, organization_id=organization_id,
                        resource_type=resource_type, resource_id=resource_id,
                        metadata_json=metadata or {}))

