# MediTech backend decisions

## Components

FastAPI modular monolith; SQLAlchemy 2.x and PostgreSQL; Alembic migrations; private Cloudflare R2 via S3 API; provider interface for AI tasks. Future web and mobile clients use the same REST API and never connect directly to database, R2, or an AI provider.

## Identity and authorization

National ID is unique in the patients table and is not a login name. A temporary patient account has no username/password; the creating organization receives a provisional write grant so it can enter the requested pre-claim records. Registration locks and claims the existing patient identity in a transaction and revokes every provisional grant; organizations then require explicit patient authorization. Session credentials are random opaque values, stored as HMAC digests, expire after seven days, and revoke independently.

Patient-to-organization authorization is represented as a history of grant rows. Revocation sets `revoked_at`; reauthorization creates a new row. A partial unique index guarantees no more than one active grant per pair. Every organization request additionally checks organization activation.

## Records, deletion, and audit

Medical rows retain their source organization. All active authorized organizations can read; only the owner organization can update or soft-delete. Soft deletion was selected to preserve auditability. `audit_events` records actor, action, patient/organization context, and target without copying medical payloads.

## File storage and AI privacy

R2 objects are private and uploaded/retrieved through the backend. PostgreSQL stores keys and metadata. The implementation rejects mismatched extension, MIME type, and file signature. Embedded PDF text is extracted locally behind a document-text interface; image/scanned-PDF OCR is not configured. AI inputs pass through deterministic redaction for supplied direct identifiers, common labeled identifiers, national-ID patterns, email, and phone patterns. Free text or embedded image identifiers may remain; this is risk reduction, not guaranteed anonymization. No real patient data should be sent to an external provider.

## Configuration

All secrets are environment-supplied. Missing R2 configuration causes file operations to fail explicitly. Default AI provider is the clearly labeled mock adapter. Bootstrap admin creation is one-time and restricted to development with a configured token.

