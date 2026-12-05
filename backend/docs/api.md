# MediTech REST API

This reference describes the routes currently implemented by the backend. The API prefix is `/api/v1`; FastAPI also serves interactive OpenAPI documentation at `/docs` and the schema at `/api/v1/openapi.json`.

## Authentication and request conventions

All authenticated requests use a server-side session stored in PostgreSQL. Session tokens are opaque, expire after seven days, and are revocable per device.

- **Organization web session:** `POST /api/v1/auth/organizations/login` sets the `meditech_session` HttpOnly cookie and a readable `meditech_csrf` cookie. It does not return the bearer token in JSON. Send the value of `meditech_csrf` in `X-CSRF-Token` for every cookie-authenticated `POST`, `PUT`, `PATCH`, and `DELETE` request.
- **Patient/mobile session:** patient login and registration return `access_token`. Send it as `Authorization: Bearer <access_token>` and store it in OS secure storage. Bearer requests do not need the CSRF header.
- **Administrator session:** admin login returns a bearer token and also sets session cookies.
- Logout invalidates only the session used by that request.
- An inactive organization is rejected even if its session or patient grant would otherwise be valid.

Example bearer request:

```http
Authorization: Bearer <session-token>
Content-Type: application/json
```

Example cookie-authenticated write:

```http
Cookie: meditech_session=<session-cookie>; meditech_csrf=<csrf-cookie>
X-CSRF-Token: <csrf-cookie>
Content-Type: application/json
```

JSON request and response bodies use UTF-8. UUIDs are strings. Timestamps are ISO 8601 with a timezone. Collection limits are bounded by each endpoint. Unknown or unauthorized patient resources generally return `404` to reduce patient enumeration.

## Roles and access rules

| Actor | Allowed access |
|---|---|
| Patient | Their own profile, history, files, summaries, permissions, and chatbot conversations. Patients cannot edit official medical records. |
| Organization | Its own organization operations. For patient data, it needs an active patient grant and an active organization. `read` permits viewing; `write` permits create/update/delete only on records owned by that organization. |
| Administrator | Organization management and audit-event listing. Admin access does not provide a general medical-record browsing API. |

Organizations can read all active records and summaries for a patient they are authorized to access, including records created by other organizations. Organizations have no chatbot routes.

## Authentication and administration

| Method and route | Auth | Description and body | Success |
|---|---|---|---|
| `GET /health` | None | Checks the API and PostgreSQL connection. | `200 {"status":"ok","database":"connected"}`; `503` if PostgreSQL is unavailable. |
| `POST /auth/admin/bootstrap` | None; development only | One-time initial admin creation. Header `X-Bootstrap-Token`; body `{ "username", "password" }`. Requires configured `ADMIN_BOOTSTRAP_TOKEN`. | `201 {"id","username"}`. In deployed environments use `python -m app.bootstrap_admin` from a trusted shell. |
| `POST /auth/admin/login` | None | Body `{ "username", "password" }`. | `200` with bearer token and admin subject fields. |
| `POST /auth/organizations/login` | None | Body `{ "username", "password" }`. Rejects inactive organizations. | `200` with organization subject fields; session and CSRF cookies are set. |
| `POST /auth/patients/register` | None | Body `{ "national_id", "username", "password", "full_name?" }`. Creates a patient or claims an unclaimed temporary identity. | `201` with patient bearer token. Duplicate/claimed identity or username: `409`. |
| `POST /auth/patients/login` | None | Body `{ "username", "password" }`. National ID is not a login name. | `200` with patient bearer token. |
| `GET /auth/me` | Any valid session | Returns the current subject type and ID. | `200 {"subject_type","subject_id"}`. |
| `POST /auth/logout` | Any valid session | Revokes only the current session. Cookie requests require CSRF header. | `200 {"status":"logged_out"}`. |
| `POST /admin/organizations` | Admin | Body `{ "name", "type", "username", "password" }`. Type is `hospital`, `clinic`, or `laboratory_center`; new organization password must be at least 12 characters. | `201` with organization ID, name, type, username, and active state. |
| `GET /admin/organizations?limit=50` | Admin | Lists organizations; `limit` is 1–100. | `200` array of organization summaries. |
| `PATCH /admin/organizations/{org_id}` | Admin | Body may contain `name` and/or `is_active`. Deactivation blocks access and revokes active sessions. | `200` updated organization summary. |
| `PATCH /admin/organizations/{org_id}/credentials` | Admin | Body `{ "username", "password" }`. Resets shared organization credentials and revokes its active sessions. | `200 {"status":"updated"}`. |
| `GET /admin/audit-events?limit=100&offset=0&patient_id=&organization_id=` | Admin | Lists audit events, optionally filtered by patient and/or organization. `limit` is 1–200. | `200` array with actor, action, resource, metadata, and timestamp. |

