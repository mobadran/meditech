# MediTech implementation outcomes

## 1. Organization and admin authentication with guarded sessions
- Provide a login page for Hospital/Clinic/Lab organizations and an Admin login option.
- Route guards redirect unauthenticated users to login and handle 401/403 errors cleanly.
- Organization login uses `POST /api/v1/auth/organizations/login` with HttpOnly `meditech_session` and readable `meditech_csrf` cookies.
- Admin login uses `POST /api/v1/auth/admin/login` and supports bearer token and session cookies.
- Every cookie-authenticated POST, PUT, PATCH, and DELETE request includes `credentials: "include"` and sends the `meditech_csrf` value in `X-CSRF-Token`.
- Restore only non-secret identity/permission metadata after reload; never store the HttpOnly session cookie or bearer token in browser storage. Revalidate through backend API calls; a 401 clears local auth/query state.
- Logout calls `POST /api/v1/auth/logout` and clears local auth/query state.

## 2. Organization patient lookup, access request and temporary identity
- Search authorized patients by national ID via `GET /api/v1/organizations/patients/search?national_id=...`.
- Provide an Access Request form via `POST /api/v1/organizations/access-requests?national_id=...` with neutral confirmation messaging that does not disclose whether the national ID matched.
- Provide a Create Temporary Patient modal/drawer via `POST /api/v1/organizations/patients/temporary` for provisional entries before patient claim. Require the patient’s `national_id` in the creation form and send it with the temporary-patient request. Display the supplied National ID separately from the backend-returned internal `patient_id`, plus an explicit `TEMP · UNCLAIMED` marker; do not use patient name or date of birth as the identifier. If the backend does not return a unique ID, tell the user it is unavailable rather than inventing a production ID.

## 3. Patient chart and clinical records workspace
- Load full history via `GET /api/v1/patients/{patient_id}/history` and results via `GET /api/v1/patients/{patient_id}/results`.
- Organize chart tabs/sections for Visits, Diagnoses, Medications, Allergies, Conditions, Lab & Scan Results, Files, and AI Summaries.
- Lab & Scan Results support quantitative fields `measured_value`, `unit`, `reference_range`, and `abnormality`; narrative results support `narrative`.
- When the organization has `write` permission, provide forms/modals to create visits (`POST .../visits`), clinical records (`POST .../records` with kind `diagnosis | medication | allergy | condition`), and lab/scan results (`POST .../results` with `result_type: laboratory | scan` and `result_kind: quantitative | narrative`).
- Show edit (`PATCH /records/{kind}/{record_id}`) and soft-delete with confirmation (`DELETE /records/{kind}/{record_id}`) only on records owned by the current organization.

## 4. Medical files and AI summaries
- List files via `GET /api/v1/patients/{patient_id}/files`.
- Upload PDF/JPEG/PNG up to 100 MiB via multipart `POST /api/v1/patients/{patient_id}/files?result_id=...`; provide an optional result association.
- Download via `GET /api/v1/files/{file_id}/download`.
- Trigger result summaries via `POST /patients/{patient_id}/results/{result_id}/summary` and PDF file summaries via `POST /patients/{patient_id}/files/{file_id}/summary`.
- Clearly display `non_authoritative` warnings and `[MOCK ...]` tags when present.

## 5. Admin organization management and audit events
- Create organizations via `POST /admin/organizations` with type `hospital | clinic | laboratory_center`.
- List/toggle active status via `PATCH /admin/organizations/{org_id}`.
- Reset credentials via `PATCH /admin/organizations/{org_id}/credentials`.
- View/filter audit events via `GET /admin/audit-events`.

## 6. Clinical visual system, feedback and error handling
- Use Cloud `#F4F7FC` background, white `#FFFFFF` cards, `#DCE4F2` borders, Midnight Navy `#0B1B3F`, Royal Blue `#2563EB`, Aqua Pulse `#22D3C5`, Indigo `#4F46E5`, Violet `#7C3AED`, Health Green `#10B981`, and Alert Red `#EF4444` according to the supplied design roles; reserve the signature gradient for AI summary triggers/cards and non-authoritative AI badges.
- Parse FastAPI `{ "detail": ... }` errors cleanly across 400/401/403/404/409/413/415/422/503 responses.
- Include clear loading skeletons, empty states, and confirmation dialogs for destructive/soft-delete actions.
- Patient access requests must never reveal whether the national ID matched; clinical AI outputs must be labeled non-authoritative and preserve mock tags.

## 7. Frontend integration and managed preview
- Implement the frontend in React, TypeScript and Vite, with Tailwind CSS and shadcn/ui-compatible components, React Router, TanStack Query, React Hook Form and Zod.
- Use same-origin `/api/v1` by default with configurable `VITE_API_BASE_URL`; make any demo preview clearly explicit and do not represent its local changes as persisted backend data.
- Keep the `/manus-routes.json` page-route manifest synchronized with the app routes and serve the Vite application through the managed preview.

## 8. API integration handoff for the rest of the team
- Keep endpoint path construction in `src/api/routes.ts` so backend path changes have one frontend edit point.
- Provide a checked-in `.env.example` with the API base URL and onboarding instructions for local development, demo mode, typecheck, and production build.
- Document implemented endpoint paths, current request payloads, response normalization, cookie/CSRF behavior, CORS requirements, and contract questions in `docs/API_INTEGRATION.md`.
- Label request and response shapes inferred from the brief as provisional; confirm them against the backend OpenAPI schema before integration sign-off.


## 9. Live data and functional controls across the workspace
- In live mode, derive patient identity and clinical status only from API responses; never substitute demo patients, a fixed date, inferred authorization, a fabricated organization ID, or an unreported normal result. Show an explicit unavailable value when the service omits a field.
- Load organization recent patients and overview metrics from an agreed dashboard response; do not display hard-coded live counts or freshness.
- Show API reachability only after an HTTP response, distinguish it from configured API path and authenticated session, and use a dynamic year/date where displayed.
- Every visible action control must navigate, focus a relevant input, open an explanatory/confirmation dialog, filter/query data, copy a value, or perform a mutation. Do not leave decorative buttons that look interactive.
- Keep demo fixtures isolated to demo sessions and make local demo changes visibly update the current preview without claiming backend persistence.
- Map audit filters to backend enum values and only display service-backed coverage, status, and timestamps; retain clinical safety and privacy notices as fixed policy copy.
- Keep the sign-in persistence preference in form state and send it as `remember_me`; present password recovery as guidance until a reset endpoint is available.
