# MediTech API integration guide

The frontend is ready to connect to the service through `src/api/client.ts`. The route registry is in `src/api/routes.ts`. This project contains the frontend brief and request builders, but no backend OpenAPI schema. Treat every request and response shape below as the frontend's current expectation until the backend team confirms it against the service contract.

## Configure the API base URL

The client uses `VITE_API_BASE_URL`, defaulting to `/api/v1`. Route definitions omit the `/api/v1` prefix. The shell connectivity label is `API not checked` until a request returns, `API reachable` after any HTTP response (including an authorization or validation error), and `API unavailable` only after a network-level fetch failure. Set the variable to a full API root ending in `/api/v1` when the backend is on another origin:

```env
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

The Vite development server has no API proxy configured. For same-origin requests, provide a reverse proxy that forwards `/api/v1` to the service. For cross-origin requests, configure the service to allow the exact frontend origin with credentials enabled. Do not combine credentialed requests with `Access-Control-Allow-Origin: *`.

## Authentication, cookies, and CSRF

`apiRequest` sets `credentials: "include"` for every request. It sends a bearer token from the in-memory auth snapshot when one is available. Every `POST`, `PUT`, `PATCH`, and `DELETE` reads the `meditech_csrf` cookie and sends its decoded value as `X-CSRF-Token`. `FormData` uploads leave `Content-Type` unset so the browser can supply the multipart boundary.

The intended cookie contract is an HttpOnly `meditech_session` cookie and a readable `meditech_csrf` cookie. For a cross-site frontend, the backend will generally need `SameSite=None; Secure` cookies and CORS settings that allow credentials, `Content-Type`, `Authorization`, and `X-CSRF-Token`. Use HTTPS outside local development.

Organization and admin login requests are:

| Method and path | Current frontend request |
| --- | --- |
| `POST /auth/organizations/login` | JSON `{ email, password, organization_type, remember_me }` |
| `POST /auth/admin/login` | JSON `{ email, password, remember_me }` |
| `POST /auth/logout` | JSON `{}` |

Login parsing currently accepts a user-like object under `user`, `organization`, or `data`; a token under `access_token` or `token`; and permissions as either an array or a single string. Confirm the canonical response shape, role and organization fields, and cookie behavior with the backend team. Tokens are kept in memory and are not written to browser storage. Only non-secret session metadata is saved to `sessionStorage`. If admin authentication is bearer-only, confirm the intended reauthentication or refresh flow after a page reload; the frontend does not persist or refresh bearer tokens.

## Current endpoint map

All paths below are relative to the configured API base URL. Values in braces are URL-encoded by the route helpers.

| Workflow | Method and path | Current request contract |
| --- | --- | --- |
| Organization dashboard | `GET /organizations/dashboard` | Proposed frontend dependency, not specified in the original brief. Expected response: `{ recent_patients: [], metrics: { recent_patient_records, results_on_file, documents_on_file }, updated_at }`. Confirm or replace this contract with the backend team. |
| Search authorized patients | `GET /organizations/patients/search?national_id=...` | `national_id` query parameter |
| Request patient access | `POST /organizations/access-requests?national_id=...` | `national_id` query parameter; no body is sent |
| Create temporary patient | `POST /organizations/patients/temporary` | JSON `{ full_name, national_id, date_of_birth, sex }` |
| Load patient history | `GET /patients/{patient_id}/history` | No body |
| Load patient results | `GET /patients/{patient_id}/results` | No body |
| Load patient files | `GET /patients/{patient_id}/files` | No body |
| Create a visit | `POST /patients/{patient_id}/visits` | JSON `{ title, clinician, notes, visit_date }` |
| Create a clinical record | `POST /patients/{patient_id}/records` | JSON `{ kind, title, notes, dosage, allergy_reaction }`; `kind` is diagnosis, medication, allergy, or condition |
| Create a quantitative result | `POST /patients/{patient_id}/results` | JSON `{ result_type, result_kind: "quantitative", title, notes, measured_value, unit, reference_range, abnormality }` |
| Create a narrative result | `POST /patients/{patient_id}/results` | JSON `{ result_type, result_kind: "narrative", title, notes, narrative }` |
| Edit a record | `PATCH /records/{kind}/{record_id}` | JSON `{ title, notes, detail }` |
| Soft-delete a record | `DELETE /records/{kind}/{record_id}` | No body |
| Upload a file | `POST /patients/{patient_id}/files` | Multipart field `file`; optional `result_id` query parameter |
| Download a file | `GET /files/{file_id}/download` | Expects a successful non-JSON response body that the client can convert to a Blob |
| Summarize a result | `POST /patients/{patient_id}/results/{result_id}/summary` | No body |
| Summarize a file | `POST /patients/{patient_id}/files/{file_id}/summary` | No body |
| List organizations | `GET /admin/organizations` | No body |
| Create an organization | `POST /admin/organizations` | JSON `{ name, type, email }`; type is hospital, clinic, or laboratory_center |
| Change organization status | `PATCH /admin/organizations/{org_id}` | JSON `{ active: boolean }` |
| Reset organization credentials | `PATCH /admin/organizations/{org_id}/credentials` | JSON `{ reset: true }` |
| List/filter audit events | `GET /admin/audit-events` | Optional `event_type` and `date` query parameters |

The exact methods and shapes in this table describe what the current frontend sends. The organization dashboard row is a proposed dependency added by the UI and still needs an agreed backend contract. Audit category labels map to `access`, `clinical_record`, `administration`, and `file_access`; confirm these enum values. If the backend contract differs, update the route registry or feature mutation to match the OpenAPI schema, then update this guide.

## Session restoration and backend dependency

The frontend restores non-secret session metadata from `sessionStorage` after a reload; it does not currently revalidate that metadata against a current-session endpoint. Before production integration sign-off, agree on the backend session-validation endpoint and response shape, then wire bootstrap to validate the cookie-backed session and clear local metadata when the service reports an expired or unauthorized session. No current-session route is assumed to exist by this frontend. The login form sends `remember_me`; persistent-cookie/session behavior for both values must be implemented and confirmed by the backend.

## Response shapes currently consumed

The shared `itemsFrom` helper accepts a raw JSON array or an array nested under common envelope keys such as `items`, `results`, `data`, or `records`. Some features also look for domain-specific keys such as `patients`, `organizations`, `events`, `audit_events`, `visits`, `files`, and `lab_results`.

Temporary-patient creation currently reads the internal identifier from `patient_id` or `id`. It displays the entered `national_id` separately and does not substitute one for the other. The response or patient history should include a stable internal patient identifier and an explicit provisional state, such as `is_temporary`, `is_provisional`, `claimed: false`, or an equivalent status. The UI recognizes those current aliases. Prefer a canonical response schema and update the frontend to it rather than expanding aliases indefinitely.

Patient history is expected to expose patient details and visit/record collections. Patient results and files are expected to return arrays or the supported envelopes. Clinical records are considered editable only when the response clearly identifies ownership by the current organization, preferably with an explicit `owned_by_current_organization` boolean. The current UI also recognizes `current_org` or a matching organization name, but a server-provided boolean is less ambiguous.

Summary responses may return `summary`, `summary_text`, or `text`. The UI displays the summary as non-authoritative and preserves any mock marker in the returned text. Audit rows currently consume actor, action/event type, target/resource, time/created timestamp, and event type fields. Confirm canonical field names and nullability with the backend.

## Errors and file handling

The client extracts FastAPI-style `{ "detail": ... }` responses and maps common statuses, including 400, 401, 403, 404, 409, 413, 415, 422, and 503. A 401 dispatches an event that clears local authentication metadata and the React Query cache. Keep error responses JSON-compatible where possible.

The UI accepts PDF, JPEG, and PNG uploads up to 100 MiB. The backend remains responsible for authoritative content-type and size validation, authorization, malware scanning, and secure storage. If downloads need a server-provided filename, expose `Content-Disposition` to the frontend and update `downloadFile` to parse it.

## Integration checklist

Before sign-off, the frontend and backend teams should:

1. Compare every endpoint and request/response shape above with the service's OpenAPI schema. Record the canonical schemas and required fields.
2. Confirm the cookie names, login/logout lifecycle, CSRF bootstrap and rotation behavior, and whether each role uses cookies, bearer tokens, or both.
3. Verify credentialed CORS from the actual frontend origin. Test a read request and a mutating request, including the CSRF header and multipart upload.
4. Confirm access-request responses remain neutral regardless of whether a patient match exists.
5. Confirm temporary-patient creation deduplicates by National ID according to service policy and returns a distinct internal `patient_id` plus an explicit temporary/unclaimed state.
6. Confirm permission and record-ownership fields drive the UI's read/write controls and edit/delete actions.
7. Exercise file download, upload, both AI-summary routes, audit filters, and representative 401/403/413/415/422/503 errors against a non-production backend.
8. Run `pnpm typecheck` and `pnpm build` after contract changes.

Never add real patient data, credentials, tokens, or production secrets to `.env.example`, source control, screenshots, or demo fixtures. Demo records are synthetic and demo actions are not persisted.
