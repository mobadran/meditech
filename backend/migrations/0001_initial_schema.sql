-- Initial MediTech PostgreSQL schema (equivalent to 0001_initial_schema)

DO $$ BEGIN
    CREATE TYPE org_type AS ENUM ('hospital', 'clinic', 'laboratory_center');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE account_type AS ENUM ('patient', 'organization', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE permission_level AS ENUM ('read', 'write');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE request_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    type org_type NOT NULL,
    username VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_organizations_username ON organizations (username);

CREATE TABLE IF NOT EXISTS patients (
    id UUID PRIMARY KEY,
    national_id VARCHAR(64) NOT NULL UNIQUE,
    full_name VARCHAR(200),
    phone VARCHAR(40),
    email VARCHAR(254),
    address VARCHAR(400),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_patients_national_id ON patients (national_id);

CREATE TABLE IF NOT EXISTS patient_accounts (
    patient_id UUID PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
    username VARCHAR(100) UNIQUE,
    password_hash VARCHAR(255),
    claimed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_patient_accounts_username ON patient_accounts (username);

CREATE TABLE IF NOT EXISTS admin_accounts (
    id UUID PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS sessions (
    id UUID PRIMARY KEY,
    subject_type account_type NOT NULL,
    subject_id UUID NOT NULL,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_sessions_subject_id ON sessions (subject_id);
CREATE INDEX IF NOT EXISTS ix_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS access_requests (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    status request_status NOT NULL DEFAULT 'pending',
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    permission_level permission_level
);
CREATE INDEX IF NOT EXISTS ix_access_requests_patient_id ON access_requests (patient_id);
CREATE INDEX IF NOT EXISTS ix_access_requests_organization_id ON access_requests (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pending_patient_org_request
    ON access_requests (patient_id, organization_id)
    WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS organization_access (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    level permission_level NOT NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    changed_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    is_provisional BOOLEAN NOT NULL DEFAULT false,
    source_request_id UUID REFERENCES access_requests(id)
);
CREATE INDEX IF NOT EXISTS ix_organization_access_patient_id ON organization_access (patient_id);
CREATE INDEX IF NOT EXISTS ix_organization_access_organization_id ON organization_access (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_patient_org_access
    ON organization_access (patient_id, organization_id)
    WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS visits (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    occurred_at TIMESTAMPTZ NOT NULL,
    reason VARCHAR(500),
    notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_visits_patient_id ON visits (patient_id);
CREATE INDEX IF NOT EXISTS ix_visits_organization_id ON visits (organization_id);

CREATE TABLE IF NOT EXISTS diagnoses (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    visit_id UUID REFERENCES visits(id),
    code_system VARCHAR(40),
    code VARCHAR(80),
    description VARCHAR(500) NOT NULL,
    diagnosed_at TIMESTAMPTZ,
    status VARCHAR(40) NOT NULL DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS ix_diagnoses_patient_id ON diagnoses (patient_id);
CREATE INDEX IF NOT EXISTS ix_diagnoses_organization_id ON diagnoses (organization_id);

CREATE TABLE IF NOT EXISTS medications (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    visit_id UUID REFERENCES visits(id),
    name VARCHAR(200) NOT NULL,
    dose VARCHAR(100),
    route VARCHAR(100),
    frequency VARCHAR(200),
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    status VARCHAR(40) NOT NULL DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS ix_medications_patient_id ON medications (patient_id);
CREATE INDEX IF NOT EXISTS ix_medications_organization_id ON medications (organization_id);

CREATE TABLE IF NOT EXISTS patient_allergies (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    substance VARCHAR(200) NOT NULL,
    reaction VARCHAR(500),
    severity VARCHAR(40),
    status VARCHAR(40) NOT NULL DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS ix_patient_allergies_patient_id ON patient_allergies (patient_id);
CREATE INDEX IF NOT EXISTS ix_patient_allergies_organization_id ON patient_allergies (organization_id);

CREATE TABLE IF NOT EXISTS patient_conditions (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    code_system VARCHAR(40),
    code VARCHAR(80),
    name VARCHAR(300) NOT NULL,
    onset_date TIMESTAMPTZ,
    status VARCHAR(40) NOT NULL DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS ix_patient_conditions_patient_id ON patient_conditions (patient_id);
CREATE INDEX IF NOT EXISTS ix_patient_conditions_organization_id ON patient_conditions (organization_id);

CREATE TABLE IF NOT EXISTS lab_results (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    visit_id UUID REFERENCES visits(id),
    result_type VARCHAR(20) NOT NULL CHECK (result_type IN ('laboratory', 'scan')),
    result_kind VARCHAR(20) NOT NULL CHECK (result_kind IN ('quantitative', 'narrative')),
    test_name VARCHAR(300) NOT NULL,
    measured_value VARCHAR(200),
    unit VARCHAR(80),
    reference_range VARCHAR(200),
    abnormality VARCHAR(40),
    narrative TEXT,
    reported_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_lab_results_patient_id ON lab_results (patient_id);
CREATE INDEX IF NOT EXISTS ix_lab_results_organization_id ON lab_results (organization_id);

CREATE TABLE IF NOT EXISTS result_files (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    result_id UUID REFERENCES lab_results(id),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    object_key VARCHAR(500) NOT NULL UNIQUE,
    original_filename VARCHAR(255) NOT NULL,
    media_type VARCHAR(100) NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 104857600),
    sha256 VARCHAR(64) NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_result_files_patient_id ON result_files (patient_id);
CREATE INDEX IF NOT EXISTS ix_result_files_result_id ON result_files (result_id);
CREATE INDEX IF NOT EXISTS ix_result_files_organization_id ON result_files (organization_id);

CREATE TABLE IF NOT EXISTS ai_summaries (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    result_id UUID REFERENCES lab_results(id),
    file_id UUID REFERENCES result_files(id),
    provider VARCHAR(100) NOT NULL,
    model VARCHAR(100) NOT NULL,
    summary_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_ai_summaries_patient_id ON ai_summaries (patient_id);
CREATE INDEX IF NOT EXISTS ix_ai_summaries_result_id ON ai_summaries (result_id);
CREATE INDEX IF NOT EXISTS ix_ai_summaries_file_id ON ai_summaries (file_id);

CREATE TABLE IF NOT EXISTS ai_conversations (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    title VARCHAR(200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_ai_conversations_patient_id ON ai_conversations (patient_id);

CREATE TABLE IF NOT EXISTS ai_messages (
    id UUID PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    provider VARCHAR(100),
    model VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_ai_messages_conversation_id ON ai_messages (conversation_id);

CREATE TABLE IF NOT EXISTS audit_events (
    id UUID PRIMARY KEY,
    actor_type VARCHAR(30) NOT NULL,
    actor_id UUID,
    organization_id UUID REFERENCES organizations(id),
    patient_id UUID REFERENCES patients(id),
    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(100),
    resource_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_audit_events_actor_id ON audit_events (actor_id);
CREATE INDEX IF NOT EXISTS ix_audit_events_organization_id ON audit_events (organization_id);
CREATE INDEX IF NOT EXISTS ix_audit_events_patient_id ON audit_events (patient_id);
