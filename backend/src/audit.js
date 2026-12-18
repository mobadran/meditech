import crypto from 'node:crypto';

export async function recordAudit(
  client,
  {
    actorType,
    actorId = null,
    action,
    patientId = null,
    organizationId = null,
    resourceType = null,
    resourceId = null,
    metadata = {},
  },
) {
  await client.query(
    `INSERT INTO audit_events
       (id, actor_type, actor_id, organization_id, patient_id, action, resource_type, resource_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      crypto.randomUUID(),
      actorType,
      actorId,
      organizationId,
      patientId,
      action,
      resourceType,
      resourceId,
      JSON.stringify(metadata || {}),
    ],
  );
}
