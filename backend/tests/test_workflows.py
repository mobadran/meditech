import os
from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.models import sessions
from app.security import token_digest


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_identity_permissions_history_and_owner_boundaries(client, monkeypatch):
    bootstrap = client.post("/api/v1/auth/admin/bootstrap", headers={"X-Bootstrap-Token": "test-bootstrap-token"},
                            json={"username": "root", "password": "test-password-001"})
    assert bootstrap.status_code == 201
    admin = client.post("/api/v1/auth/admin/login", json={"username": "root", "password": "test-password-001"}).json()
    org_a = client.post("/api/v1/admin/organizations", headers=auth(admin["access_token"]),
                        json={"name": "Hospital A", "type": "hospital", "username": "hospital-a",
                              "password": "org-password-0001"})
    org_b = client.post("/api/v1/admin/organizations", headers=auth(admin["access_token"]),
                        json={"name": "Clinic B", "type": "clinic", "username": "clinic-b",
                              "password": "org-password-0002"})
    assert org_a.status_code == org_b.status_code == 201
    token_a = client.post("/api/v1/auth/organizations/login", json={"username": "hospital-a",
                          "password": "org-password-0001"}).json()
    client.post("/api/v1/auth/organizations/login", json={"username": "clinic-b",
                "password": "org-password-0002"})
    assert "access_token" not in token_a  # Organization web login is cookie transport.
    # Re-login A after B so cookie-backed requests identify A.
    client.post("/api/v1/auth/organizations/login", json={"username": "hospital-a",
                "password": "org-password-0001"})
    org_a_cookie = {"meditech_session": client.cookies.get("meditech_session")}
    csrf_a = client.cookies.get("meditech_csrf")
    temporary = client.post("/api/v1/organizations/patients/temporary", cookies=org_a_cookie,
                            headers={"X-CSRF-Token": csrf_a},
                            json={"national_id": "12345678901234", "full_name": "Synthetic Person"})
    assert temporary.status_code == 201
    patient_id = temporary.json()["id"]
    preclaim_visit = client.post(f"/api/v1/patients/{patient_id}/visits", cookies=org_a_cookie,
                                 headers={"X-CSRF-Token": csrf_a},
                                 json={"occurred_at": "2026-12-03T12:00:00Z", "reason": "Pre-claim synthetic visit"})
    assert preclaim_visit.status_code == 201
    patient = client.post("/api/v1/auth/patients/register", json={"national_id": "12345678901234",
                          "username": "synthetic-patient", "password": "patient-password-0001"})
    assert patient.status_code == 201
    patient_token = patient.json()["access_token"]
    assert client.get(f"/api/v1/patients/{patient_id}/history", cookies=org_a_cookie).status_code == 404
    duplicate = client.post("/api/v1/auth/patients/register", json={"national_id": "12345678901234",
                            "username": "another-user", "password": "patient-password-0002"})
    assert duplicate.status_code == 409
    grant = client.put(f"/api/v1/patients/me/organizations/{org_a.json()['id']}",
                       headers=auth(patient_token), json={"level": "write"})
    assert grant.status_code == 200
    objects = {}

    def put_object(_self, patient_key, payload, media_type):
        key = f"test/{patient_key}/report"
        objects[key] = (payload, media_type)
        return key

    def get_object(_self, key):
        return objects[key][0]

    from app.integrations.storage import R2Storage
    monkeypatch.setattr(R2Storage, "put", put_object)
    monkeypatch.setattr(R2Storage, "get", get_object)
    upload = client.post(f"/api/v1/patients/{patient_id}/files", cookies=org_a_cookie,
                         headers={"X-CSRF-Token": csrf_a},
                         files={"file": ("report.pdf", b"%PDF-1.7 synthetic", "application/pdf")})
    assert upload.status_code == 201
    file_id = upload.json()["id"]
    assert client.get(f"/api/v1/files/{file_id}/download", headers=auth(patient_token)).content.startswith(b"%PDF-")
    visit = client.post(f"/api/v1/patients/{patient_id}/visits", cookies=org_a_cookie,
                        json={"occurred_at": "2026-12-04T12:00:00Z", "reason": "Synthetic visit"})
    assert visit.status_code == 201
    # Clinic B cannot read an unapproved patient, despite being active.
    client.post("/api/v1/auth/organizations/login", json={"username": "clinic-b", "password": "org-password-0002"})
    org_b_cookie = {"meditech_session": client.cookies.get("meditech_session")}
    csrf_b = client.cookies.get("meditech_csrf")
    assert client.get(f"/api/v1/patients/{patient_id}/history", cookies=org_b_cookie).status_code == 404
    request = client.post("/api/v1/organizations/access-requests", cookies=org_b_cookie,
                          headers={"X-CSRF-Token": csrf_b},
                          params={"national_id": "12345678901234"})
    assert request.status_code == 202
    assert client.get(f"/api/v1/files/{file_id}/download", cookies=org_b_cookie).status_code == 404
    # Re-login patient so the integration client has a live patient cookie.
    client.post("/api/v1/auth/patients/login", json={"username": "synthetic-patient",
                "password": "patient-password-0001"})
    pending_requests = client.get("/api/v1/patients/me/access-requests", headers=auth(patient_token)).json()
    request_id = next(item["id"] for item in pending_requests if item["organization_id"] == org_b.json()["id"])
    decided = client.post(f"/api/v1/patients/me/access-requests/{request_id}/decision",
                          headers=auth(patient_token), json={"decision": "approve", "level": "read"})
    assert decided.status_code == 200
    history = client.get(f"/api/v1/patients/{patient_id}/history", cookies=org_b_cookie)
    assert history.status_code == 200 and len(history.json()["visits"]) == 2
    assert client.get(f"/api/v1/files/{file_id}/download", cookies=org_b_cookie).status_code == 200
    assert client.put(f"/api/v1/patients/me/organizations/{org_b.json()['id']}",
                      headers=auth(patient_token), json={"level": "write"}).status_code == 200
    assert client.put(f"/api/v1/patients/me/organizations/{org_b.json()['id']}",
                      headers=auth(patient_token), json={"level": "read"}).status_code == 200
    changed_grant = client.get("/api/v1/patients/me/organizations", headers=auth(patient_token)).json()
    current_clinic_grant = [entry for entry in changed_grant
                            if entry["organization_id"] == org_b.json()["id"] and entry["revoked_at"] is None][0]
    assert current_clinic_grant["changed_at"] is not None
    # Read-only access blocks writes, and the original organization owns the visit.
    assert client.post(f"/api/v1/patients/{patient_id}/visits", cookies=org_b_cookie,
                       json={"occurred_at": "2026-12-04T12:00:00Z"}).status_code == 404
    # Revoke B; its next request is denied, while A's grant remains available.
    assert client.delete(f"/api/v1/patients/me/organizations/{org_b.json()['id']}",
                         headers=auth(patient_token)).status_code == 200
    assert client.get(f"/api/v1/patients/{patient_id}/history", cookies=org_b_cookie).status_code == 404
    # Reauthorization appends a grant row; it does not overwrite the revoked one.
    assert client.put(f"/api/v1/patients/me/organizations/{org_b.json()['id']}",
                      headers=auth(patient_token), json={"level": "write"}).status_code == 200
    grant_history = client.get("/api/v1/patients/me/organizations", headers=auth(patient_token)).json()
    clinic_history = [entry for entry in grant_history if entry["organization_id"] == org_b.json()["id"]]
    assert len(clinic_history) == 2
    assert clinic_history[0]["revoked_at"] is not None or clinic_history[1]["revoked_at"] is not None
    # A different write-authorized organization still cannot modify Hospital A's visit.
    assert client.patch(f"/api/v1/records/visit/{visit.json()['id']}", cookies=org_b_cookie,
                        headers={"X-CSRF-Token": csrf_b},
                        json={"reason": "tamper"}).status_code == 404
    conversation = client.post("/api/v1/patients/me/ai/conversations", headers=auth(patient_token))
    assert conversation.status_code == 201
    sent = client.post(f"/api/v1/patients/me/ai/conversations/{conversation.json()['id']}/messages",
                       headers=auth(patient_token), json={"content": "Synthetic question"})
    assert sent.status_code == 200 and "[MOCK RESPONSE]" in sent.json()["assistant_message"]["content"]
    assert client.get(f"/api/v1/patients/me/ai/conversations/{conversation.json()['id']}/messages",
                      cookies=org_b_cookie).status_code == 403
    # Logout affects only the current device session; the second patient session remains valid.
    second = client.post("/api/v1/auth/patients/login", json={"username": "synthetic-patient",
                       "password": "patient-password-0001"}).json()["access_token"]
    assert client.post("/api/v1/auth/logout", headers=auth(patient_token)).status_code == 200
    assert client.get("/api/v1/auth/me", headers=auth(second)).status_code == 200
    assert client.get("/api/v1/auth/me", headers=auth(patient_token)).status_code == 401
    engine = create_engine(os.environ["TEST_DATABASE_URL"])
    with Session(engine) as db:
        row = db.scalar(select(sessions).where(sessions.token_hash == token_digest(second)))
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    engine.dispose()
    assert client.get("/api/v1/auth/me", headers=auth(second)).status_code == 401
    # Deactivation blocks A immediately; B's independent authorization remains intact.
    assert client.patch(f"/api/v1/admin/organizations/{org_a.json()['id']}",
                        headers=auth(admin["access_token"]), json={"is_active": False}).status_code == 200
    assert client.get(f"/api/v1/patients/{patient_id}/history", cookies=org_a_cookie).status_code == 401
    assert client.get(f"/api/v1/patients/{patient_id}/history", cookies=org_b_cookie).status_code == 200
    audit_rows = client.get("/api/v1/admin/audit-events", headers=auth(admin["access_token"])).json()
    assert any(row["action"] == "patient.identity.claimed" for row in audit_rows)

