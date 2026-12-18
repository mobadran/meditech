import { HttpError } from './security.js';

export async function activeGrant(db, patientId, orgId) {
  const { rows } = await db.query(
    `SELECT id, patient_id, organization_id, level, granted_at, changed_at, revoked_at,
            is_provisional, source_request_id
     FROM organization_access
     WHERE patient_id = $1 AND organization_id = $2 AND revoked_at IS NULL
     LIMIT 1`,
    [patientId, orgId],
  );
  return rows[0] || null;
}

export async function ensureAccess(db, orgId, patientId, { write = false } = {}) {
  const orgRes = await db.query(
    'SELECT id, is_active FROM organizations WHERE id = $1 LIMIT 1',
    [orgId],
  );
  const org = orgRes.rows[0];
  if (!org || !org.is_active) {
    throw new HttpError(404, 'Patient not found');
  }
  const grant = await activeGrant(db, patientId, orgId);
  if (!grant || (write && grant.level !== 'write')) {
    throw new HttpError(404, 'Patient not found');
  }
  return grant;
}

export function ensureOwner(record, orgId) {
  if (record.organization_id !== orgId) {
    throw new HttpError(404, 'Record not found');
  }
}