Usernames are trimmed and case-folded before storage and lookup. Invalid credentials return a generic `401` response.

## Organizations and patients

| Method and route | Auth | Description and body | Success |
|---|---|---|---|
| `GET /organizations?q=&limit=50` | None | Lists active organizations for patient selection. `limit` is 1–100. | `200` array with ID, name, and type. |
| `POST /organizations/patients/temporary` | Organization | Creates a temporary identity. Body `{ "national_id", "full_name?" }`. The creating organization receives provisional write access to enter records before claim. | `201` with patient ID and `account_status:"temporary"`. Existing identity: `409`. |
| `GET /organizations/patients/search?national_id=...` | Organization | Looks up a patient only if this organization already has active access. | `200 {"found":false}` if absent or not authorized; otherwise `found`, patient ID, and optional name. |
| `GET /patients/me` | Patient | Returns profile fields and `account_status`. National ID is not returned. | `200` patient profile. |
| `PATCH /patients/me` | Patient | Updates contact profile only. Body may contain `full_name`, `phone`, valid `email`, and `address`. | `200 {"status":"updated"}`. |

On claim, the patient supplies the same national ID plus their own username and password. Claiming is transactional and revokes the creating organization’s provisional grant; the patient must then explicitly authorize any organization that needs further access.

## Organization access requests and patient grants

Permission values are `read` and `write`. Grants remain active until changed or revoked. Reauthorization creates a new history row; it does not overwrite a revoked grant.

| Method and route | Auth | Description and body | Success |
|---|---|---|---|
| `POST /organizations/access-requests?national_id=...` | Organization | Submits a patient access request. The response intentionally does not disclose whether the national ID matched a patient. | `202 {"status":"submitted"}`. The patient sees matching requests in-app. |
| `GET /patients/me/access-requests` | Patient | Lists this patient’s organization requests and their status. | `200` array with request ID, organization, status, date, and selected level if approved. |
| `POST /patients/me/access-requests/{request_id}/decision` | Patient | Body `{ "decision":"approve", "level":"read" }` or `{ "decision":"reject" }`. Approval requires `read` or `write`. | `200` with request ID and new status. |
| `GET /patients/me/organizations` | Patient | Lists current and historical grant rows, including provisional/revoked grants and timestamps. | `200` grant history array. |
| `PUT /patients/me/organizations/{org_id}` | Patient | Creates a grant or changes the current level. Body `{ "level":"read" }` or `{ "level":"write" }`. | `200` with grant ID, level, and grant timestamp. |
| `DELETE /patients/me/organizations/{org_id}` | Patient | Revokes the active grant for this organization only. | `200` with revoked grant ID. |

Approving a request creates/updates an active grant transactionally. A direct patient grant also resolves a pending request for that same organization. Revoking access does not delete medical records or affect other organizations’ grants.

## Medical records and results

| Method and route | Auth | Description and body | Success |
|---|---|---|---|
| `POST /patients/{patient_id}/visits` | Organization with `write` | Creates an owned visit. Body `{ "occurred_at", "reason?", "notes?" }`. | `201` visit with ID, patient, source organization, and visit fields. |
| `POST /patients/{patient_id}/records` | Organization with `write` | Creates a diagnosis, medication, allergy, or condition. Body `{ "kind", "data" }`; supported `kind`: `diagnosis`, `medication`, `allergy`, `condition`. `data` fields correspond to that record’s model. Optional visit links must belong to the same patient. | `201 {"id","kind","patient_id"}`. |
| `POST /patients/{patient_id}/results` | Organization with `write` | Creates a unified laboratory or scan result. Body fields: `result_type` (`laboratory` or `scan`), `result_kind` (`quantitative` or `narrative`), `test_name`, `reported_at`, optional `visit_id`, and quantitative fields (`measured_value`, `unit`, `reference_range`, `abnormality`) or `narrative`. | `201` result ID, type, kind, and test name. |
| `GET /patients/{patient_id}/history?limit=100` | Patient self or authorized organization | Returns active visits, diagnoses, medications, allergies, conditions, results, and AI summaries. `limit` is 1–200. | `200` object with arrays for each domain. |
| `GET /patients/{patient_id}/results?limit=100` | Patient self or authorized organization | Lists active lab and scan results. `limit` is 1–200. | `200` array with structured/narrative result fields and source organization. |
| `PATCH /records/{kind}/{record_id}` | Organization with `write` and record ownership | Updates mutable fields on an owned `visit`, `diagnosis`, `medication`, `allergy`, `condition`, or `result`. Immutable fields include ID, patient, organization, timestamps, and deletion marker. | `200 {"status":"updated"}`. |
| `DELETE /records/{kind}/{record_id}` | Organization with `write` and record ownership | Soft-deletes an owned record. Other organizations’ records cannot be changed or deleted. | `200 {"status":"deleted"}`. |

