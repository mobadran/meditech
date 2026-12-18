# MediTech

MediTech is a monorepo with four components: a Node.js backend, a React/TypeScript organization & admin web workspace, a Flutter patient mobile app, and a standalone Python terminal menu CLI client.

```text
MediTech/
├── backend/   # Node.js (Express), PostgreSQL, SQL migrations, R2 storage, AI adapters, tests, API docs
├── web/       # React + TypeScript + Vite clinical workspace for organizations and admins
├── mobile/    # Flutter mobile app (Android) for patients
└── cli/       # Python terminal menu client (the only Python code in the repository)
```

## Requirements

- **Backend**: Node.js 20+ and `npm`, Docker Desktop with Docker Compose (PostgreSQL 17), Cloudflare R2 credentials (optional for file workflows), and Groq or Hugging Face API credentials (for live AI).
- **Web**: Node.js and `pnpm`.
- **Mobile**: Flutter SDK (Dart `^3.14.0`) and Android toolchain for Android builds.
- **CLI**: Python 3.10+ (standard library only — zero external packages).

## Backend (`backend/`)

Run these commands from `backend/`:

1. Copy `.env.example` to `.env`; replace the local bootstrap token, session pepper, and AI/R2 keys as needed. Do not commit `.env`.
2. Start PostgreSQL: `docker compose up -d postgres`
3. Install dependencies: `npm install`
4. Apply schema: `npm run migrate`
5. Start API: `npm run dev` (or `npm start` for production)
6. Verify API health at `http://127.0.0.1:8000/health` (OpenAPI metadata at `http://127.0.0.1:8000/api/v1/openapi.json`).
7. Run tests: `npm test`.

For PostgreSQL-backed integration tests, create an isolated database once with `docker compose exec postgres createdb -U meditech meditech_test`, then set `TEST_DATABASE_URL=postgresql://meditech:meditech_local@localhost:5432/meditech_test` in the test shell and run `npm test`. The integration test refuses to reset a database whose name does not contain `test`.

For a local development database, set `ADMIN_BOOTSTRAP_TOKEN` and call `POST /api/v1/auth/admin/bootstrap` with `X-Bootstrap-Token` and an initial username/password. Bootstrap is one-time. For a deployed environment, run `npm run bootstrap-admin` from `backend/` in a trusted shell after migrations; it prompts for the first administrator credential. Do not expose the development bootstrap route or token in production.

### Integrations & defaults

- **AI providers**: Supports `groq` (default, configured via `GROQ_API_KEY` and `GROQ_MODEL`, defaulting to `openai/gpt-oss-20b`), `huggingface` (`HF_TOKEN` and `HF_MODEL`, defaulting to `openai/gpt-oss-20b`), and `mock` (available only in `development` and `test` environments; labels responses `[MOCK ...]`).
- **Storage**: R2 is intentionally unavailable when configuration is absent: file upload/download return `503` rather than using public storage or claiming success.
- **Document text**: Embedded PDF text is extracted locally for report summaries via `unpdf`; image OCR is not configured. Development data must be synthetic.

## Web client (`web/`)

The web client (`meditech-clinical-workspace`) is a React 18, TypeScript, Vite, and Tailwind CSS application for organization and administrator workflows: sign-in (including a synthetic **Demo preview** mode), admin organization management, organization dashboard, patient search, patient charts (visits, diagnoses, medications, allergies, conditions, lab results, files, and summaries), and audit review.

Run these commands from `web/`:

1. Install dependencies: `pnpm install --frozen-lockfile`
2. Copy `.env.example` to `.env.local` (set `VITE_API_BASE_URL=http://localhost:8000/api/v1` when running against a local backend on port 8000, and configure backend `CORS_ORIGINS` / `COOKIE_SECURE`).
3. Start dev server: `pnpm dev` (serves at `http://localhost:3000`).
4. Run checks: `pnpm typecheck` and `pnpm build`.

See [`web/README.md`](web/README.md) and [`web/docs/API_INTEGRATION.md`](web/docs/API_INTEGRATION.md) for frontend setup and API integration details.

## Mobile client (`mobile/`)

The mobile client is a Flutter application for patients, featuring onboarding, patient registration/claim and sign-in, light/dark theme support, medical history viewing, file downloads, and AI chat.

Run these commands from `mobile/`:

1. Install dependencies: `flutter pub get`
2. Run the app (defaults to `https://meditech-xnsy.onrender.com/api/v1`, override with `--dart-define=API_BASE_URL=...` for local development):
   ```sh
   flutter run --dart-define=API_BASE_URL=http://10.0.2.2:8000/api/v1
   ```
3. Run tests: `flutter test`

## Python terminal menu client (`cli/`)

The `cli/` component is the **only Python code** in the repository. It is a simple console menu client written strictly with Python fundamentals (variables, dictionaries, lists, `while`/`for` loops, `if/elif/else`, functions, `try/except`, file I/O, and standard-library `urllib` + `json`).

Run from the repository root:

```sh
python cli/meditech_cli.py
```

Set `MEDITECH_API_URL` (or use menu option `5`) to point at a different backend URL. See [`cli/README.md`](cli/README.md) for full details.

## Architecture decisions

- Modular monolith in Node.js (Express + `pg`); PostgreSQL is accessed only by the API.
- Argon2id password hashing and opaque random session tokens with HMAC-SHA256 token digests in PostgreSQL, seven-day expiry, and per-session revocation.
- Organization permission grants use immutable grant IDs and history; a PostgreSQL partial unique index permits only one active grant per patient/organization pair.
- The organization that creates a temporary patient identity has provisional write access before claim; the claim transaction revokes it, after which the organization needs the patient's explicit grant.
- Medical records use soft deletion and retain their originating organization.
- Organizations can read cross-organization records with patient authorization, but can update/delete only their own records.
- R2 objects are private; object keys are opaque and downloads pass through the backend after authorization.
- AI de-identification is deterministic best-effort redaction; it is not an anonymity guarantee. Review external provider privacy terms before use with any real data.

## API areas

Authentication/session, administrator organization management, patient registration and temporary identity claiming, patient profile, organization dashboard (`GET /api/v1/organizations/dashboard`), organization access requests and grants, patient history (including patient metadata, summaries, and organization name mappings), medical records and results, files, report summaries, patient-only multi-turn chatbot, and health check. All API routes use `/api/v1`; chatbot endpoints are patient-only.

See [the API reference](backend/docs/api.md) for endpoint details, authentication transport, request shapes, and authorization rules.

## Current implementation limits

This implementation does not include OCR for images/scanned PDFs, asynchronous background processing, or large-scale audit export. The chatbot retrieves a bounded set of the patient's structured records and up to 20 prior conversation messages, using the configured AI adapter (`groq`, `huggingface`, or `mock` in dev/test). PDF text extraction runs locally; scanned PDFs with no embedded text and image files require an OCR adapter. No real clinical data should be sent to any external provider until an adapter and its privacy terms are reviewed.
