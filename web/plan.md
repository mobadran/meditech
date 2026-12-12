# MediTech Clinical Workspace — Implementation Plan

## Product and delivery scope

Build a responsive React/TypeScript frontend for MediTech’s FastAPI + PostgreSQL service at `/api/v1`. It includes organization (hospital, clinic, laboratory) and admin login; guarded routes; organization patient lookup, access requests and temporary patients; a patient chart for clinical history, results, files and AI summaries; write-authorized record creation/edit/soft-delete; and an admin organization/audit workspace. This repository is the frontend only; it does not create or replace the FastAPI backend.

No backend origin or OpenAPI document was supplied beyond the path `/api/v1/openapi.json`. The typed API client will use `VITE_API_BASE_URL` when configured and otherwise same-origin `/api/v1`. Request/response transformations will be isolated in the API layer so that details absent from the brief can be reconciled with the actual OpenAPI schema without spreading assumptions through components. A clearly labeled, in-memory demo preview will allow exploration when the API is unavailable; demo actions are never described as persisted clinical records.

## Implementation approach

Use Vite, React and TypeScript, with Tailwind CSS and shadcn/ui-compatible accessible primitives. Use React Router for login, organization, patient, and admin routes; TanStack Query for API state, loading/error/empty handling and cache invalidation; React Hook Form and Zod for validated forms. Keep authentication integration in a session provider and HTTP behavior in a single API client. Organization login posts to `/auth/organizations/login`; admin login posts to `/auth/admin/login`. Cookie-authenticated mutations include `credentials: "include"` and read the readable `meditech_csrf` cookie into `X-CSRF-Token`. Admin bearer tokens, if returned, are held in memory; session cookies remain backend-owned. The browser may retain non-secret identity/permission metadata in session storage to restore route context after reload, but never stores the session cookie or bearer token; each API request remains server-authorized and a 401 clears local session metadata and query state. Logout calls `/auth/logout` and clears auth and query state. 401/403 responses clear or guard session state as appropriate.

Organization routes cover national-ID search, access requests, temporary-patient creation, and patient charts. Temporary patient creation requires the patient’s National ID. Display that person ID separately from the unique backend-generated internal `patient_id` and mark the chart provisional/unclaimed; neither name nor date of birth is used as the identifier. Patient history/results/files are queried through their specified endpoints. Tabbed chart sections cover Visits, Diagnoses, Medications, Allergies, Conditions, Lab & Scan Results (quantitative fields `measured_value`, `unit`, `reference_range`, `abnormality`; narrative field `narrative`), Files, and AI Summaries. Write controls render only when the current organization has `write` permission. Edit and soft-delete render only for records owned by the current organization, with a confirmation step for deletion. File handling accepts PDF/JPEG/PNG up to 100 MiB, with an optional result association passed as the `result_id` query parameter. AI result and file summaries visibly carry `non_authoritative` warnings and any `[MOCK ...]` tag.

Admin routes provide organization creation (`hospital | clinic | laboratory_center`), listing and active-state toggles, credential resets, and filterable audit events. FastAPI `{detail: ...}` errors are normalized in one place, with distinct handling for 400/401/403/404/409/413/415/422/503. Do not reveal whether a national ID matched after an access request.

Because only part of the wire schema is described in the brief, endpoint names and explicitly specified query/payload fields are treated as contract. Remaining response and form shapes stay inside typed adapters; no invented field is relied upon outside those adapters. Keep the organization/admin modes and patient chart resilient to unavailable API data with clear loading, retry, empty and error states. Live workspace recents and summary counts depend on a proposed `GET /organizations/dashboard` contract that must be confirmed with the backend team. Any service-derived status must distinguish configured paths from observed API responses; demo fixtures remain isolated from live records. Visible controls must have an action or be presented as non-interactive copy.

## Project structure

- `src/app/`: router, application shell, route guards and session provider.
- `src/api/`: API client, CSRF/cookie helpers, typed endpoint functions, error normalization, API data adapters, and demo fixtures/provider.
- `src/components/`: shared UI primitives, navigation, data display, alerts, dialogs, empty/loading states, and form controls.
- `src/features/auth/`: organization/admin login and logout.
- `src/features/organization/`: patient search, access request, temporary-patient flow, organization dashboard.
- `src/features/patients/`: chart overview, tabs, visits, clinical records, lab/scan results, files and AI summaries.
- `src/features/admin/`: organization management, credential reset and audit events.
- `src/styles/`: Tailwind entry and global visual tokens.
- `public/manus-routes.json`: route manifest kept in sync with React Router.
- Root configuration: Vite, TypeScript, Tailwind, package-manager/lifecycle policy, and app metadata.

## Visual design

Three candidate styles (tail probabilities, each below 0.10): **clinical instrument panel (0.08)**, **quiet editorial care journal (0.06)**, and **precision laboratory console (0.04)**. Choose **clinical instrument panel**, matching the supplied color and clinical-usability requirements.

- **Design movement:** Contemporary clinical software with the restraint of a well-calibrated medical instrument.
- **Core principles:** Scanability before decoration; clear separation of official records and AI-generated content; visible permission/ownership states; consistent and recoverable interactions.
- **Color philosophy:** Cloud `#F4F7FC` provides a soft, low-glare canvas; white `#FFFFFF` cards and `#DCE4F2` borders create crisp structure; Midnight Navy `#0B1B3F` anchors high-trust information; Royal Blue `#2563EB` signals action; Aqua Pulse `#22D3C5` marks active focus and navigation. Health Green `#10B981` and Alert Red `#EF4444` retain clear semantic meaning. Indigo `#4F46E5`, Violet `#7C3AED`, and the aqua-blue-violet gradient are restricted to AI features and explicitly non-authoritative AI badges.
- **Layout paradigm:** A persistent compact left navigation rail with a broad clinical work surface, contextual patient header and horizontal chart tabs; forms appear in focused dialogs/drawers beside their originating context.
- **Signature elements:** An abstract pulse/plus monogram; aqua active-tab underline; gradient-framed AI summary treatment with a non-authoritative label.
- **Interaction philosophy:** Make permissions, data provenance and next actions explicit. Avoid surprising page changes; confirm soft deletion; keep lookup and request confirmations privacy-neutral.
- **Animation:** Brief, low-amplitude transitions for navigation, tab changes, dialogs and loading placeholders; honor reduced-motion preference and avoid animation that delays clinical work.
- **Typography system:** Inter for interface text and headings with a system sans fallback; tabular numerals for measurements; restrained weight and size contrast rather than oversized marketing typography.
- **Brand essence:** A clear, connected clinical workspace for care organizations managing patient history across visits; dependable, precise, calm.
- **Brand voice:** Direct, neutral and clinically respectful. Example lines: “Search authorized patient records.” “Your access request has been received.”
- **Wordmark & logo:** Custom geometric medical cross formed from four compact rounded bars, with an aqua pulse notch; paired with a distinct MediTech wordmark treatment, not a default-logo asset.
- **Signature brand color:** Aqua Pulse `#22D3C5`.

## Development and delivery workflow

After approval, create the outcome-based `TODO.md`, configure TypeScript diagnostics, scaffold the empty flexible project, install the pinned dependencies with reviewed package lifecycle policy, and implement the app by feature. Add the route manifest before first dev-server start. Register the Vite development command through the managed runtime, verify service readiness and route-manifest JSON, resolve available diagnostics and run the project build. Compare implementation against the brief with a read-only validation pass, fix confirmed gaps, and save the completed change as a checkpoint. Publication is not included unless separately requested.