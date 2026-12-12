"""Create the initial MediTech PostgreSQL schema.

Revision ID: 0001_initial_schema
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None

UUID = postgresql.UUID(as_uuid=True)
TZ = sa.DateTime(timezone=True)
ORG_TYPE = postgresql.ENUM("hospital", "clinic", "laboratory_center", name="org_type", create_type=False)
ACCOUNT_TYPE = postgresql.ENUM("patient", "organization", "admin", name="account_type", create_type=False)
PERMISSION = postgresql.ENUM("read", "write", name="permission_level", create_type=False)
REQUEST_STATUS = postgresql.ENUM("pending", "approved", "rejected", name="request_status", create_type=False)


def upgrade():
    bind = op.get_bind()
    for enum_type in (ORG_TYPE, ACCOUNT_TYPE, PERMISSION, REQUEST_STATUS):
        enum_type.create(bind, checkfirst=True)

    op.create_table(
        "organizations",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("type", ORG_TYPE, nullable=False),
        sa.Column("username", sa.String(100), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", TZ, nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("ix_organizations_username", "organizations", ["username"])

    op.create_table(
        "patients",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column("national_id", sa.String(64), nullable=False, unique=True),
        sa.Column("full_name", sa.String(200)), sa.Column("phone", sa.String(40)),
        sa.Column("email", sa.String(254)), sa.Column("address", sa.String(400)),
        sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", TZ, nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("ix_patients_national_id", "patients", ["national_id"])

    op.create_table(
        "patient_accounts",
        sa.Column("patient_id", UUID, sa.ForeignKey("patients.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("username", sa.String(100), unique=True), sa.Column("password_hash", sa.String(255)),
        sa.Column("claimed_at", TZ),
    )
    op.create_index("ix_patient_accounts_username", "patient_accounts", ["username"])

    op.create_table(
        "admin_accounts",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column("username", sa.String(100), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )

    op.create_table(
        "sessions",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column("subject_type", ACCOUNT_TYPE, nullable=False),
        sa.Column("subject_id", UUID, nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")),
        sa.Column("expires_at", TZ, nullable=False), sa.Column("revoked_at", TZ),
    )
    op.create_index("ix_sessions_subject_id", "sessions", ["subject_id"])
    op.create_index("ix_sessions_expires_at", "sessions", ["expires_at"])

    op.create_table(
        "access_requests",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column("patient_id", UUID, sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("organization_id", UUID, sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("status", REQUEST_STATUS, nullable=False, server_default="pending"),
        sa.Column("requested_at", TZ, nullable=False, server_default=sa.text("now()")),
        sa.Column("decided_at", TZ), sa.Column("permission_level", PERMISSION),
    )
    op.create_index("ix_access_requests_patient_id", "access_requests", ["patient_id"])
    op.create_index("ix_access_requests_organization_id", "access_requests", ["organization_id"])
    op.create_index("uq_pending_patient_org_request", "access_requests", ["patient_id", "organization_id"],
                    unique=True, postgresql_where=sa.text("status = 'pending'"))

    op.create_table(
        "organization_access",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column("patient_id", UUID, sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("organization_id", UUID, sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("level", PERMISSION, nullable=False),
        sa.Column("granted_at", TZ, nullable=False, server_default=sa.text("now()")),
        sa.Column("changed_at", TZ), sa.Column("revoked_at", TZ),
        sa.Column("is_provisional", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("source_request_id", UUID, sa.ForeignKey("access_requests.id")),
    )
    op.create_index("ix_organization_access_patient_id", "organization_access", ["patient_id"])
    op.create_index("ix_organization_access_organization_id", "organization_access", ["organization_id"])
    op.create_index("uq_active_patient_org_access", "organization_access", ["patient_id", "organization_id"],
                    unique=True, postgresql_where=sa.text("revoked_at IS NULL"))

    def record_columns():
        return [
            sa.Column("id", UUID, primary_key=True, nullable=False),
            sa.Column("patient_id", UUID, sa.ForeignKey("patients.id"), nullable=False),
            sa.Column("organization_id", UUID, sa.ForeignKey("organizations.id"), nullable=False),
            sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")),
            sa.Column("updated_at", TZ, nullable=False, server_default=sa.text("now()")),
            sa.Column("deleted_at", TZ),
        ]
    op.create_table("visits", *record_columns(),
                    sa.Column("occurred_at", TZ, nullable=False), sa.Column("reason", sa.String(500)),
                    sa.Column("notes", sa.Text()))
    op.create_index("ix_visits_patient_id", "visits", ["patient_id"])
    op.create_index("ix_visits_organization_id", "visits", ["organization_id"])

    op.create_table("diagnoses", *record_columns(),
                    sa.Column("visit_id", UUID, sa.ForeignKey("visits.id")),
                    sa.Column("code_system", sa.String(40)), sa.Column("code", sa.String(80)),
                    sa.Column("description", sa.String(500), nullable=False),
                    sa.Column("diagnosed_at", TZ), sa.Column("status", sa.String(40), nullable=False, server_default="active"))
    op.create_index("ix_diagnoses_patient_id", "diagnoses", ["patient_id"])
    op.create_index("ix_diagnoses_organization_id", "diagnoses", ["organization_id"])

    op.create_table("medications", *record_columns(),
                    sa.Column("visit_id", UUID, sa.ForeignKey("visits.id")),
                    sa.Column("name", sa.String(200), nullable=False), sa.Column("dose", sa.String(100)),
                    sa.Column("route", sa.String(100)), sa.Column("frequency", sa.String(200)),
                    sa.Column("start_date", TZ), sa.Column("end_date", TZ),
                    sa.Column("status", sa.String(40), nullable=False, server_default="active"))
    op.create_index("ix_medications_patient_id", "medications", ["patient_id"])
    op.create_index("ix_medications_organization_id", "medications", ["organization_id"])

    op.create_table("patient_allergies", *record_columns(),
                    sa.Column("substance", sa.String(200), nullable=False), sa.Column("reaction", sa.String(500)),
                    sa.Column("severity", sa.String(40)),
                    sa.Column("status", sa.String(40), nullable=False, server_default="active"))
    op.create_index("ix_patient_allergies_patient_id", "patient_allergies", ["patient_id"])
    op.create_index("ix_patient_allergies_organization_id", "patient_allergies", ["organization_id"])

    op.create_table("patient_conditions", *record_columns(),
                    sa.Column("code_system", sa.String(40)), sa.Column("code", sa.String(80)),
                    sa.Column("name", sa.String(300), nullable=False), sa.Column("onset_date", TZ),
                    sa.Column("status", sa.String(40), nullable=False, server_default="active"))
    op.create_index("ix_patient_conditions_patient_id", "patient_conditions", ["patient_id"])
    op.create_index("ix_patient_conditions_organization_id", "patient_conditions", ["organization_id"])

    op.create_table("lab_results", *record_columns(),
                    sa.Column("visit_id", UUID, sa.ForeignKey("visits.id")),
                    sa.Column("result_type", sa.String(20), nullable=False),
                    sa.Column("result_kind", sa.String(20), nullable=False),
                    sa.Column("test_name", sa.String(300), nullable=False),
                    sa.Column("measured_value", sa.String(200)), sa.Column("unit", sa.String(80)),
                    sa.Column("reference_range", sa.String(200)), sa.Column("abnormality", sa.String(40)),
                    sa.Column("narrative", sa.Text()), sa.Column("reported_at", TZ, nullable=False),
                    sa.CheckConstraint("result_type IN ('laboratory','scan')"),
                    sa.CheckConstraint("result_kind IN ('quantitative','narrative')"))
    op.create_index("ix_lab_results_patient_id", "lab_results", ["patient_id"])
    op.create_index("ix_lab_results_organization_id", "lab_results", ["organization_id"])

    op.create_table("result_files",
                    sa.Column("id", UUID, primary_key=True, nullable=False),
                    sa.Column("patient_id", UUID, sa.ForeignKey("patients.id"), nullable=False),
                    sa.Column("result_id", UUID, sa.ForeignKey("lab_results.id")),
                    sa.Column("file_id", UUID, sa.ForeignKey("result_files.id")),
                    sa.Column("organization_id", UUID, sa.ForeignKey("organizations.id"), nullable=False),
                    sa.Column("object_key", sa.String(500), nullable=False, unique=True),
                    sa.Column("original_filename", sa.String(255), nullable=False),
                    sa.Column("media_type", sa.String(100), nullable=False),
                    sa.Column("size_bytes", sa.Integer(), nullable=False),
                    sa.Column("sha256", sa.String(64), nullable=False),
                    sa.Column("uploaded_at", TZ, nullable=False, server_default=sa.text("now()")),
                    sa.Column("deleted_at", TZ),
                    sa.CheckConstraint("size_bytes > 0 AND size_bytes <= 104857600"))
    op.create_index("ix_result_files_patient_id", "result_files", ["patient_id"])
    op.create_index("ix_result_files_result_id", "result_files", ["result_id"])
    op.create_index("ix_result_files_organization_id", "result_files", ["organization_id"])

    op.create_table("ai_summaries",
                    sa.Column("id", UUID, primary_key=True, nullable=False),
                    sa.Column("patient_id", UUID, sa.ForeignKey("patients.id"), nullable=False),
                    sa.Column("result_id", UUID, sa.ForeignKey("lab_results.id")),
                    sa.Column("file_id", UUID, sa.ForeignKey("result_files.id")),
                    sa.Column("provider", sa.String(100), nullable=False),
                    sa.Column("model", sa.String(100), nullable=False),
                    sa.Column("summary_text", sa.Text(), nullable=False),
                    sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")))
    op.create_index("ix_ai_summaries_patient_id", "ai_summaries", ["patient_id"])
    op.create_index("ix_ai_summaries_result_id", "ai_summaries", ["result_id"])
    op.create_index("ix_ai_summaries_file_id", "ai_summaries", ["file_id"])

    op.create_table("ai_conversations",
                    sa.Column("id", UUID, primary_key=True, nullable=False),
                    sa.Column("patient_id", UUID, sa.ForeignKey("patients.id"), nullable=False),
                    sa.Column("title", sa.String(200)),
                    sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")))
    op.create_index("ix_ai_conversations_patient_id", "ai_conversations", ["patient_id"])
    op.create_table("ai_messages",
                    sa.Column("id", UUID, primary_key=True, nullable=False),
                    sa.Column("conversation_id", UUID, sa.ForeignKey("ai_conversations.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("role", sa.String(20), nullable=False), sa.Column("content", sa.Text(), nullable=False),
                    sa.Column("provider", sa.String(100)), sa.Column("model", sa.String(100)),
                    sa.Column("created_at", TZ, nullable=False, server_default=sa.text("now()")),
                    sa.CheckConstraint("role IN ('user','assistant','system')"))
    op.create_index("ix_ai_messages_conversation_id", "ai_messages", ["conversation_id"])

    op.create_table("audit_events",
                    sa.Column("id", UUID, primary_key=True, nullable=False),
                    sa.Column("actor_type", sa.String(30), nullable=False),
                    sa.Column("actor_id", UUID),
                    sa.Column("organization_id", UUID, sa.ForeignKey("organizations.id")),
                    sa.Column("patient_id", UUID, sa.ForeignKey("patients.id")),
                    sa.Column("action", sa.String(100), nullable=False),
                    sa.Column("resource_type", sa.String(100)), sa.Column("resource_id", UUID),
                    sa.Column("metadata", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
                    sa.Column("occurred_at", TZ, nullable=False, server_default=sa.text("now()")))
    op.create_index("ix_audit_events_actor_id", "audit_events", ["actor_id"])
    op.create_index("ix_audit_events_organization_id", "audit_events", ["organization_id"])
    op.create_index("ix_audit_events_patient_id", "audit_events", ["patient_id"])


def downgrade():
    for table in ("audit_events", "ai_messages", "ai_conversations", "ai_summaries", "result_files",
                  "lab_results", "patient_conditions", "patient_allergies", "medications", "diagnoses",
                  "visits", "organization_access", "access_requests", "sessions", "admin_accounts",
                  "patient_accounts", "patients", "organizations"):
        op.drop_table(table)
    for name in ("request_status", "permission_level", "account_type", "org_type"):
        op.execute(sa.text(f"DROP TYPE IF EXISTS {name}"))