Medical-record creation, updates, and deletions are audited. Patient requests to edit official findings are not exposed.

Examples for `POST /patients/{patient_id}/records`:

```json
{"kind":"diagnosis","data":{"description":"Synthetic diagnosis","status":"active"}}
```

```json
{"kind":"medication","data":{"name":"Synthetic medication","dose":"10 mg","frequency":"once daily"}}
```

```json
{"kind":"allergy","data":{"substance":"Synthetic substance","reaction":"rash","severity":"mild"}}
```

```json
{"kind":"condition","data":{"name":"Synthetic condition","status":"active"}}
```

For quantitative results, set `result_kind` to `quantitative` and provide `measured_value`; for narrative results, set `result_kind` to `narrative` and provide `narrative`. The two forms share the same results route and table.

## Medical files

Supported files are PDF, JPEG, and PNG, up to 100 MiB. DICOM is unsupported. File objects are private in R2; PostgreSQL stores metadata and opaque object keys. Uploads/downloads go through the backend.

| Method and route | Auth | Description and body | Success |
|---|---|---|---|
| `POST /patients/{patient_id}/files?result_id=...` | Organization with `write` | Multipart form with `file`; optional `result_id` must belong to that patient and be owned by the organization. | `201` metadata: file ID, filename, and size. Missing R2 config or storage failure: `503`; too large: `413`; invalid format/signature: `415`. |
| `GET /patients/{patient_id}/files?limit=100` | Patient self or authorized organization | Lists metadata; no object URL is returned. `limit` is 1–200. | `200` metadata array. |
| `GET /files/{file_id}/download` | Patient owner or authorized organization | Rechecks access and streams the object with private/no-store headers. | Binary response with content type and attachment filename. |
| `DELETE /files/{file_id}` | Owning organization with `write` | Soft-deletes file metadata; the R2 object remains stored. | `200 {"status":"deleted"}`. |

## AI summaries and chatbot

The default AI adapter is a development mock and labels output with `[MOCK ...]`. No external provider is configured by default. Inputs are de-identified before the adapter receives them; de-identification is best-effort and not a guarantee of anonymity.

| Method and route | Auth | Description and body | Success |
|---|---|---|---|
| `POST /patients/{patient_id}/results/{result_id}/summary` | Patient self or organization with `write` | Generates a summary from the result’s text fields. | `201` summary ID, provider/model, summary text, and `non_authoritative:true`. |
| `POST /patients/{patient_id}/files/{file_id}/summary` | Patient self or organization with `write` | Retrieves and locally extracts embedded PDF text, de-identifies it, and requests a summary. Image OCR is not configured. | `201` summary ID and source file ID; no extractable text: `422`; R2 unavailable: `503`. |
| `POST /patients/me/ai/conversations` | Patient | Creates a private chatbot conversation. | `201` conversation ID and creation date. |
| `GET /patients/me/ai/conversations` | Patient | Lists the patient’s conversations. | `200` conversation array. |
| `GET /patients/me/ai/conversations/{conversation_id}/messages` | Owning patient | Lists messages in that patient’s conversation. | `200` message array. |
| `POST /patients/me/ai/conversations/{conversation_id}/messages` | Owning patient | Body `{ "content":"..." }`, 1–12,000 characters. Uses a bounded set of the patient’s structured records as de-identified context. | `200` user and assistant message objects. |

Chatbot conversations/messages are isolated to patient routes and never exposed to organizations. AI output remains separate from official records and is not a diagnosis or prescription.

## Error responses

Errors use FastAPI’s JSON format, normally `{ "detail": "..." }`.

| Status | Meaning |
|---|---|
| `401` | Missing, invalid, expired, or revoked session; inactive organization session. |
| `403` | Wrong actor role or invalid cookie CSRF token. |
| `404` | Resource absent or not accessible to the caller. |
| `409` | Duplicate identity, username, or other conflicting state. |
| `413` | Upload exceeds the configured maximum (capped at 100 MiB). |
| `415` | Unsupported file type or signature/MIME mismatch. |
| `422` | Request validation or domain-field validation failed; PDF has no extractable text. |
| `503` | PostgreSQL, R2, or requested AI adapter is unavailable/unconfigured. |

## OpenAPI

Run the backend and open `http://127.0.0.1:8000/docs`. The generated OpenAPI JSON is at `/api/v1/openapi.json`. Authentication dependencies and request schemas are reflected there; workflow rules and organization ownership rules are described in this reference and enforced by the backend.
