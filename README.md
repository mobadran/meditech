# MediTech

MediTech is organized as a monorepo. The current implementation is the Python backend; `web/` and `mobile/` are empty placeholders for future clients.

```text
MediTech/
├── backend/   # FastAPI, database, migrations, tests, API docs
├── web/       # Reserved for the future organization web client
└── mobile/    # Reserved for the future patient mobile client
```

## Requirements

- Python 3.13
- `uv`
- Docker Desktop with Docker Compose
- PostgreSQL 17 for local development (provided by Compose)
- Cloudflare R2 credentials for file upload/download workflows

## Local development

Run these commands from `backend/`:

1. Copy `.env.example` to `.env`; replace the local bootstrap token and session pepper. Do not commit `.env`.
2. Start PostgreSQL: `docker compose up -d postgres`
3. Install dependencies: `uv sync --all-groups` (this also creates `uv.lock` if it is not present).
4. Apply schema: `uv run alembic upgrade head`
5. Start API: `uv run uvicorn app.main:app --reload`
6. Open `http://127.0.0.1:8000/docs` for the generated OpenAPI documentation.
7. Run checks: `uv run pytest` and `uv run ruff check .`.

For PostgreSQL-backed integration tests, create an isolated database once with `docker compose exec postgres createdb -U meditech meditech_test`, then set `TEST_DATABASE_URL=postgresql+psycopg://meditech:meditech_local@localhost:5432/meditech_test` in the test shell. The integration fixture refuses to reset a database whose name does not contain `test`.

For a local development database, set `ADMIN_BOOTSTRAP_TOKEN` and call `POST /api/v1/auth/admin/bootstrap` with `X-Bootstrap-Token` and an initial username/password. Bootstrap is one-time. For a deployed environment, run `uv run python -m app.bootstrap_admin` from `backend/` in a trusted shell after migrations; it prompts for the first administrator credential and never prints the password. Do not expose the development bootstrap route or token in production.

R2 is intentionally unavailable when configuration is absent: file upload/download return 503 rather than using public storage or claiming success. The `mock` AI adapter labels its responses `[MOCK ...]`; no external AI provider is called by default. Embedded PDF text is extracted locally for report summaries; image OCR is not configured. Development data must be synthetic.

## Architecture decisions

- Modular monolith; PostgreSQL is accessed only by the API.
- Opaque random session tokens, with HMAC-SHA256 token digests in PostgreSQL, seven-day expiry, and per-session revocation.
- Organization permission grants use immutable grant IDs and history; a PostgreSQL partial unique index permits only one active grant per patient/organization pair.
- The organization that creates a temporary patient identity has provisional write access before claim; the claim transaction revokes it, after which the organization needs the patient's explicit grant.
- Medical records use soft deletion and retain their originating organization.
- Organizations can read cross-organization records with patient authorization, but can update/delete only their own records.
- R2 objects are private; object keys are opaque and downloads pass through the backend after authorization.
- AI de-identification is deterministic best-effort redaction; it is not an anonymity guarantee. An external provider adapter must be implemented and reviewed before use with any real data.

## API areas

Authentication/session, administrator organization management, patient registration and temporary identity claiming, patient profile, organization access requests and grants, medical records and results, files, report summaries, patient-only chatbot, and health check. All API routes use `/api/v1`; chatbot endpoints are patient-only.

See [the API reference](backend/docs/api.md) for endpoint details, authentication transport, request shapes, and authorization rules.

## Current implementation limits

This initial implementation does not include provider-specific external AI adapters, OCR for images/scanned PDFs, asynchronous background processing, or large-scale audit export. The chatbot retrieves a bounded set of the patient's structured records and uses the mock adapter unless a future provider adapter is added. PDF text extraction runs locally; scanned PDFs with no embedded text and image files require an OCR adapter. No real clinical data should be sent to any external provider until an adapter and its privacy terms are reviewed.

