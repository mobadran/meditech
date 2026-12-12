import re
import secrets
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy import text as sql_text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record as audit
from app.authorization import ensure_access, ensure_owner
from app.core.config import get_settings
from app.db import get_db
from app.integrations.ai import deidentify, get_provider
from app.integrations.document_text import LocalDocumentTextExtractor, TextExtractionUnavailable
from app.integrations.storage import R2Storage, StorageUnavailable, validate_file
from app.models import (AccountType, OrgType, PermissionLevel, RequestStatus, access_requests,
                        admin_accounts, ai_conversations, ai_messages, ai_summaries, audit_events,
                        diagnoses, lab_results, medications, organization_access, organizations,
                        patient_accounts, patient_allergies, patient_conditions, patients, result_files,
                        sessions, visits)
from app.schemas import (AccessDecision, AccessGrant, ChatMessage, ClinicalRecordCreate, Credentials,
                         OrganizationCreate, OrganizationUpdate, PatientRegistration, ProfileUpdate,
                         ResultCreate, TemporaryPatient, VisitCreate)
from app.security import (current_actor, hash_password, new_session, require, require_csrf,
                          verify_password)

settings = get_settings()
app = FastAPI(title=settings.app_name, version="1.0.0", openapi_url=f"{settings.api_prefix}/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list,
                   allow_credentials=True, allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
                   allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"])
api = settings.api_prefix


@app.on_event("startup")
def validate_security_configuration():
    if settings.session_token_pepper in {"", "replace-with-random-local-value"}:
        raise RuntimeError("SESSION_TOKEN_PEPPER must be configured before starting the API")
    if settings.app_env == "production" and not settings.cookie_secure:
        raise RuntimeError("COOKIE_SECURE must be enabled in production")


@app.middleware("http")
async def cookie_csrf_protection(request: Request, call_next):
    mutating = request.method in {"POST", "PUT", "PATCH", "DELETE"}
    is_auth_entry = request.url.path.startswith(f"{api}/auth/") and not request.url.path.endswith("/logout")
    uses_bearer = request.headers.get("authorization", "").lower().startswith("bearer ")
    if mutating and not is_auth_entry and not uses_bearer and request.cookies.get("meditech_session"):
        cookie = request.cookies.get("meditech_csrf", "")
        header = request.headers.get("x-csrf-token", "")
        if not cookie or not header or not secrets.compare_digest(cookie, header):
            return Response(content='{"detail":"CSRF validation failed"}', status_code=403,
                            media_type="application/json")
    return await call_next(request)


def issue_session(db: Session, kind: AccountType, subject_id: UUID, response: Response) -> str:
    token = new_session(db, kind, subject_id)
    csrf = secrets.token_urlsafe(24)
    response.set_cookie("meditech_session", token, httponly=True, secure=settings.cookie_secure,
                        samesite="lax", max_age=7 * 86400, path="/")
    response.set_cookie("meditech_csrf", csrf, httponly=False, secure=settings.cookie_secure,
                        samesite="lax", max_age=7 * 86400, path="/")
    return token


def login_response(db: Session, kind: AccountType, subject_id: UUID, response: Response, label: str,
                   expose_bearer: bool = True) -> dict:
    token = issue_session(db, kind, subject_id, response)
    db.commit()
    result = {"subject_type": kind.value, "subject_id": str(subject_id), "label": label}
    if expose_bearer:
        result.update({"access_token": token, "token_type": "bearer"})
    return result


def patient_login_by_username(db: Session, username: str):
    account = db.scalar(select(patient_accounts).where(patient_accounts.username == username.strip().casefold()))
    return account


def active_grant(db: Session, patient_id: UUID, org_id: UUID):
    return db.scalar(select(organization_access).where(organization_access.patient_id == patient_id,
                        organization_access.organization_id == org_id,
                        organization_access.revoked_at.is_(None)))


@app.get("/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(sql_text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(503, "Database unavailable") from exc
    return {"status": "ok", "database": "connected"}


@app.post(f"{api}/auth/admin/bootstrap", status_code=201)
def bootstrap_admin(body: Credentials, request: Request, db: Session = Depends(get_db)):
    configured = settings.admin_bootstrap_token
    supplied = request.headers.get("x-bootstrap-token", "")
    if settings.app_env != "development" or not configured or not secrets.compare_digest(configured, supplied):
        raise HTTPException(404, "Not found")
    if db.scalar(select(admin_accounts.id)) is not None:
        raise HTTPException(409, "Administrator already initialized")
    row = admin_accounts(username=body.username.strip().casefold(), password_hash=hash_password(body.password))
    db.add(row)
    db.flush()
    audit(db, "admin", row.id, "admin.bootstrap", resource_type="admin", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "username": row.username}


@app.post(f"{api}/auth/admin/login")
def admin_login(body: Credentials, response: Response, db: Session = Depends(get_db)):
    row = db.scalar(select(admin_accounts).where(admin_accounts.username == body.username.strip().casefold()))
    if not row or not row.is_active or not verify_password(body.password, row.password_hash):
        raise HTTPException(401, "Invalid credentials")
    audit(db, "admin", row.id, "auth.login")
    return login_response(db, AccountType.admin, row.id, response, row.username)


@app.post(f"{api}/auth/organizations/login")
def organization_login(body: Credentials, response: Response, db: Session = Depends(get_db)):
    row = db.scalar(select(organizations).where(organizations.username == body.username.strip().casefold()))
    if not row or not row.is_active or not verify_password(body.password, row.password_hash):
        raise HTTPException(401, "Invalid credentials")
    audit(db, "organization", row.id, "auth.login", organization_id=row.id)
    return login_response(db, AccountType.organization, row.id, response, row.name, expose_bearer=False)


@app.post(f"{api}/auth/patients/register", status_code=201)
def patient_register(body: PatientRegistration, response: Response, db: Session = Depends(get_db)):
    national_id = body.national_id.strip()
    patient = db.scalar(select(patients).where(patients.national_id == national_id).with_for_update())
    if patient is None:
        patient = patients(national_id=national_id, full_name=body.full_name)
        db.add(patient)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(409, "Identity already exists") from exc
        account = patient_accounts(patient_id=patient.id)
        db.add(account)
    else:
        account = db.get(patient_accounts, patient.id, with_for_update=True)
        if account is None:
            account = patient_accounts(patient_id=patient.id)
            db.add(account)
        if account.claimed_at is not None:
            raise HTTPException(409, "Identity cannot be claimed")
        if body.full_name and not patient.full_name:
            patient.full_name = body.full_name
    username = body.username.strip().casefold()
    if db.scalar(select(patient_accounts.patient_id).where(patient_accounts.username == username)):
        raise HTTPException(409, "Username unavailable")
    account.username = username
    account.password_hash = hash_password(body.password)
    account.claimed_at = datetime.now(timezone.utc)
    db.flush()
    provisional = db.scalars(select(organization_access).where(
        organization_access.patient_id == patient.id,
        organization_access.is_provisional.is_(True),
        organization_access.revoked_at.is_(None)).with_for_update()).all()
    for grant in provisional:
        grant.revoked_at = datetime.now(timezone.utc)
        audit(db, "patient", patient.id, "access.provisional_revoked_on_claim",
              patient_id=patient.id, organization_id=grant.organization_id,
              resource_type="organization_access", resource_id=grant.id)
    audit(db, "patient", patient.id, "patient.identity.claimed", patient_id=patient.id)
    return login_response(db, AccountType.patient, patient.id, response, body.username)


@app.post(f"{api}/auth/patients/login")
def patient_login(body: Credentials, response: Response, db: Session = Depends(get_db)):
    account = patient_login_by_username(db, body.username)
    if not account or not account.password_hash or not verify_password(body.password, account.password_hash):
        raise HTTPException(401, "Invalid credentials")
    audit(db, "patient", account.patient_id, "auth.login", patient_id=account.patient_id)
    return login_response(db, AccountType.patient, account.patient_id, response, body.username)


@app.get(f"{api}/auth/me")
def me(actor: dict = Depends(current_actor)):
    return {"subject_type": actor["type"], "subject_id": str(actor["id"])}


@app.post(f"{api}/auth/logout")
def logout(request: Request, actor: dict = Depends(current_actor), db: Session = Depends(get_db)):
    require_csrf(request)
    actor["session"].revoked_at = datetime.now(timezone.utc)
    audit(db, actor["type"], actor["id"], "auth.logout")
    db.commit()
    return {"status": "logged_out"}


@app.post(f"{api}/admin/organizations", status_code=201)
def create_organization(body: OrganizationCreate, actor: dict = Depends(require(AccountType.admin)), db: Session = Depends(get_db)):
    try:
        kind = OrgType(body.type)
    except ValueError as exc:
        raise HTTPException(422, "Invalid organization type") from exc
    row = organizations(name=body.name, type=kind, username=body.username.strip().casefold(),
                        password_hash=hash_password(body.password), is_active=True)
    db.add(row)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Organization username unavailable") from exc
    audit(db, "admin", actor["id"], "organization.created", organization_id=row.id,
          resource_type="organization", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "name": row.name, "type": row.type.value,
            "username": row.username, "is_active": row.is_active}


@app.get(f"{api}/admin/organizations")
def list_organizations(actor: dict = Depends(require(AccountType.admin)), db: Session = Depends(get_db), limit: int = Query(50, ge=1, le=100)):
    rows = db.scalars(select(organizations).order_by(organizations.name).limit(limit)).all()
    return [{"id": str(o.id), "name": o.name, "type": o.type.value, "username": o.username,
             "is_active": o.is_active} for o in rows]


@app.get(f"{api}/admin/audit-events")
def list_audit_events(actor: dict = Depends(require(AccountType.admin)), db: Session = Depends(get_db),
                      limit: int = Query(100, ge=1, le=200), offset: int = Query(0, ge=0),
                      patient_id: UUID | None = None, organization_id: UUID | None = None):
    query = select(audit_events).order_by(audit_events.occurred_at.desc()).limit(limit).offset(offset)
    if patient_id:
        query = query.where(audit_events.patient_id == patient_id)
    if organization_id:
        query = query.where(audit_events.organization_id == organization_id)
    rows = db.scalars(query).all()
    return [{"id": str(row.id), "actor_type": row.actor_type,
             "actor_id": str(row.actor_id) if row.actor_id else None,
             "organization_id": str(row.organization_id) if row.organization_id else None,
             "patient_id": str(row.patient_id) if row.patient_id else None,
             "action": row.action, "resource_type": row.resource_type,
             "resource_id": str(row.resource_id) if row.resource_id else None,
             "metadata": row.metadata_json, "occurred_at": row.occurred_at} for row in rows]


@app.patch(f"{api}/admin/organizations/{{org_id}}")
def update_organization(org_id: UUID, body: OrganizationUpdate, actor: dict = Depends(require(AccountType.admin)), db: Session = Depends(get_db)):
    row = db.get(organizations, org_id)
    if row is None:
        raise HTTPException(404, "Organization not found")
    if body.name is not None:
        row.name = body.name
    if body.is_active is False and row.is_active:
        for session in db.scalars(select(sessions).where(sessions.subject_type == AccountType.organization,
                                     sessions.subject_id == row.id, sessions.revoked_at.is_(None))).all():
            session.revoked_at = datetime.now(timezone.utc)
    if body.is_active is not None:
        row.is_active = body.is_active
    audit(db, "admin", actor["id"], "organization.updated", organization_id=row.id,
          resource_type="organization", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "name": row.name, "type": row.type.value, "is_active": row.is_active}


@app.patch(f"{api}/admin/organizations/{{org_id}}/credentials")
def reset_org_password(org_id: UUID, body: Credentials, actor: dict = Depends(require(AccountType.admin)), db: Session = Depends(get_db)):
    row = db.get(organizations, org_id)
    if row is None:
        raise HTTPException(404, "Organization not found")
    row.username = body.username.strip().casefold()
    row.password_hash = hash_password(body.password)
    for session in db.scalars(select(sessions).where(sessions.subject_type == AccountType.organization,
                                 sessions.subject_id == row.id, sessions.revoked_at.is_(None))).all():
        session.revoked_at = datetime.now(timezone.utc)
    audit(db, "admin", actor["id"], "organization.credentials.reset", organization_id=row.id)
    db.commit()
    return {"status": "updated"}


@app.get(f"{api}/organizations")
def public_organizations(q: str = "", limit: int = Query(50, ge=1, le=100), db: Session = Depends(get_db)):
    rows = db.scalars(select(organizations).where(organizations.is_active.is_(True),
                         organizations.name.ilike(f"%{q}%")).order_by(organizations.name).limit(limit)).all()
    return [{"id": str(o.id), "name": o.name, "type": o.type.value} for o in rows]


@app.post(f"{api}/organizations/patients/temporary", status_code=201)
def temporary_patient(body: TemporaryPatient, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    national_id = body.national_id.strip()
    patient = db.scalar(select(patients).where(patients.national_id == national_id).with_for_update())
    if patient:
        raise HTTPException(409, "Patient identity already exists")
    patient = patients(national_id=national_id, full_name=body.full_name)
    db.add(patient)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Patient identity already exists") from exc
    db.add(patient_accounts(patient_id=patient.id))
    provisional = organization_access(patient_id=patient.id, organization_id=actor["id"],
                                      level=PermissionLevel.write, is_provisional=True)
    db.add(provisional)
    db.flush()
    audit(db, "organization", actor["id"], "patient.temporary_created",
          patient_id=patient.id, organization_id=actor["id"])
    audit(db, "organization", actor["id"], "access.provisional_granted",
          patient_id=patient.id, organization_id=actor["id"],
          resource_type="organization_access", resource_id=provisional.id)
    db.commit()
    return {"id": str(patient.id), "full_name": patient.full_name, "account_status": "temporary"}


@app.get(f"{api}/organizations/dashboard")
def organization_dashboard(actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    grants = db.scalars(
        select(organization_access)
        .where(organization_access.organization_id == actor["id"], organization_access.revoked_at.is_(None))
        .order_by(organization_access.granted_at.desc())
        .limit(50)
    ).all()
    patient_ids = [g.patient_id for g in grants]
    recent_patients = []
    results_count = 0
    files_count = 0
    if patient_ids:
        patient_rows = {p.id: p for p in db.scalars(select(patients).where(patients.id.in_(patient_ids))).all()}
        account_rows = {a.patient_id: a for a in db.scalars(select(patient_accounts).where(patient_accounts.patient_id.in_(patient_ids))).all()}
        for g in grants:
            p = patient_rows.get(g.patient_id)
            if not p:
                continue
            acc = account_rows.get(g.patient_id)
            is_temp = not (acc and acc.claimed_at)
            recent_patients.append({
                "id": str(p.id),
                "patient_id": str(p.id),
                "full_name": p.full_name,
                "national_id": p.national_id,
                "is_temporary": is_temp,
                "status": "temporary" if is_temp else "authorized",
                "level": g.level.value,
                "updated_at": g.granted_at,
            })
        results_count = db.scalars(
            select(lab_results.id).where(lab_results.patient_id.in_(patient_ids), lab_results.deleted_at.is_(None))
        ).all().__len__()
        files_count = db.scalars(
            select(result_files.id).where(result_files.patient_id.in_(patient_ids), result_files.deleted_at.is_(None))
        ).all().__len__()
    return {
        "recent_patients": recent_patients,
        "metrics": {
            "recent_patient_records": len(recent_patients),
            "results_on_file": results_count,
            "documents_on_file": files_count,
        },
        "updated_at": datetime.now(timezone.utc),
    }


@app.get(f"{api}/organizations/patients/search")
def find_patient(national_id: str, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    row = db.scalar(select(patients).where(patients.national_id == national_id.strip()))
    if row is None or active_grant(db, row.id, actor["id"]) is None:
        return {"found": False}
    audit(db, "organization", actor["id"], "patient.lookup", patient_id=row.id, organization_id=actor["id"])
    return {"found": True, "patient_id": str(row.id), "full_name": row.full_name}


@app.get(f"{api}/patients/me")
def patient_profile(actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    row = db.get(patients, actor["id"])
    account = db.get(patient_accounts, actor["id"])
    return {"id": str(row.id), "full_name": row.full_name, "phone": row.phone, "email": row.email,
            "address": row.address, "account_status": "claimed" if account.claimed_at else "temporary"}


@app.patch(f"{api}/patients/me")
def update_profile(body: ProfileUpdate, request: Request, actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    require_csrf(request)
    row = db.get(patients, actor["id"])
    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(row, key, value)
    audit(db, "patient", actor["id"], "patient.profile.updated", patient_id=actor["id"])
    db.commit()
    return {"status": "updated"}


@app.post(f"{api}/organizations/access-requests", status_code=202)
def create_access_request(national_id: str, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    patient = db.scalar(select(patients).where(patients.national_id == national_id.strip()))
    if not patient:
        return {"status": "submitted"}
    db.scalar(select(patients).where(patients.id == patient.id).with_for_update())
    if active_grant(db, patient.id, actor["id"]):
        return {"status": "submitted"}
    pending = db.scalar(select(access_requests).where(access_requests.patient_id == patient.id,
                           access_requests.organization_id == actor["id"], access_requests.status == RequestStatus.pending))
    if pending:
        return {"status": "submitted"}
    row = access_requests(patient_id=patient.id, organization_id=actor["id"], status=RequestStatus.pending)
    db.add(row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return {"status": "submitted"}
    audit(db, "organization", actor["id"], "access.requested", patient_id=patient.id,
          organization_id=actor["id"], resource_type="access_request", resource_id=row.id)
    db.commit()
    return {"status": "submitted"}


@app.get(f"{api}/patients/me/access-requests")
def patient_access_requests(actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    rows = db.scalars(select(access_requests).where(access_requests.patient_id == actor["id"]).order_by(access_requests.requested_at.desc())).all()
    return [{"id": str(r.id), "organization_id": str(r.organization_id), "organization_name": db.get(organizations, r.organization_id).name,
             "status": r.status.value, "requested_at": r.requested_at, "permission_level": r.permission_level.value if r.permission_level else None} for r in rows]


@app.post(f"{api}/patients/me/access-requests/{{request_id}}/decision")
def decide_access(request_id: UUID, body: AccessDecision, request: Request, actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    require_csrf(request)
    db.scalar(select(patients).where(patients.id == actor["id"]).with_for_update())
    row = db.scalar(select(access_requests).where(access_requests.id == request_id,
                         access_requests.patient_id == actor["id"]).with_for_update())
    if row is None or row.status != RequestStatus.pending:
        raise HTTPException(404, "Pending request not found")
    if body.decision not in {"approve", "reject"}:
        raise HTTPException(422, "decision must be approve or reject")
    row.decided_at = datetime.now(timezone.utc)
    if body.decision == "approve":
        if body.level not in {"read", "write"}:
            raise HTTPException(422, "Approval requires read or write permission")
        row.status = RequestStatus.approved
        row.permission_level = PermissionLevel(body.level)
        grant = active_grant(db, actor["id"], row.organization_id)
        if grant:
            old_level = grant.level.value
            grant.level = PermissionLevel(body.level)
            grant.changed_at = datetime.now(timezone.utc)
            action = "access.permission_changed"
            metadata = {"old_level": old_level, "new_level": body.level}
        else:
            grant = organization_access(patient_id=actor["id"], organization_id=row.organization_id,
                                        level=PermissionLevel(body.level), source_request_id=row.id)
            db.add(grant)
            db.flush()
            action = "access.granted"
            metadata = {"level": body.level}
        audit(db, "patient", actor["id"], action, patient_id=actor["id"],
              organization_id=row.organization_id, resource_type="organization_access",
              resource_id=grant.id, metadata=metadata)
    else:
        row.status = RequestStatus.rejected
        audit(db, "patient", actor["id"], "access.rejected", patient_id=actor["id"], organization_id=row.organization_id)
    db.commit()
    return {"id": str(row.id), "status": row.status.value}


@app.get(f"{api}/patients/me/organizations")
def list_patient_access(actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    rows = db.scalars(select(organization_access).where(organization_access.patient_id == actor["id"]).order_by(organization_access.granted_at)).all()
    return [{"grant_id": str(g.id), "organization_id": str(g.organization_id),
             "organization_name": db.get(organizations, g.organization_id).name,
             "level": g.level.value, "granted_at": g.granted_at, "changed_at": g.changed_at,
             "revoked_at": g.revoked_at} for g in rows]


@app.put(f"{api}/patients/me/organizations/{{org_id}}")
def grant_access(org_id: UUID, body: AccessGrant, request: Request, actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    require_csrf(request)
    if body.level not in {"read", "write"}:
        raise HTTPException(422, "level must be read or write")
    org = db.get(organizations, org_id)
    if not org or not org.is_active:
        raise HTTPException(404, "Organization not found")
    db.scalar(select(patients).where(patients.id == actor["id"]).with_for_update())
    grant = active_grant(db, actor["id"], org_id)
    if grant:
        old_level = grant.level.value
        grant.level = PermissionLevel(body.level)
        grant.changed_at = datetime.now(timezone.utc)
        action = "access.permission_changed"
        metadata = {"old_level": old_level, "new_level": body.level}
    else:
        grant = organization_access(patient_id=actor["id"], organization_id=org_id, level=PermissionLevel(body.level))
        db.add(grant)
        db.flush()
        action = "access.granted"
        metadata = {"level": body.level}
    pending = db.scalar(select(access_requests).where(access_requests.patient_id == actor["id"],
                           access_requests.organization_id == org_id,
                           access_requests.status == RequestStatus.pending).with_for_update())
    if pending:
        pending.status = RequestStatus.approved
        pending.permission_level = PermissionLevel(body.level)
        pending.decided_at = datetime.now(timezone.utc)
        audit(db, "patient", actor["id"], "access.request_approved_by_direct_grant",
              patient_id=actor["id"], organization_id=org_id,
              resource_type="access_request", resource_id=pending.id)
    audit(db, "patient", actor["id"], action, patient_id=actor["id"], organization_id=org_id,
          resource_type="organization_access", resource_id=grant.id, metadata=metadata)
    db.commit()
    return {"grant_id": str(grant.id), "level": grant.level.value, "granted_at": grant.granted_at}


@app.delete(f"{api}/patients/me/organizations/{{org_id}}")
def revoke_access(org_id: UUID, request: Request, actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    require_csrf(request)
    db.scalar(select(patients).where(patients.id == actor["id"]).with_for_update())
    grant = active_grant(db, actor["id"], org_id)
    if grant is None:
        raise HTTPException(404, "Active access not found")
    grant.revoked_at = datetime.now(timezone.utc)
    audit(db, "patient", actor["id"], "access.revoked", patient_id=actor["id"], organization_id=org_id,
          resource_type="organization_access", resource_id=grant.id)
    db.commit()
    return {"status": "revoked", "grant_id": str(grant.id)}


@app.post(f"{api}/patients/{{patient_id}}/visits", status_code=201)
def create_visit(patient_id: UUID, body: VisitCreate, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    ensure_access(db, actor["id"], patient_id, write=True)
    row = visits(patient_id=patient_id, organization_id=actor["id"], **body.model_dump())
    db.add(row)
    db.flush()
    audit(db, "organization", actor["id"], "medical_record.created", patient_id=patient_id,
          organization_id=actor["id"], resource_type="visit", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "patient_id": str(patient_id), "organization_id": str(actor["id"]),
            "occurred_at": row.occurred_at, "reason": row.reason, "notes": row.notes}


RECORD_MODELS = {"diagnosis": diagnoses, "medication": medications,
                 "allergy": patient_allergies, "condition": patient_conditions}


@app.post(f"{api}/patients/{{patient_id}}/records", status_code=201)
def create_clinical_record(patient_id: UUID, body: ClinicalRecordCreate,
                           actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    ensure_access(db, actor["id"], patient_id, write=True)
    model = RECORD_MODELS.get(body.kind)
    if model is None:
        raise HTTPException(422, "Unsupported record kind")
    visit_id = body.data.get("visit_id")
    if visit_id is not None and body.kind in {"diagnosis", "medication"}:
        linked_visit = db.scalar(select(visits).where(visits.id == visit_id,
                                   visits.patient_id == patient_id, visits.deleted_at.is_(None)))
        if linked_visit is None:
            raise HTTPException(404, "Visit not found")
    try:
        row = model(patient_id=patient_id, organization_id=actor["id"], **body.data)
    except TypeError as exc:
        raise HTTPException(422, "Invalid record fields") from exc
    db.add(row)
    db.flush()
    audit(db, "organization", actor["id"], "medical_record.created", patient_id=patient_id,
          organization_id=actor["id"], resource_type=body.kind, resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "kind": body.kind, "patient_id": str(patient_id)}


@app.post(f"{api}/patients/{{patient_id}}/results", status_code=201)
def create_result(patient_id: UUID, body: ResultCreate, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    ensure_access(db, actor["id"], patient_id, write=True)
    if body.result_type not in {"laboratory", "scan"} or body.result_kind not in {"quantitative", "narrative"}:
        raise HTTPException(422, "Invalid result type or kind")
    if body.result_kind == "quantitative" and body.measured_value is None:
        raise HTTPException(422, "Quantitative results require measured_value")
    if body.result_kind == "narrative" and not body.narrative:
        raise HTTPException(422, "Narrative results require narrative text")
    if body.visit_id is not None:
        linked_visit = db.scalar(select(visits).where(visits.id == body.visit_id,
                                   visits.patient_id == patient_id, visits.deleted_at.is_(None)))
        if linked_visit is None:
            raise HTTPException(404, "Visit not found")
    row = lab_results(patient_id=patient_id, organization_id=actor["id"], **body.model_dump())
    db.add(row)
    db.flush()
    audit(db, "organization", actor["id"], "medical_record.created", patient_id=patient_id,
          organization_id=actor["id"], resource_type="result", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "patient_id": str(patient_id), "result_type": row.result_type,
            "result_kind": row.result_kind, "test_name": row.test_name}


@app.get(f"{api}/patients/{{patient_id}}/history")
def patient_history(patient_id: UUID, actor: dict = Depends(current_actor), db: Session = Depends(get_db),
                    limit: int = Query(100, ge=1, le=200)):
    grant = None
    if actor["type"] == "patient":
        if actor["id"] != patient_id:
            raise HTTPException(404, "Patient not found")
    elif actor["type"] == "organization":
        grant = ensure_access(db, actor["id"], patient_id)
    else:
        raise HTTPException(403, "Insufficient role")
    patient_row = db.get(patients, patient_id)
    if patient_row is None:
        raise HTTPException(404, "Patient not found")
    account_row = db.get(patient_accounts, patient_id)
    is_temp = not (account_row and account_row.claimed_at)
    result = {
        "patient": {
            "id": str(patient_row.id),
            "patient_id": str(patient_row.id),
            "full_name": patient_row.full_name,
            "national_id": patient_row.national_id,
            "is_temporary": is_temp,
            "account_status": "temporary" if is_temp else "claimed",
            "access_status": "authorized" if grant else "self",
            "access_level": grant.level.value if grant else "read",
        }
    }
    for name, model in (("visits", visits), ("diagnoses", diagnoses), ("medications", medications),
                        ("allergies", patient_allergies), ("conditions", patient_conditions), ("results", lab_results)):
        rows = db.scalars(select(model).where(model.patient_id == patient_id, model.deleted_at.is_(None)).order_by(model.created_at.desc()).limit(limit)).all()
        result[name] = [{c.name: (str(getattr(row, c.name)) if isinstance(getattr(row, c.name), UUID) else getattr(row, c.name))
                         for c in model.__table__.columns} for row in rows]
    result["summaries"] = [{"id": str(r.id), "result_id": str(r.result_id) if r.result_id else None,
                            "file_id": str(r.file_id) if r.file_id else None,
                            "summary_text": r.summary_text, "created_at": r.created_at}
                           for r in db.scalars(select(ai_summaries).where(ai_summaries.patient_id == patient_id).order_by(ai_summaries.created_at.desc()).limit(limit)).all()]
    org_ids = {
        row["organization_id"]
        for key in ("visits", "diagnoses", "medications", "allergies", "conditions", "results")
        for row in result.get(key, [])
        if row.get("organization_id")
    }
    if org_ids:
        orgs = db.scalars(select(organizations).where(organizations.id.in_(org_ids))).all()
        result["organization_names"] = {str(o.id): o.name for o in orgs}
    else:
        result["organization_names"] = {}
    return result


@app.get(f"{api}/patients/{{patient_id}}/results")
def list_results(patient_id: UUID, actor: dict = Depends(current_actor), db: Session = Depends(get_db),
                 limit: int = Query(100, ge=1, le=200)):
    if actor["type"] == "patient":
        if actor["id"] != patient_id:
            raise HTTPException(404, "Patient not found")
    elif actor["type"] == "organization":
        ensure_access(db, actor["id"], patient_id)
    else:
        raise HTTPException(403, "Insufficient role")
    rows = db.scalars(select(lab_results).where(lab_results.patient_id == patient_id,
                         lab_results.deleted_at.is_(None)).order_by(lab_results.reported_at.desc()).limit(limit)).all()
    return [{"id": str(r.id), "result_type": r.result_type, "result_kind": r.result_kind,
             "test_name": r.test_name, "measured_value": r.measured_value, "unit": r.unit,
             "reference_range": r.reference_range, "abnormality": r.abnormality,
             "narrative": r.narrative, "reported_at": r.reported_at,
             "organization_id": str(r.organization_id)} for r in rows]


@app.get(f"{api}/patients/{{patient_id}}/files")
def list_files(patient_id: UUID, actor: dict = Depends(current_actor), db: Session = Depends(get_db),
               limit: int = Query(100, ge=1, le=200)):
    if actor["type"] == "patient":
        if actor["id"] != patient_id:
            raise HTTPException(404, "Patient not found")
    elif actor["type"] == "organization":
        ensure_access(db, actor["id"], patient_id)
    else:
        raise HTTPException(403, "Insufficient role")
    rows = db.scalars(select(result_files).where(result_files.patient_id == patient_id,
                         result_files.deleted_at.is_(None)).order_by(result_files.uploaded_at.desc()).limit(limit)).all()
    return [{"id": str(r.id), "result_id": str(r.result_id) if r.result_id else None,
             "filename": r.original_filename, "media_type": r.media_type,
             "size_bytes": r.size_bytes, "uploaded_at": r.uploaded_at} for r in rows]


@app.patch(f"{api}/records/{{kind}}/{{record_id}}")
def update_record(kind: str, record_id: UUID, data: dict, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    model = {**RECORD_MODELS, "visit": visits, "result": lab_results}.get(kind)
    if not model:
        raise HTTPException(404, "Record not found")
    row = db.get(model, record_id)
    if not row or row.deleted_at is not None:
        raise HTTPException(404, "Record not found")
    ensure_access(db, actor["id"], row.patient_id, write=True)
    ensure_owner(row, actor["id"])
    allowed = {c.name for c in model.__table__.columns} - {"id", "patient_id", "organization_id", "created_at", "updated_at", "deleted_at"}
    if set(data) - allowed:
        raise HTTPException(422, "Immutable or unknown fields supplied")
    for key, value in data.items():
        if key == "visit_id" and value is not None:
            linked_visit = db.scalar(select(visits).where(visits.id == value,
                                       visits.patient_id == row.patient_id, visits.deleted_at.is_(None)))
            if linked_visit is None:
                raise HTTPException(404, "Visit not found")
        setattr(row, key, value)
    audit(db, "organization", actor["id"], "medical_record.updated", patient_id=row.patient_id,
          organization_id=actor["id"], resource_type=kind, resource_id=row.id)
    db.commit()
    return {"status": "updated"}


@app.delete(f"{api}/records/{{kind}}/{{record_id}}")
def delete_record(kind: str, record_id: UUID, actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    model = {**RECORD_MODELS, "visit": visits, "result": lab_results}.get(kind)
    row = db.get(model, record_id) if model else None
    if not row or row.deleted_at is not None:
        raise HTTPException(404, "Record not found")
    ensure_access(db, actor["id"], row.patient_id, write=True)
    ensure_owner(row, actor["id"])
    row.deleted_at = datetime.now(timezone.utc)
    audit(db, "organization", actor["id"], "medical_record.deleted", patient_id=row.patient_id,
          organization_id=actor["id"], resource_type=kind, resource_id=row.id)
    db.commit()
    return {"status": "deleted"}


@app.post(f"{api}/patients/{{patient_id}}/files", status_code=201)
async def upload_file(patient_id: UUID, file: UploadFile = File(...), result_id: UUID | None = None,
                      actor: dict = Depends(require(AccountType.organization)), db: Session = Depends(get_db)):
    ensure_access(db, actor["id"], patient_id, write=True)
    if result_id is not None:
        result = db.scalar(select(lab_results).where(lab_results.id == result_id,
                              lab_results.patient_id == patient_id, lab_results.deleted_at.is_(None)))
        if result is None:
            raise HTTPException(404, "Result not found")
        ensure_owner(result, actor["id"])
    max_bytes = min(settings.max_upload_bytes, 104857600)
    payload = await file.read(max_bytes + 1)
    if len(payload) > max_bytes:
        raise HTTPException(413, "File exceeds 100 MB limit")
    try:
        media_type, digest = validate_file(file.filename or "", file.content_type or "", payload)
        key = R2Storage().put(patient_id, payload, media_type)
    except ValueError as exc:
        raise HTTPException(415, str(exc)) from exc
    except StorageUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    clean_filename = (file.filename or "upload").replace("\\", "/").split("/")[-1]
    clean_filename = re.sub(r"[^A-Za-z0-9._ -]", "_", clean_filename).strip(" .")[:255] or "upload"
    row = result_files(patient_id=patient_id, result_id=result_id, organization_id=actor["id"],
                       object_key=key, original_filename=clean_filename,
                       media_type=media_type, size_bytes=len(payload), sha256=digest)
    db.add(row)
    db.flush()
    audit(db, "organization", actor["id"], "file.uploaded", patient_id=patient_id,
          organization_id=actor["id"], resource_type="result_file", resource_id=row.id)
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        try:
            R2Storage().delete(key)
        except Exception:
            pass
        raise HTTPException(500, "File metadata could not be saved") from exc
    return {"id": str(row.id), "filename": row.original_filename, "size_bytes": row.size_bytes}


@app.get(f"{api}/files/{{file_id}}/download")
def download_file(file_id: UUID, actor: dict = Depends(current_actor), db: Session = Depends(get_db)):
    row = db.get(result_files, file_id)
    if not row or row.deleted_at is not None:
        raise HTTPException(404, "File not found")
    if actor["type"] == "patient":
        if actor["id"] != row.patient_id:
            raise HTTPException(404, "File not found")
    elif actor["type"] == "organization":
        ensure_access(db, actor["id"], row.patient_id)
    else:
        raise HTTPException(404, "File not found")
    try:
        payload = R2Storage().get(row.object_key)
    except StorageUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    audit(db, actor["type"], actor["id"], "file.retrieved", patient_id=row.patient_id,
          organization_id=actor["id"] if actor["type"] == "organization" else None,
          resource_type="result_file", resource_id=row.id)
    db.commit()
    return Response(payload, media_type=row.media_type,
                    headers={"Content-Disposition": f'attachment; filename="{row.original_filename}"',
                             "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@app.delete(f"{api}/files/{{file_id}}")
def delete_file(file_id: UUID, request: Request, actor: dict = Depends(require(AccountType.organization)),
                db: Session = Depends(get_db)):
    require_csrf(request)
    row = db.get(result_files, file_id)
    if not row or row.deleted_at is not None:
        raise HTTPException(404, "File not found")
    ensure_access(db, actor["id"], row.patient_id, write=True)
    if row.organization_id != actor["id"]:
        raise HTTPException(404, "File not found")
    row.deleted_at = datetime.now(timezone.utc)
    audit(db, "organization", actor["id"], "file.deleted", patient_id=row.patient_id,
          organization_id=actor["id"], resource_type="result_file", resource_id=row.id)
    db.commit()
    return {"status": "deleted"}


@app.post(f"{api}/patients/{{patient_id}}/results/{{result_id}}/summary", status_code=201)
def create_summary(patient_id: UUID, result_id: UUID, actor: dict = Depends(current_actor), db: Session = Depends(get_db)):
    if actor["type"] == "organization":
        ensure_access(db, actor["id"], patient_id, write=True)
    elif actor["type"] != "patient" or actor["id"] != patient_id:
        raise HTTPException(404, "Patient not found")
    source = db.scalar(select(lab_results).where(lab_results.id == result_id, lab_results.patient_id == patient_id,
                                 lab_results.deleted_at.is_(None)))
    if source is None:
        raise HTTPException(404, "Result not found")
    patient = db.get(patients, patient_id)
    clinical = " ".join(filter(None, [source.test_name, source.narrative, source.measured_value,
                                       source.unit, source.reference_range]))
    safe = deidentify(clinical, [patient.national_id, patient.full_name or "", patient.phone or "", patient.email or ""])
    try:
        result = get_provider().summarize(safe)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    row = ai_summaries(patient_id=patient_id, result_id=result_id, provider=result.provider,
                       model=result.model, summary_text=result.text)
    db.add(row)
    db.flush()
    audit(db, actor["type"], actor["id"], "ai.summary.generated", patient_id=patient_id,
          organization_id=actor["id"] if actor["type"] == "organization" else None,
          resource_type="ai_summary", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "provider": row.provider, "model": row.model,
            "summary_text": row.summary_text, "non_authoritative": True}


@app.post(f"{api}/patients/{{patient_id}}/files/{{file_id}}/summary", status_code=201)
def summarize_file(patient_id: UUID, file_id: UUID, actor: dict = Depends(current_actor),
                   db: Session = Depends(get_db)):
    if actor["type"] == "organization":
        ensure_access(db, actor["id"], patient_id, write=True)
    elif actor["type"] != "patient" or actor["id"] != patient_id:
        raise HTTPException(404, "Patient not found")
    file_row = db.scalar(select(result_files).where(result_files.id == file_id,
                             result_files.patient_id == patient_id, result_files.deleted_at.is_(None)))
    if file_row is None:
        raise HTTPException(404, "File not found")
    try:
        payload = R2Storage().get(file_row.object_key)
        extracted = LocalDocumentTextExtractor().extract(payload, file_row.media_type)
    except TextExtractionUnavailable as exc:
        raise HTTPException(422, str(exc)) from exc
    except StorageUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    patient = db.get(patients, patient_id)
    safe_text = deidentify(extracted, [patient.national_id, patient.full_name or "",
                                       patient.phone or "", patient.email or "", patient.address or ""])
    try:
        result = get_provider().summarize(safe_text)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    row = ai_summaries(patient_id=patient_id, file_id=file_row.id, provider=result.provider,
                       model=result.model, summary_text=result.text)
    db.add(row)
    db.flush()
    audit(db, actor["type"], actor["id"], "file.retrieved_for_summary", patient_id=patient_id,
          organization_id=actor["id"] if actor["type"] == "organization" else None,
          resource_type="result_file", resource_id=file_row.id)
    audit(db, actor["type"], actor["id"], "ai.summary.generated", patient_id=patient_id,
          organization_id=actor["id"] if actor["type"] == "organization" else None,
          resource_type="ai_summary", resource_id=row.id)
    db.commit()
    return {"id": str(row.id), "provider": row.provider, "model": row.model,
            "summary_text": row.summary_text, "non_authoritative": True,
            "source_file_id": str(file_row.id)}


@app.post(f"{api}/patients/me/ai/conversations", status_code=201)
def create_conversation(actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    row = ai_conversations(patient_id=actor["id"])
    db.add(row)
    db.flush()
    db.commit()
    return {"id": str(row.id), "created_at": row.created_at}


@app.get(f"{api}/patients/me/ai/conversations")
def list_conversations(actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    return [{"id": str(r.id), "title": r.title, "created_at": r.created_at}
            for r in db.scalars(select(ai_conversations).where(ai_conversations.patient_id == actor["id"]).order_by(ai_conversations.created_at.desc())).all()]


@app.get(f"{api}/patients/me/ai/conversations/{{conversation_id}}/messages")
def get_messages(conversation_id: UUID, actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    conversation = db.scalar(select(ai_conversations).where(ai_conversations.id == conversation_id,
                                ai_conversations.patient_id == actor["id"]))
    if not conversation:
        raise HTTPException(404, "Conversation not found")
    return [{"id": str(m.id), "role": m.role, "content": m.content, "created_at": m.created_at}
            for m in db.scalars(select(ai_messages).where(ai_messages.conversation_id == conversation_id).order_by(ai_messages.created_at)).all()]


@app.post(f"{api}/patients/me/ai/conversations/{{conversation_id}}/messages")
def send_message(conversation_id: UUID, body: ChatMessage, request: Request,
                 actor: dict = Depends(require(AccountType.patient)), db: Session = Depends(get_db)):
    require_csrf(request)
    conversation = db.scalar(select(ai_conversations).where(ai_conversations.id == conversation_id,
                                ai_conversations.patient_id == actor["id"]))
    if not conversation:
        raise HTTPException(404, "Conversation not found")
    patient = db.get(patients, actor["id"])
    context_parts = []
    for model, fields in ((visits, ("occurred_at", "reason", "notes")),
                          (diagnoses, ("description", "status", "diagnosed_at")),
                          (medications, ("name", "dose", "route", "frequency", "status")),
                          (patient_allergies, ("substance", "reaction", "severity", "status")),
                          (patient_conditions, ("name", "status", "onset_date")),
                          (lab_results, ("result_type", "test_name", "measured_value", "unit",
                                         "reference_range", "abnormality", "narrative", "reported_at"))):
        rows = db.scalars(select(model).where(model.patient_id == actor["id"],
                             model.deleted_at.is_(None)).order_by(model.created_at.desc()).limit(25)).all()
        for row in rows:
            context_parts.append("; ".join(f"{field}={getattr(row, field)}" for field in fields
                                            if getattr(row, field) is not None))
    identifiers = [patient.national_id, patient.full_name or "", patient.phone or "",
                   patient.email or "", patient.address or ""]
    context = deidentify("\n".join(context_parts)[:20000], identifiers)
    question = deidentify(body.content, identifiers)
    prior_rows = db.scalars(
        select(ai_messages)
        .where(ai_messages.conversation_id == conversation_id)
        .order_by(ai_messages.created_at.desc())
        .limit(20)
    ).all()
    history = [
        {
            "role": m.role,
            "content": deidentify(m.content, identifiers) if m.role == "user" else m.content,
        }
        for m in reversed(prior_rows)
        if m.role in {"user", "assistant"}
    ]
    try:
        result = get_provider().answer(context, question, history=history)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    user_row = ai_messages(conversation_id=conversation_id, role="user", content=body.content)
    bot_row = ai_messages(conversation_id=conversation_id, role="assistant", content=result.text,
                          provider=result.provider, model=result.model)
    db.add_all([user_row, bot_row])
    db.flush()
    audit(db, "patient", actor["id"], "ai.chat.message", patient_id=actor["id"],
          resource_type="ai_conversation", resource_id=conversation_id)
    db.commit()
    return {"user_message": {"id": str(user_row.id), "content": user_row.content},
            "assistant_message": {"id": str(bot_row.id), "content": bot_row.content,
                                  "provider": bot_row.provider, "model": bot_row.model}}

