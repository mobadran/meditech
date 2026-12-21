import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import multer from 'multer';
import { recordAudit } from './audit.js';
import { activeGrant, ensureAccess, ensureOwner } from './authorization.js';
import { getSettings } from './config.js';
import { getPool, withTransaction } from './db.js';
import { deidentify, getProvider } from './integrations/ai.js';
import {
  LocalDocumentTextExtractor,
  TextExtractionUnavailable,
} from './integrations/documentText.js';
import {
  FileValidationError,
  R2Storage,
  StorageUnavailable,
  validateFile,
} from './integrations/storage.js';
import {
  HttpError,
  assertRole,
  authenticateRequest,
  constantTimeEqual,
  extractBearerToken,
  hashPassword,
  newSession,
  randomToken,
  requireCsrf,
  verifyPassword,
} from './security.js';
import {
  accessDecisionSchema,
  accessGrantSchema,
  chatMessageSchema,
  clinicalRecordCreateSchema,
  credentialsSchema,
  organizationCreateSchema,
  organizationUpdateSchema,
  parseBody,
  parseBoundedInt,
  parseUuid,
  patientRegistrationSchema,
  profileUpdateSchema,
  resultCreateSchema,
  temporaryPatientSchema,
  visitCreateSchema,
} from './validation.js';

const ORG_TYPES = new Set(['hospital', 'clinic', 'laboratory_center']);

const RECORD_TABLE_META = {
  visit: {
    table: 'visits',
    mutableFields: new Set(['occurred_at', 'reason', 'notes']),
    requiredFields: ['occurred_at'],
    hasVisitId: false,
  },
  diagnosis: {
    table: 'diagnoses',
    mutableFields: new Set(['visit_id', 'code_system', 'code', 'description', 'diagnosed_at', 'status']),
    requiredFields: ['description'],
    hasVisitId: true,
  },
  medication: {
    table: 'medications',
    mutableFields: new Set(['visit_id', 'name', 'dose', 'route', 'frequency', 'start_date', 'end_date', 'status']),
    requiredFields: ['name'],
    hasVisitId: true,
  },
  allergy: {
    table: 'patient_allergies',
    mutableFields: new Set(['substance', 'reaction', 'severity', 'status']),
    requiredFields: ['substance'],
    hasVisitId: false,
  },
  condition: {
    table: 'patient_conditions',
    mutableFields: new Set(['code_system', 'code', 'name', 'onset_date', 'status']),
    requiredFields: ['name'],
    hasVisitId: false,
  },
  result: {
    table: 'lab_results',
    mutableFields: new Set([
      'visit_id',
      'result_type',
      'result_kind',
      'test_name',
      'measured_value',
      'unit',
      'reference_range',
      'abnormality',
      'narrative',
      'reported_at',
    ]),
    requiredFields: ['result_type', 'result_kind', 'test_name', 'reported_at'],
    hasVisitId: true,
  },
};

const CLINICAL_KINDS = new Set(['diagnosis', 'medication', 'allergy', 'condition']);

function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function validateSecurityConfiguration(settings = getSettings()) {
  if (!settings.sessionTokenPepper || settings.sessionTokenPepper === 'replace-with-random-local-value') {
    throw new Error('SESSION_TOKEN_PEPPER must be configured before starting the API');
  }
  if (settings.appEnv === 'production' && !settings.cookieSecure) {
    throw new Error('COOKIE_SECURE must be enabled in production');
  }
}

export function createApp({
  pool = null,
  settingsProvider = getSettings,
  storageFactory = (settings) => new R2Storage(settings),
  aiProviderFactory = (settings) => getProvider({ settings }),
  documentExtractorFactory = () => new LocalDocumentTextExtractor(),
} = {}) {
  const app = express();
  const initialSettings = settingsProvider();
  const api = initialSettings.apiPrefix;

  const getDb = () => pool || getPool();

  app.use(
    cors({
      origin(origin, callback) {
        const current = settingsProvider();
        if (!origin) return callback(null, true);
        if (current.corsOriginList.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-CSRF-Token', 'X-Bootstrap-Token'],
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // Cookie CSRF protection middleware (matches FastAPI middleware behavior)
  app.use((req, res, next) => {
    const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    const isAuthEntry = req.path.startsWith(`${api}/auth/`) && !req.path.endsWith('/logout');
    const usesBearer = Boolean(extractBearerToken(req));
    if (mutating && !isAuthEntry && !usesBearer && req.cookies?.meditech_session) {
      const cookie = req.cookies?.meditech_csrf || '';
      const header = req.headers['x-csrf-token'] || '';
      if (!cookie || !header || !constantTimeEqual(String(cookie), String(header))) {
        return res.status(403).json({ detail: 'CSRF validation failed' });
      }
    }
    return next();
  });

  function cookieOptions(settings, { httpOnly }) {
    return {
      httpOnly,
      secure: settings.cookieSecure,
      sameSite: settings.cookieSecure ? 'none' : 'lax',
      maxAge: 7 * 86400 * 1000,
      path: '/',
    };
  }

  async function issueSession(client, kind, subjectId, res, settings) {
    const token = await newSession(client, kind, subjectId, settings);
    const csrf = randomToken(24);
    res.cookie('meditech_session', token, cookieOptions(settings, { httpOnly: true }));
    res.cookie('meditech_csrf', csrf, cookieOptions(settings, { httpOnly: false }));
    return { token, csrf };
  }

  async function buildLoginResponse(client, kind, subjectId, res, label, settings, { exposeBearer = true } = {}) {
    const { token, csrf } = await issueSession(client, kind, subjectId, res, settings);
    const payload = {
      subject_type: kind,
      subject_id: String(subjectId),
      label,
      csrf_token: csrf,
    };
    if (exposeBearer) {
      payload.access_token = token;
      payload.token_type = 'bearer';
    }
    return payload;
  }

  // ---- Health & OpenAPI summary ----
  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      try {
        await getDb().query('SELECT 1');
      } catch {
        throw new HttpError(503, 'Database unavailable');
      }
      res.json({ status: 'ok', database: 'connected' });
    }),
  );

  app.get(`${api}/openapi.json`, (_req, res) => {
    const settings = settingsProvider();
    res.json({
      openapi: '3.0.3',
      info: { title: settings.appName, version: '1.0.0' },
      servers: [{ url: api }],
    });
  });

  // ---- Auth ----
  app.post(
    `${api}/auth/admin/bootstrap`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const body = parseBody(credentialsSchema, req.body);
      const configured = settings.adminBootstrapToken;
      const supplied = String(req.headers['x-bootstrap-token'] || '');
      if (settings.appEnv !== 'development' || !configured || !constantTimeEqual(configured, supplied)) {
        throw new HttpError(404, 'Not found');
      }
      const created = await withTransaction(getDb(), async (client) => {
        const existing = await client.query('SELECT id FROM admin_accounts LIMIT 1');
        if (existing.rowCount > 0) {
          throw new HttpError(409, 'Administrator already initialized');
        }
        const id = crypto.randomUUID();
        const username = normalizeUsername(body.username);
        const passwordHash = await hashPassword(body.password);
        await client.query(
          `INSERT INTO admin_accounts (id, username, password_hash, is_active)
           VALUES ($1, $2, $3, true)`,
          [id, username, passwordHash],
        );
        await recordAudit(client, {
          actorType: 'admin',
          actorId: id,
          action: 'admin.bootstrap',
          resourceType: 'admin',
          resourceId: id,
        });
        return { id, username };
      });
      res.status(201).json(created);
    }),
  );

  app.post(
    `${api}/auth/admin/login`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const body = parseBody(credentialsSchema, req.body);
      const payload = await withTransaction(getDb(), async (client) => {
        const { rows } = await client.query(
          'SELECT id, username, password_hash, is_active FROM admin_accounts WHERE username = $1 LIMIT 1',
          [normalizeUsername(body.username)],
        );
        const row = rows[0];
        if (!row || !row.is_active || !(await verifyPassword(body.password, row.password_hash))) {
          throw new HttpError(401, 'Invalid credentials');
        }
        await recordAudit(client, { actorType: 'admin', actorId: row.id, action: 'auth.login' });
        return buildLoginResponse(client, 'admin', row.id, res, row.username, settings, { exposeBearer: true });
      });
      res.json(payload);
    }),
  );

  app.post(
    `${api}/auth/organizations/login`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const body = parseBody(credentialsSchema, req.body);
      const payload = await withTransaction(getDb(), async (client) => {
        const { rows } = await client.query(
          'SELECT id, name, username, password_hash, is_active FROM organizations WHERE username = $1 LIMIT 1',
          [normalizeUsername(body.username)],
        );
        const row = rows[0];
        if (!row || !row.is_active || !(await verifyPassword(body.password, row.password_hash))) {
          throw new HttpError(401, 'Invalid credentials');
        }
        await recordAudit(client, {
          actorType: 'organization',
          actorId: row.id,
          action: 'auth.login',
          organizationId: row.id,
        });
        return buildLoginResponse(client, 'organization', row.id, res, row.name, settings, { exposeBearer: false });
      });
      res.json(payload);
    }),
  );

  app.post(
    `${api}/auth/patients/register`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const body = parseBody(patientRegistrationSchema, req.body);
      const nationalId = body.national_id.trim();
      const username = normalizeUsername(body.username);

      const payload = await withTransaction(getDb(), async (client) => {
        const patientRes = await client.query(
          'SELECT id, national_id, full_name FROM patients WHERE national_id = $1 FOR UPDATE',
          [nationalId],
        );
        let patient = patientRes.rows[0];
        if (!patient) {
          const newPatientId = crypto.randomUUID();
          try {
            const inserted = await client.query(
              'INSERT INTO patients (id, national_id, full_name) VALUES ($1, $2, $3) RETURNING id, national_id, full_name',
              [newPatientId, nationalId, body.full_name ?? null],
            );
            patient = inserted.rows[0];
          } catch (err) {
            if (err?.code === '23505') {
              throw new HttpError(409, 'Identity already exists');
            }
            throw err;
          }
          await client.query('INSERT INTO patient_accounts (patient_id) VALUES ($1)', [patient.id]);
        } else {
          const accRes = await client.query(
            'SELECT patient_id, username, claimed_at FROM patient_accounts WHERE patient_id = $1 FOR UPDATE',
            [patient.id],
          );
          const account = accRes.rows[0];
          if (!account) {
            await client.query('INSERT INTO patient_accounts (patient_id) VALUES ($1)', [patient.id]);
          } else if (account.claimed_at) {
            throw new HttpError(409, 'Identity cannot be claimed');
          }
          if (body.full_name && !patient.full_name) {
            await client.query('UPDATE patients SET full_name = $1, updated_at = now() WHERE id = $2', [
              body.full_name,
              patient.id,
            ]);
          }
        }

        const existingUser = await client.query(
          'SELECT patient_id FROM patient_accounts WHERE username = $1 LIMIT 1',
          [username],
        );
        if (existingUser.rowCount > 0) {
          throw new HttpError(409, 'Username unavailable');
        }

        const passwordHash = await hashPassword(body.password);
        await client.query(
          `UPDATE patient_accounts
           SET username = $1, password_hash = $2, claimed_at = now()
           WHERE patient_id = $3`,
          [username, passwordHash, patient.id],
        );

        const provisionalRes = await client.query(
          `SELECT id, organization_id
           FROM organization_access
           WHERE patient_id = $1 AND is_provisional = true AND revoked_at IS NULL
           FOR UPDATE`,
          [patient.id],
        );
        for (const grant of provisionalRes.rows) {
          await client.query('UPDATE organization_access SET revoked_at = now() WHERE id = $1', [grant.id]);
          await recordAudit(client, {
            actorType: 'patient',
            actorId: patient.id,
            action: 'access.provisional_revoked_on_claim',
            patientId: patient.id,
            organizationId: grant.organization_id,
            resourceType: 'organization_access',
            resourceId: grant.id,
          });
        }

        await recordAudit(client, {
          actorType: 'patient',
          actorId: patient.id,
          action: 'patient.identity.claimed',
          patientId: patient.id,
        });

        return buildLoginResponse(client, 'patient', patient.id, res, body.username, settings, {
          exposeBearer: true,
        });
      });

      res.status(201).json(payload);
    }),
  );

  app.post(
    `${api}/auth/patients/login`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const body = parseBody(credentialsSchema, req.body);
      const payload = await withTransaction(getDb(), async (client) => {
        const { rows } = await client.query(
          'SELECT patient_id, username, password_hash FROM patient_accounts WHERE username = $1 LIMIT 1',
          [normalizeUsername(body.username)],
        );
        const account = rows[0];
        if (!account || !account.password_hash || !(await verifyPassword(body.password, account.password_hash))) {
          throw new HttpError(401, 'Invalid credentials');
        }
        await recordAudit(client, {
          actorType: 'patient',
          actorId: account.patient_id,
          action: 'auth.login',
          patientId: account.patient_id,
        });
        return buildLoginResponse(client, 'patient', account.patient_id, res, body.username, settings, {
          exposeBearer: true,
        });
      });
      res.json(payload);
    }),
  );

  app.get(
    `${api}/auth/me`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      res.set('Cache-Control', 'no-store');
      const payload = { subject_type: actor.type, subject_id: String(actor.id) };
      if (req.cookies?.meditech_session) {
        let csrf = String(req.cookies?.meditech_csrf || '');
        if (!csrf) {
          csrf = randomToken(24);
          res.cookie('meditech_csrf', csrf, cookieOptions(settings, { httpOnly: false }));
        }
        payload.csrf_token = csrf;
      }
      res.json(payload);
    }),
  );

  app.post(
    `${api}/auth/logout`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      requireCsrf(req);
      await withTransaction(getDb(), async (client) => {
        await client.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [actor.session.id]);
        await recordAudit(client, { actorType: actor.type, actorId: actor.id, action: 'auth.logout' });
      });
      const sameSite = settings.cookieSecure ? 'none' : 'lax';
      res.clearCookie('meditech_session', { httpOnly: true, secure: settings.cookieSecure, sameSite, path: '/' });
      res.clearCookie('meditech_csrf', { httpOnly: false, secure: settings.cookieSecure, sameSite, path: '/' });
      res.json({ status: 'logged_out' });
    }),
  );

  // ---- Admin ----
  app.post(
    `${api}/admin/organizations`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'admin');
      const body = parseBody(organizationCreateSchema, req.body);
      if (!ORG_TYPES.has(body.type)) {
        throw new HttpError(422, 'Invalid organization type');
      }
      const created = await withTransaction(getDb(), async (client) => {
        const id = crypto.randomUUID();
        const username = normalizeUsername(body.username);
        const passwordHash = await hashPassword(body.password);
        let row;
        try {
          const inserted = await client.query(
            `INSERT INTO organizations (id, name, type, username, password_hash, is_active)
             VALUES ($1, $2, $3, $4, $5, true)
             RETURNING id, name, type, username, is_active`,
            [id, body.name, body.type, username, passwordHash],
          );
          row = inserted.rows[0];
        } catch (err) {
          if (err?.code === '23505') {
            throw new HttpError(409, 'Organization username unavailable');
          }
          throw err;
        }
        await recordAudit(client, {
          actorType: 'admin',
          actorId: actor.id,
          action: 'organization.created',
          organizationId: row.id,
          resourceType: 'organization',
          resourceId: row.id,
        });
        return row;
      });
      res.status(201).json(created);
    }),
  );

  app.get(
    `${api}/admin/organizations`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'admin');
      const limit = parseBoundedInt(req.query.limit, { defaultValue: 50, min: 1, max: 100, name: 'limit' });
      const { rows } = await getDb().query(
        'SELECT id, name, type, username, is_active FROM organizations ORDER BY name ASC LIMIT $1',
        [limit],
      );
      res.json(rows);
    }),
  );

  app.get(
    `${api}/admin/audit-events`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'admin');
      const limit = parseBoundedInt(req.query.limit, { defaultValue: 100, min: 1, max: 200, name: 'limit' });
      const offset = parseBoundedInt(req.query.offset, { defaultValue: 0, min: 0, max: 1000000, name: 'offset' });

      const conditions = [];
      const params = [];
      if (req.query.patient_id) {
        params.push(parseUuid(String(req.query.patient_id), 'patient_id'));
        conditions.push(`patient_id = $${params.length}`);
      }
      if (req.query.organization_id) {
        params.push(parseUuid(String(req.query.organization_id), 'organization_id'));
        conditions.push(`organization_id = $${params.length}`);
      }
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      params.push(limit, offset);

      const { rows } = await getDb().query(
        `SELECT id, actor_type, actor_id, organization_id, patient_id, action,
                resource_type, resource_id, metadata, occurred_at
         FROM audit_events
         ${whereClause}
         ORDER BY occurred_at DESC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      res.json(rows);
    }),
  );

  app.patch(
    `${api}/admin/organizations/:org_id`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'admin');
      const orgId = parseUuid(req.params.org_id, 'org_id');
      const body = parseBody(organizationUpdateSchema, req.body);

      const updated = await withTransaction(getDb(), async (client) => {
        const existingRes = await client.query(
          'SELECT id, name, type, is_active FROM organizations WHERE id = $1 FOR UPDATE',
          [orgId],
        );
        const row = existingRes.rows[0];
        if (!row) {
          throw new HttpError(404, 'Organization not found');
        }
        const nextName = body.name !== undefined && body.name !== null ? body.name : row.name;
        const nextActive = body.is_active !== undefined && body.is_active !== null ? body.is_active : row.is_active;

        if (body.is_active === false && row.is_active) {
          await client.query(
            `UPDATE sessions
             SET revoked_at = now()
             WHERE subject_type = 'organization' AND subject_id = $1 AND revoked_at IS NULL`,
            [row.id],
          );
        }
        const updRes = await client.query(
          `UPDATE organizations
           SET name = $1, is_active = $2, updated_at = now()
           WHERE id = $3
           RETURNING id, name, type, is_active`,
          [nextName, nextActive, row.id],
        );
        await recordAudit(client, {
          actorType: 'admin',
          actorId: actor.id,
          action: 'organization.updated',
          organizationId: row.id,
          resourceType: 'organization',
          resourceId: row.id,
        });
        return updRes.rows[0];
      });
      res.json(updated);
    }),
  );

  app.patch(
    `${api}/admin/organizations/:org_id/credentials`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'admin');
      const orgId = parseUuid(req.params.org_id, 'org_id');
      const body = parseBody(credentialsSchema, req.body);

      await withTransaction(getDb(), async (client) => {
        const existingRes = await client.query('SELECT id FROM organizations WHERE id = $1 FOR UPDATE', [orgId]);
        if (existingRes.rowCount === 0) {
          throw new HttpError(404, 'Organization not found');
        }
        const passwordHash = await hashPassword(body.password);
        try {
          await client.query(
            `UPDATE organizations
             SET username = $1, password_hash = $2, updated_at = now()
             WHERE id = $3`,
            [normalizeUsername(body.username), passwordHash, orgId],
          );
        } catch (err) {
          if (err?.code === '23505') {
            throw new HttpError(409, 'Organization username unavailable');
          }
          throw err;
        }
        await client.query(
          `UPDATE sessions
           SET revoked_at = now()
           WHERE subject_type = 'organization' AND subject_id = $1 AND revoked_at IS NULL`,
          [orgId],
        );
        await recordAudit(client, {
          actorType: 'admin',
          actorId: actor.id,
          action: 'organization.credentials.reset',
          organizationId: orgId,
        });
      });
      res.json({ status: 'updated' });
    }),
  );

  // ---- Organizations & Patients ----
  app.get(
    `${api}/organizations`,
    asyncHandler(async (req, res) => {
      const q = String(req.query.q ?? '');
      const limit = parseBoundedInt(req.query.limit, { defaultValue: 50, min: 1, max: 100, name: 'limit' });
      const { rows } = await getDb().query(
        `SELECT id, name, type
         FROM organizations
         WHERE is_active = true AND name ILIKE $1
         ORDER BY name ASC
         LIMIT $2`,
        [`%${q}%`, limit],
      );
      res.json(rows);
    }),
  );

  app.post(
    `${api}/organizations/patients/temporary`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const body = parseBody(temporaryPatientSchema, req.body);
      const nationalId = body.national_id.trim();

      const created = await withTransaction(getDb(), async (client) => {
        const existing = await client.query('SELECT id FROM patients WHERE national_id = $1 FOR UPDATE', [nationalId]);
        if (existing.rowCount > 0) {
          throw new HttpError(409, 'Patient identity already exists');
        }
        const patientId = crypto.randomUUID();
        try {
          await client.query('INSERT INTO patients (id, national_id, full_name) VALUES ($1, $2, $3)', [
            patientId,
            nationalId,
            body.full_name ?? null,
          ]);
        } catch (err) {
          if (err?.code === '23505') {
            throw new HttpError(409, 'Patient identity already exists');
          }
          throw err;
        }
        await client.query('INSERT INTO patient_accounts (patient_id) VALUES ($1)', [patientId]);
        const grantId = crypto.randomUUID();
        await client.query(
          `INSERT INTO organization_access (id, patient_id, organization_id, level, is_provisional)
           VALUES ($1, $2, $3, 'write', true)`,
          [grantId, patientId, actor.id],
        );
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'patient.temporary_created',
          patientId,
          organizationId: actor.id,
        });
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'access.provisional_granted',
          patientId,
          organizationId: actor.id,
          resourceType: 'organization_access',
          resourceId: grantId,
        });
        return {
          id: patientId,
          full_name: body.full_name ?? null,
          account_status: 'temporary',
        };
      });
      res.status(201).json(created);
    }),
  );

  app.get(
    `${api}/organizations/dashboard`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const db = getDb();

      const grantRes = await db.query(
        `SELECT g.patient_id, g.level, g.granted_at,
                p.full_name, p.national_id,
                pa.claimed_at
         FROM organization_access g
         JOIN patients p ON p.id = g.patient_id
         LEFT JOIN patient_accounts pa ON pa.patient_id = g.patient_id
         WHERE g.organization_id = $1 AND g.revoked_at IS NULL
         ORDER BY g.granted_at DESC
         LIMIT 50`,
        [actor.id],
      );

      const recentPatients = grantRes.rows.map((row) => {
        const isTemp = !row.claimed_at;
        return {
          id: row.patient_id,
          patient_id: row.patient_id,
          full_name: row.full_name,
          national_id: row.national_id,
          is_temporary: isTemp,
          status: isTemp ? 'temporary' : 'authorized',
          level: row.level,
          updated_at: row.granted_at,
        };
      });

      const patientIds = grantRes.rows.map((r) => r.patient_id);
      let resultsCount = 0;
      let filesCount = 0;
      if (patientIds.length > 0) {
        const [rRes, fRes] = await Promise.all([
          db.query(
            'SELECT COUNT(*)::int AS count FROM lab_results WHERE patient_id = ANY($1::uuid[]) AND deleted_at IS NULL',
            [patientIds],
          ),
          db.query(
            'SELECT COUNT(*)::int AS count FROM result_files WHERE patient_id = ANY($1::uuid[]) AND deleted_at IS NULL',
            [patientIds],
          ),
        ]);
        resultsCount = rRes.rows[0]?.count ?? 0;
        filesCount = fRes.rows[0]?.count ?? 0;
      }

      res.json({
        recent_patients: recentPatients,
        metrics: {
          recent_patient_records: recentPatients.length,
          results_on_file: resultsCount,
          documents_on_file: filesCount,
        },
        updated_at: new Date().toISOString(),
      });
    }),
  );

  app.get(
    `${api}/organizations/patients/search`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const nationalId = String(req.query.national_id ?? '').trim();
      if (!nationalId) {
        throw new HttpError(422, 'national_id is required');
      }
      const db = getDb();
      const patientRes = await db.query('SELECT id, full_name FROM patients WHERE national_id = $1 LIMIT 1', [
        nationalId,
      ]);
      const patient = patientRes.rows[0];
      if (!patient || !(await activeGrant(db, patient.id, actor.id))) {
        return res.json({ found: false });
      }
      await recordAudit(db, {
        actorType: 'organization',
        actorId: actor.id,
        action: 'patient.lookup',
        patientId: patient.id,
        organizationId: actor.id,
      });
      return res.json({ found: true, patient_id: patient.id, full_name: patient.full_name });
    }),
  );

  app.get(
    `${api}/patients/me`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      const { rows } = await getDb().query(
        `SELECT p.id, p.national_id, p.full_name, p.phone, p.email, p.address, pa.claimed_at
         FROM patients p
         LEFT JOIN patient_accounts pa ON pa.patient_id = p.id
         WHERE p.id = $1
         LIMIT 1`,
        [actor.id],
      );
      const row = rows[0];
      if (!row) {
        throw new HttpError(404, 'Patient not found');
      }
      res.json({
        id: row.id,
        national_id: row.national_id,
        full_name: row.full_name,
        phone: row.phone,
        email: row.email,
        address: row.address,
        account_status: row.claimed_at ? 'claimed' : 'temporary',
      });
    }),
  );

  app.patch(
    `${api}/patients/me`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      requireCsrf(req);
      const body = parseBody(profileUpdateSchema, req.body);

      await withTransaction(getDb(), async (client) => {
        const sets = [];
        const params = [];
        for (const key of ['full_name', 'phone', 'email', 'address']) {
          if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined) {
            params.push(body[key]);
            sets.push(`${key} = $${params.length}`);
          }
        }
        if (sets.length > 0) {
          sets.push('updated_at = now()');
          params.push(actor.id);
          await client.query(`UPDATE patients SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
        }
        await recordAudit(client, {
          actorType: 'patient',
          actorId: actor.id,
          action: 'patient.profile.updated',
          patientId: actor.id,
        });
      });
      res.json({ status: 'updated' });
    }),
  );

  // ---- Access Requests & Grants ----
  app.post(
    `${api}/organizations/access-requests`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const nationalId = String(req.query.national_id ?? '').trim();
      if (!nationalId) {
        throw new HttpError(422, 'national_id is required');
      }

      await withTransaction(getDb(), async (client) => {
        const patientRes = await client.query('SELECT id FROM patients WHERE national_id = $1 FOR UPDATE', [
          nationalId,
        ]);
        const patient = patientRes.rows[0];
        if (!patient) return;
        if (await activeGrant(client, patient.id, actor.id)) return;

        const pendingRes = await client.query(
          `SELECT id FROM access_requests
           WHERE patient_id = $1 AND organization_id = $2 AND status = 'pending'
           LIMIT 1`,
          [patient.id, actor.id],
        );
        if (pendingRes.rowCount > 0) return;

        const requestId = crypto.randomUUID();
        try {
          await client.query(
            `INSERT INTO access_requests (id, patient_id, organization_id, status)
             VALUES ($1, $2, $3, 'pending')`,
            [requestId, patient.id, actor.id],
          );
        } catch (err) {
          if (err?.code === '23505') return;
          throw err;
        }
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'access.requested',
          patientId: patient.id,
          organizationId: actor.id,
          resourceType: 'access_request',
          resourceId: requestId,
        });
      });

      res.status(202).json({ status: 'submitted' });
    }),
  );

  app.get(
    `${api}/patients/me/access-requests`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      const { rows } = await getDb().query(
        `SELECT ar.id, ar.organization_id, o.name AS organization_name,
                ar.status, ar.requested_at, ar.permission_level
         FROM access_requests ar
         JOIN organizations o ON o.id = ar.organization_id
         WHERE ar.patient_id = $1
         ORDER BY ar.requested_at DESC`,
        [actor.id],
      );
      res.json(rows);
    }),
  );

  app.post(
    `${api}/patients/me/access-requests/:request_id/decision`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      requireCsrf(req);
      const requestId = parseUuid(req.params.request_id, 'request_id');
      const body = parseBody(accessDecisionSchema, req.body);

      const result = await withTransaction(getDb(), async (client) => {
        await client.query('SELECT id FROM patients WHERE id = $1 FOR UPDATE', [actor.id]);
        const reqRes = await client.query(
          `SELECT id, organization_id, status
           FROM access_requests
           WHERE id = $1 AND patient_id = $2
           FOR UPDATE`,
          [requestId, actor.id],
        );
        const row = reqRes.rows[0];
        if (!row || row.status !== 'pending') {
          throw new HttpError(404, 'Pending request not found');
        }
        if (body.decision !== 'approve' && body.decision !== 'reject') {
          throw new HttpError(422, 'decision must be approve or reject');
        }

        if (body.decision === 'approve') {
          if (body.level !== 'read' && body.level !== 'write') {
            throw new HttpError(422, 'Approval requires read or write permission');
          }
          await client.query(
            `UPDATE access_requests
             SET status = 'approved', permission_level = $1, decided_at = now()
             WHERE id = $2`,
            [body.level, row.id],
          );
          const grant = await activeGrant(client, actor.id, row.organization_id);
          let grantId;
          let action;
          let metadata;
          if (grant) {
            const oldLevel = grant.level;
            await client.query(
              'UPDATE organization_access SET level = $1, changed_at = now() WHERE id = $2',
              [body.level, grant.id],
            );
            grantId = grant.id;
            action = 'access.permission_changed';
            metadata = { old_level: oldLevel, new_level: body.level };
          } else {
            grantId = crypto.randomUUID();
            await client.query(
              `INSERT INTO organization_access (id, patient_id, organization_id, level, source_request_id)
               VALUES ($1, $2, $3, $4, $5)`,
              [grantId, actor.id, row.organization_id, body.level, row.id],
            );
            action = 'access.granted';
            metadata = { level: body.level };
          }
          await recordAudit(client, {
            actorType: 'patient',
            actorId: actor.id,
            action,
            patientId: actor.id,
            organizationId: row.organization_id,
            resourceType: 'organization_access',
            resourceId: grantId,
            metadata,
          });
          return { id: row.id, status: 'approved' };
        }

        await client.query(
          `UPDATE access_requests
           SET status = 'rejected', decided_at = now()
           WHERE id = $1`,
          [row.id],
        );
        await recordAudit(client, {
          actorType: 'patient',
          actorId: actor.id,
          action: 'access.rejected',
          patientId: actor.id,
          organizationId: row.organization_id,
        });
        return { id: row.id, status: 'rejected' };
      });

      res.json(result);
    }),
  );

  app.get(
    `${api}/patients/me/organizations`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      const { rows } = await getDb().query(
        `SELECT g.id AS grant_id, g.organization_id, o.name AS organization_name,
                g.level, g.granted_at, g.changed_at, g.revoked_at
         FROM organization_access g
         JOIN organizations o ON o.id = g.organization_id
         WHERE g.patient_id = $1
         ORDER BY g.granted_at ASC`,
        [actor.id],
      );
      res.json(rows);
    }),
  );

  app.put(
    `${api}/patients/me/organizations/:org_id`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      requireCsrf(req);
      const orgId = parseUuid(req.params.org_id, 'org_id');
      const body = parseBody(accessGrantSchema, req.body);
      if (body.level !== 'read' && body.level !== 'write') {
        throw new HttpError(422, 'level must be read or write');
      }

      const result = await withTransaction(getDb(), async (client) => {
        const orgRes = await client.query('SELECT id, is_active FROM organizations WHERE id = $1 LIMIT 1', [orgId]);
        const org = orgRes.rows[0];
        if (!org || !org.is_active) {
          throw new HttpError(404, 'Organization not found');
        }
        await client.query('SELECT id FROM patients WHERE id = $1 FOR UPDATE', [actor.id]);

        const grant = await activeGrant(client, actor.id, orgId);
        let grantRow;
        let action;
        let metadata;
        if (grant) {
          const oldLevel = grant.level;
          const upd = await client.query(
            `UPDATE organization_access
             SET level = $1, changed_at = now()
             WHERE id = $2
             RETURNING id, level, granted_at`,
            [body.level, grant.id],
          );
          grantRow = upd.rows[0];
          action = 'access.permission_changed';
          metadata = { old_level: oldLevel, new_level: body.level };
        } else {
          const newGrantId = crypto.randomUUID();
          const ins = await client.query(
            `INSERT INTO organization_access (id, patient_id, organization_id, level)
             VALUES ($1, $2, $3, $4)
             RETURNING id, level, granted_at`,
            [newGrantId, actor.id, orgId, body.level],
          );
          grantRow = ins.rows[0];
          action = 'access.granted';
          metadata = { level: body.level };
        }

        const pendingRes = await client.query(
          `SELECT id FROM access_requests
           WHERE patient_id = $1 AND organization_id = $2 AND status = 'pending'
           FOR UPDATE`,
          [actor.id, orgId],
        );
        const pending = pendingRes.rows[0];
        if (pending) {
          await client.query(
            `UPDATE access_requests
             SET status = 'approved', permission_level = $1, decided_at = now()
             WHERE id = $2`,
            [body.level, pending.id],
          );
          await recordAudit(client, {
            actorType: 'patient',
            actorId: actor.id,
            action: 'access.request_approved_by_direct_grant',
            patientId: actor.id,
            organizationId: orgId,
            resourceType: 'access_request',
            resourceId: pending.id,
          });
        }

        await recordAudit(client, {
          actorType: 'patient',
          actorId: actor.id,
          action,
          patientId: actor.id,
          organizationId: orgId,
          resourceType: 'organization_access',
          resourceId: grantRow.id,
          metadata,
        });

        return {
          grant_id: grantRow.id,
          level: grantRow.level,
          granted_at: grantRow.granted_at,
        };
      });

      res.json(result);
    }),
  );

  app.delete(
    `${api}/patients/me/organizations/:org_id`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      requireCsrf(req);
      const orgId = parseUuid(req.params.org_id, 'org_id');

      const result = await withTransaction(getDb(), async (client) => {
        await client.query('SELECT id FROM patients WHERE id = $1 FOR UPDATE', [actor.id]);
        const grant = await activeGrant(client, actor.id, orgId);
        if (!grant) {
          throw new HttpError(404, 'Active access not found');
        }
        await client.query('UPDATE organization_access SET revoked_at = now() WHERE id = $1', [grant.id]);
        await recordAudit(client, {
          actorType: 'patient',
          actorId: actor.id,
          action: 'access.revoked',
          patientId: actor.id,
          organizationId: orgId,
          resourceType: 'organization_access',
          resourceId: grant.id,
        });
        return { status: 'revoked', grant_id: grant.id };
      });
      res.json(result);
    }),
  );

  // ---- Medical Records & Results ----
  app.post(
    `${api}/patients/:patient_id/visits`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const body = parseBody(visitCreateSchema, req.body);

      const created = await withTransaction(getDb(), async (client) => {
        await ensureAccess(client, actor.id, patientId, { write: true });
        const id = crypto.randomUUID();
        const ins = await client.query(
          `INSERT INTO visits (id, patient_id, organization_id, occurred_at, reason, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, patient_id, organization_id, occurred_at, reason, notes`,
          [id, patientId, actor.id, body.occurred_at, body.reason ?? null, body.notes ?? null],
        );
        const row = ins.rows[0];
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'medical_record.created',
          patientId,
          organizationId: actor.id,
          resourceType: 'visit',
          resourceId: row.id,
        });
        return row;
      });
      res.status(201).json(created);
    }),
  );

  app.post(
    `${api}/patients/:patient_id/records`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const body = parseBody(clinicalRecordCreateSchema, req.body);

      if (!CLINICAL_KINDS.has(body.kind)) {
        throw new HttpError(422, 'Unsupported record kind');
      }
      const meta = RECORD_TABLE_META[body.kind];
      const dataKeys = Object.keys(body.data);
      for (const key of dataKeys) {
        if (!meta.mutableFields.has(key)) {
          throw new HttpError(422, 'Invalid record fields');
        }
      }
      for (const reqField of meta.requiredFields) {
        if (body.data[reqField] === undefined || body.data[reqField] === null || body.data[reqField] === '') {
          throw new HttpError(422, `Missing required field: ${reqField}`);
        }
      }

      const created = await withTransaction(getDb(), async (client) => {
        await ensureAccess(client, actor.id, patientId, { write: true });
        if (meta.hasVisitId && body.data.visit_id !== undefined && body.data.visit_id !== null) {
          const visitId = parseUuid(String(body.data.visit_id), 'visit_id');
          const linked = await client.query(
            'SELECT id FROM visits WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL LIMIT 1',
            [visitId, patientId],
          );
          if (linked.rowCount === 0) {
            throw new HttpError(404, 'Visit not found');
          }
        }

        const id = crypto.randomUUID();
        const cols = ['id', 'patient_id', 'organization_id', ...dataKeys];
        const vals = [id, patientId, actor.id, ...dataKeys.map((k) => body.data[k])];
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        try {
          await client.query(`INSERT INTO ${meta.table} (${cols.join(', ')}) VALUES (${placeholders})`, vals);
        } catch (err) {
          if (err?.code === '22P02' || err?.code === '23502' || err?.code === '23514') {
            throw new HttpError(422, 'Invalid record fields');
          }
          throw err;
        }
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'medical_record.created',
          patientId,
          organizationId: actor.id,
          resourceType: body.kind,
          resourceId: id,
        });
        return { id, kind: body.kind, patient_id: patientId };
      });
      res.status(201).json(created);
    }),
  );

  app.post(
    `${api}/patients/:patient_id/results`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const body = parseBody(resultCreateSchema, req.body);

      if (
        !['laboratory', 'scan'].includes(body.result_type) ||
        !['quantitative', 'narrative'].includes(body.result_kind)
      ) {
        throw new HttpError(422, 'Invalid result type or kind');
      }
      if (body.result_kind === 'quantitative' && (body.measured_value === undefined || body.measured_value === null)) {
        throw new HttpError(422, 'Quantitative results require measured_value');
      }
      if (body.result_kind === 'narrative' && !body.narrative) {
        throw new HttpError(422, 'Narrative results require narrative text');
      }

      const created = await withTransaction(getDb(), async (client) => {
        await ensureAccess(client, actor.id, patientId, { write: true });
        if (body.visit_id) {
          const linked = await client.query(
            'SELECT id FROM visits WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL LIMIT 1',
            [body.visit_id, patientId],
          );
          if (linked.rowCount === 0) {
            throw new HttpError(404, 'Visit not found');
          }
        }

        const id = crypto.randomUUID();
        const ins = await client.query(
          `INSERT INTO lab_results
             (id, patient_id, organization_id, visit_id, result_type, result_kind, test_name,
              measured_value, unit, reference_range, abnormality, narrative, reported_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING id, patient_id, result_type, result_kind, test_name`,
          [
            id,
            patientId,
            actor.id,
            body.visit_id ?? null,
            body.result_type,
            body.result_kind,
            body.test_name,
            body.measured_value ?? null,
            body.unit ?? null,
            body.reference_range ?? null,
            body.abnormality ?? null,
            body.narrative ?? null,
            body.reported_at,
          ],
        );
        const row = ins.rows[0];
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'medical_record.created',
          patientId,
          organizationId: actor.id,
          resourceType: 'result',
          resourceId: row.id,
        });
        return row;
      });
      res.status(201).json(created);
    }),
  );

  app.get(
    `${api}/patients/:patient_id/history`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const limit = parseBoundedInt(req.query.limit, { defaultValue: 100, min: 1, max: 200, name: 'limit' });
      const db = getDb();

      let grant = null;
      if (actor.type === 'patient') {
        if (actor.id !== patientId) {
          throw new HttpError(404, 'Patient not found');
        }
      } else if (actor.type === 'organization') {
        grant = await ensureAccess(db, actor.id, patientId);
      } else {
        throw new HttpError(403, 'Insufficient role');
      }

      const patientRes = await db.query(
        `SELECT p.id, p.full_name, p.national_id, pa.claimed_at
         FROM patients p
         LEFT JOIN patient_accounts pa ON pa.patient_id = p.id
         WHERE p.id = $1
         LIMIT 1`,
        [patientId],
      );
      const patientRow = patientRes.rows[0];
      if (!patientRow) {
        throw new HttpError(404, 'Patient not found');
      }
      const isTemp = !patientRow.claimed_at;

      const domains = [
        ['visits', 'visits'],
        ['diagnoses', 'diagnoses'],
        ['medications', 'medications'],
        ['allergies', 'patient_allergies'],
        ['conditions', 'patient_conditions'],
        ['results', 'lab_results'],
      ];

      const result = {
        patient: {
          id: patientRow.id,
          patient_id: patientRow.id,
          full_name: patientRow.full_name,
          national_id: patientRow.national_id,
          is_temporary: isTemp,
          account_status: isTemp ? 'temporary' : 'claimed',
          access_status: grant ? 'authorized' : 'self',
          access_level: grant ? grant.level : 'read',
        },
      };

      const orgIdSet = new Set();
      await Promise.all(
        domains.map(async ([key, table]) => {
          const { rows } = await db.query(
            `SELECT * FROM ${table}
             WHERE patient_id = $1 AND deleted_at IS NULL
             ORDER BY created_at DESC
             LIMIT $2`,
            [patientId, limit],
          );
          result[key] = rows;
          for (const row of rows) {
            if (row.organization_id) orgIdSet.add(row.organization_id);
          }
        }),
      );

      const summaryRes = await db.query(
        `SELECT id, result_id, file_id, summary_text, created_at
         FROM ai_summaries
         WHERE patient_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [patientId, limit],
      );
      result.summaries = summaryRes.rows;

      const orgIds = [...orgIdSet];
      if (orgIds.length > 0) {
        const orgRes = await db.query(
          'SELECT id, name FROM organizations WHERE id = ANY($1::uuid[])',
          [orgIds],
        );
        result.organization_names = Object.fromEntries(orgRes.rows.map((o) => [o.id, o.name]));
      } else {
        result.organization_names = {};
      }

      res.json(result);
    }),
  );

  app.get(
    `${api}/patients/:patient_id/results`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const limit = parseBoundedInt(req.query.limit, { defaultValue: 100, min: 1, max: 200, name: 'limit' });
      const db = getDb();

      if (actor.type === 'patient') {
        if (actor.id !== patientId) throw new HttpError(404, 'Patient not found');
      } else if (actor.type === 'organization') {
        await ensureAccess(db, actor.id, patientId);
      } else {
        throw new HttpError(403, 'Insufficient role');
      }

      const { rows } = await db.query(
        `SELECT id, result_type, result_kind, test_name, measured_value, unit,
                reference_range, abnormality, narrative, reported_at, organization_id
         FROM lab_results
         WHERE patient_id = $1 AND deleted_at IS NULL
         ORDER BY reported_at DESC
         LIMIT $2`,
        [patientId, limit],
      );
      res.json(rows);
    }),
  );

  app.get(
    `${api}/patients/:patient_id/files`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const limit = parseBoundedInt(req.query.limit, { defaultValue: 100, min: 1, max: 200, name: 'limit' });
      const db = getDb();

      if (actor.type === 'patient') {
        if (actor.id !== patientId) throw new HttpError(404, 'Patient not found');
      } else if (actor.type === 'organization') {
        await ensureAccess(db, actor.id, patientId);
      } else {
        throw new HttpError(403, 'Insufficient role');
      }

      const { rows } = await db.query(
        `SELECT id, result_id, original_filename AS filename, media_type, size_bytes, uploaded_at
         FROM result_files
         WHERE patient_id = $1 AND deleted_at IS NULL
         ORDER BY uploaded_at DESC
         LIMIT $2`,
        [patientId, limit],
      );
      res.json(rows);
    }),
  );

  app.patch(
    `${api}/records/:kind/:record_id`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const { kind } = req.params;
      const meta = RECORD_TABLE_META[kind];
      if (!meta) {
        throw new HttpError(404, 'Record not found');
      }
      const recordId = parseUuid(req.params.record_id, 'record_id');
      const data = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
      if (!data) {
        throw new HttpError(422, 'Request body must be a JSON object');
      }
      const keys = Object.keys(data);
      for (const key of keys) {
        if (!meta.mutableFields.has(key)) {
          throw new HttpError(422, 'Immutable or unknown fields supplied');
        }
      }

      await withTransaction(getDb(), async (client) => {
        const existingRes = await client.query(
          `SELECT id, patient_id, organization_id, deleted_at FROM ${meta.table} WHERE id = $1 FOR UPDATE`,
          [recordId],
        );
        const row = existingRes.rows[0];
        if (!row || row.deleted_at) {
          throw new HttpError(404, 'Record not found');
        }
        await ensureAccess(client, actor.id, row.patient_id, { write: true });
        ensureOwner(row, actor.id);

        if (meta.hasVisitId && data.visit_id !== undefined && data.visit_id !== null) {
          const visitId = parseUuid(String(data.visit_id), 'visit_id');
          const linked = await client.query(
            'SELECT id FROM visits WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL LIMIT 1',
            [visitId, row.patient_id],
          );
          if (linked.rowCount === 0) {
            throw new HttpError(404, 'Visit not found');
          }
        }

        if (keys.length > 0) {
          const sets = keys.map((key, idx) => `${key} = $${idx + 1}`);
          sets.push('updated_at = now()');
          const vals = [...keys.map((k) => data[k]), row.id];
          try {
            await client.query(`UPDATE ${meta.table} SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
          } catch (err) {
            if (err?.code === '22P02' || err?.code === '23502' || err?.code === '23514') {
              throw new HttpError(422, 'Invalid record fields');
            }
            throw err;
          }
        }

        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'medical_record.updated',
          patientId: row.patient_id,
          organizationId: actor.id,
          resourceType: kind,
          resourceId: row.id,
        });
      });

      res.json({ status: 'updated' });
    }),
  );

  app.delete(
    `${api}/records/:kind/:record_id`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      const { kind } = req.params;
      const meta = RECORD_TABLE_META[kind];
      if (!meta) {
        throw new HttpError(404, 'Record not found');
      }
      const recordId = parseUuid(req.params.record_id, 'record_id');

      await withTransaction(getDb(), async (client) => {
        const existingRes = await client.query(
          `SELECT id, patient_id, organization_id, deleted_at FROM ${meta.table} WHERE id = $1 FOR UPDATE`,
          [recordId],
        );
        const row = existingRes.rows[0];
        if (!row || row.deleted_at) {
          throw new HttpError(404, 'Record not found');
        }
        await ensureAccess(client, actor.id, row.patient_id, { write: true });
        ensureOwner(row, actor.id);

        await client.query(`UPDATE ${meta.table} SET deleted_at = now() WHERE id = $1`, [row.id]);
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'medical_record.deleted',
          patientId: row.patient_id,
          organizationId: actor.id,
          resourceType: kind,
          resourceId: row.id,
        });
      });

      res.json({ status: 'deleted' });
    }),
  );

  // ---- Files ----
  app.post(
    `${api}/patients/:patient_id/files`,
    (req, res, next) => {
      const maxBytes = Math.min(settingsProvider().maxUploadBytes, 104857600);
      const upload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: maxBytes },
      }).single('file');
      upload(req, res, (err) => {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return next(new HttpError(413, 'File exceeds 100 MB limit'));
        }
        if (err) return next(new HttpError(400, err.message || 'Invalid file upload'));
        return next();
      });
    },
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      assertRole(actor, 'organization');
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const resultId = req.query.result_id ? parseUuid(String(req.query.result_id), 'result_id') : null;

      if (!req.file) {
        throw new HttpError(422, 'File is required');
      }

      const db = getDb();
      await ensureAccess(db, actor.id, patientId, { write: true });
      if (resultId) {
        const resQuery = await db.query(
          'SELECT id, organization_id FROM lab_results WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL LIMIT 1',
          [resultId, patientId],
        );
        const linkedResult = resQuery.rows[0];
        if (!linkedResult) {
          throw new HttpError(404, 'Result not found');
        }
        ensureOwner(linkedResult, actor.id);
      }

      let mediaType;
      let sha256;
      let objectKey;
      const storage = storageFactory(settings);
      try {
        ({ mediaType, sha256 } = validateFile(req.file.originalname || '', req.file.mimetype || '', req.file.buffer));
        objectKey = await storage.put(patientId, req.file.buffer, mediaType);
      } catch (err) {
        if (err instanceof FileValidationError) {
          throw new HttpError(415, err.message);
        }
        if (err instanceof StorageUnavailable) {
          throw new HttpError(503, err.message);
        }
        throw err;
      }

      const rawBase = (req.file.originalname || 'upload').replace(/\\/g, '/').split('/').pop() || 'upload';
      const cleanFilename =
        rawBase
          .replace(/[^A-Za-z0-9._ -]/g, '_')
          .replace(/^[ .]+|[ .]+$/g, '')
          .slice(0, 255) || 'upload';

      let saved;
      try {
        saved = await withTransaction(db, async (client) => {
          const fileId = crypto.randomUUID();
          await client.query(
            `INSERT INTO result_files
               (id, patient_id, result_id, organization_id, object_key, original_filename, media_type, size_bytes, sha256)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              fileId,
              patientId,
              resultId,
              actor.id,
              objectKey,
              cleanFilename,
              mediaType,
              req.file.buffer.length,
              sha256,
            ],
          );
          await recordAudit(client, {
            actorType: 'organization',
            actorId: actor.id,
            action: 'file.uploaded',
            patientId,
            organizationId: actor.id,
            resourceType: 'result_file',
            resourceId: fileId,
          });
          return { id: fileId, filename: cleanFilename, size_bytes: req.file.buffer.length };
        });
      } catch {
        try {
          await storage.delete(objectKey);
        } catch {
          // ignore cleanup failure
        }
        throw new HttpError(500, 'File metadata could not be saved');
      }

      res.status(201).json(saved);
    }),
  );

  app.get(
    `${api}/files/:file_id/download`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      const fileId = parseUuid(req.params.file_id, 'file_id');
      const db = getDb();

      const fileRes = await db.query(
        'SELECT id, patient_id, object_key, original_filename, media_type, deleted_at FROM result_files WHERE id = $1 LIMIT 1',
        [fileId],
      );
      const row = fileRes.rows[0];
      if (!row || row.deleted_at) {
        throw new HttpError(404, 'File not found');
      }

      if (actor.type === 'patient') {
        if (actor.id !== row.patient_id) throw new HttpError(404, 'File not found');
      } else if (actor.type === 'organization') {
        await ensureAccess(db, actor.id, row.patient_id);
      } else {
        throw new HttpError(404, 'File not found');
      }

      let payload;
      try {
        payload = await storageFactory(settings).get(row.object_key);
      } catch (err) {
        if (err instanceof StorageUnavailable) {
          throw new HttpError(503, err.message);
        }
        throw err;
      }

      await recordAudit(db, {
        actorType: actor.type,
        actorId: actor.id,
        action: 'file.retrieved',
        patientId: row.patient_id,
        organizationId: actor.type === 'organization' ? actor.id : null,
        resourceType: 'result_file',
        resourceId: row.id,
      });

      res.setHeader('Content-Type', row.media_type);
      res.setHeader('Content-Disposition', `attachment; filename="${row.original_filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(payload);
    }),
  );

  app.delete(
    `${api}/files/:file_id`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'organization');
      requireCsrf(req);
      const fileId = parseUuid(req.params.file_id, 'file_id');

      await withTransaction(getDb(), async (client) => {
        const fileRes = await client.query(
          'SELECT id, patient_id, organization_id, deleted_at FROM result_files WHERE id = $1 FOR UPDATE',
          [fileId],
        );
        const row = fileRes.rows[0];
        if (!row || row.deleted_at) {
          throw new HttpError(404, 'File not found');
        }
        await ensureAccess(client, actor.id, row.patient_id, { write: true });
        if (row.organization_id !== actor.id) {
          throw new HttpError(404, 'File not found');
        }
        await client.query('UPDATE result_files SET deleted_at = now() WHERE id = $1', [row.id]);
        await recordAudit(client, {
          actorType: 'organization',
          actorId: actor.id,
          action: 'file.deleted',
          patientId: row.patient_id,
          organizationId: actor.id,
          resourceType: 'result_file',
          resourceId: row.id,
        });
      });

      res.json({ status: 'deleted' });
    }),
  );

  // ---- AI Summaries & Chatbot ----
  app.post(
    `${api}/patients/:patient_id/results/:result_id/summary`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const resultId = parseUuid(req.params.result_id, 'result_id');
      const db = getDb();

      if (actor.type === 'organization') {
        await ensureAccess(db, actor.id, patientId, { write: true });
      } else if (actor.type !== 'patient' || actor.id !== patientId) {
        throw new HttpError(404, 'Patient not found');
      }

      const sourceRes = await db.query(
        `SELECT id, test_name, narrative, measured_value, unit, reference_range
         FROM lab_results
         WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL
         LIMIT 1`,
        [resultId, patientId],
      );
      const source = sourceRes.rows[0];
      if (!source) {
        throw new HttpError(404, 'Result not found');
      }
      const patientRes = await db.query(
        'SELECT national_id, full_name, phone, email FROM patients WHERE id = $1 LIMIT 1',
        [patientId],
      );
      const patient = patientRes.rows[0];
      const clinical = [
        source.test_name,
        source.narrative,
        source.measured_value,
        source.unit,
        source.reference_range,
      ]
        .filter(Boolean)
        .join(' ');
      const safe = deidentify(clinical, [
        patient?.national_id,
        patient?.full_name,
        patient?.phone,
        patient?.email,
      ]);

      let aiResult;
      try {
        aiResult = await aiProviderFactory(settings).summarize(safe);
      } catch (err) {
        throw new HttpError(503, err.message || 'AI provider unavailable');
      }

      const saved = await withTransaction(db, async (client) => {
        const id = crypto.randomUUID();
        await client.query(
          `INSERT INTO ai_summaries (id, patient_id, result_id, provider, model, summary_text)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, patientId, resultId, aiResult.provider, aiResult.model, aiResult.text],
        );
        await recordAudit(client, {
          actorType: actor.type,
          actorId: actor.id,
          action: 'ai.summary.generated',
          patientId,
          organizationId: actor.type === 'organization' ? actor.id : null,
          resourceType: 'ai_summary',
          resourceId: id,
        });
        return {
          id,
          provider: aiResult.provider,
          model: aiResult.model,
          summary_text: aiResult.text,
          non_authoritative: true,
        };
      });

      res.status(201).json(saved);
    }),
  );

  app.post(
    `${api}/patients/:patient_id/files/:file_id/summary`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      const patientId = parseUuid(req.params.patient_id, 'patient_id');
      const fileId = parseUuid(req.params.file_id, 'file_id');
      const db = getDb();

      if (actor.type === 'organization') {
        await ensureAccess(db, actor.id, patientId, { write: true });
      } else if (actor.type !== 'patient' || actor.id !== patientId) {
        throw new HttpError(404, 'Patient not found');
      }

      const fileRes = await db.query(
        'SELECT id, object_key, media_type FROM result_files WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL LIMIT 1',
        [fileId, patientId],
      );
      const fileRow = fileRes.rows[0];
      if (!fileRow) {
        throw new HttpError(404, 'File not found');
      }

      let extracted;
      try {
        const payload = await storageFactory(settings).get(fileRow.object_key);
        extracted = await documentExtractorFactory().extract(payload, fileRow.media_type);
      } catch (err) {
        if (err instanceof TextExtractionUnavailable) {
          throw new HttpError(422, err.message);
        }
        if (err instanceof StorageUnavailable) {
          throw new HttpError(503, err.message);
        }
        throw err;
      }

      const patientRes = await db.query(
        'SELECT national_id, full_name, phone, email, address FROM patients WHERE id = $1 LIMIT 1',
        [patientId],
      );
      const patient = patientRes.rows[0];
      const safeText = deidentify(extracted, [
        patient?.national_id,
        patient?.full_name,
        patient?.phone,
        patient?.email,
        patient?.address,
      ]);

      let aiResult;
      try {
        aiResult = await aiProviderFactory(settings).summarize(safeText);
      } catch (err) {
        throw new HttpError(503, err.message || 'AI provider unavailable');
      }

      const saved = await withTransaction(db, async (client) => {
        const id = crypto.randomUUID();
        await client.query(
          `INSERT INTO ai_summaries (id, patient_id, file_id, provider, model, summary_text)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, patientId, fileRow.id, aiResult.provider, aiResult.model, aiResult.text],
        );
        await recordAudit(client, {
          actorType: actor.type,
          actorId: actor.id,
          action: 'file.retrieved_for_summary',
          patientId,
          organizationId: actor.type === 'organization' ? actor.id : null,
          resourceType: 'result_file',
          resourceId: fileRow.id,
        });
        await recordAudit(client, {
          actorType: actor.type,
          actorId: actor.id,
          action: 'ai.summary.generated',
          patientId,
          organizationId: actor.type === 'organization' ? actor.id : null,
          resourceType: 'ai_summary',
          resourceId: id,
        });
        return {
          id,
          provider: aiResult.provider,
          model: aiResult.model,
          summary_text: aiResult.text,
          non_authoritative: true,
          source_file_id: fileRow.id,
        };
      });

      res.status(201).json(saved);
    }),
  );

  app.post(
    `${api}/patients/me/ai/conversations`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      const id = crypto.randomUUID();
      const { rows } = await getDb().query(
        'INSERT INTO ai_conversations (id, patient_id) VALUES ($1, $2) RETURNING id, created_at',
        [id, actor.id],
      );
      res.status(201).json(rows[0]);
    }),
  );

  app.get(
    `${api}/patients/me/ai/conversations`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      const { rows } = await getDb().query(
        'SELECT id, title, created_at FROM ai_conversations WHERE patient_id = $1 ORDER BY created_at DESC',
        [actor.id],
      );
      res.json(rows);
    }),
  );

  app.get(
    `${api}/patients/me/ai/conversations/:conversation_id/messages`,
    asyncHandler(async (req, res) => {
      const actor = await authenticateRequest(req, getDb(), settingsProvider());
      assertRole(actor, 'patient');
      const conversationId = parseUuid(req.params.conversation_id, 'conversation_id');
      const db = getDb();

      const convRes = await db.query(
        'SELECT id FROM ai_conversations WHERE id = $1 AND patient_id = $2 LIMIT 1',
        [conversationId, actor.id],
      );
      if (convRes.rowCount === 0) {
        throw new HttpError(404, 'Conversation not found');
      }
      const { rows } = await db.query(
        'SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at ASC',
        [conversationId],
      );
      res.json(rows);
    }),
  );

  app.post(
    `${api}/patients/me/ai/conversations/:conversation_id/messages`,
    asyncHandler(async (req, res) => {
      const settings = settingsProvider();
      const actor = await authenticateRequest(req, getDb(), settings);
      assertRole(actor, 'patient');
      requireCsrf(req);
      const conversationId = parseUuid(req.params.conversation_id, 'conversation_id');
      const body = parseBody(chatMessageSchema, req.body);
      const db = getDb();

      const convRes = await db.query(
        'SELECT id FROM ai_conversations WHERE id = $1 AND patient_id = $2 LIMIT 1',
        [conversationId, actor.id],
      );
      if (convRes.rowCount === 0) {
        throw new HttpError(404, 'Conversation not found');
      }

      const patientRes = await db.query(
        'SELECT national_id, full_name, phone, email, address FROM patients WHERE id = $1 LIMIT 1',
        [actor.id],
      );
      const patient = patientRes.rows[0];
      const identifiers = [
        patient?.national_id || '',
        patient?.full_name || '',
        patient?.phone || '',
        patient?.email || '',
        patient?.address || '',
      ];

      const recordTables = [
        ['visits', ['occurred_at', 'reason', 'notes']],
        ['diagnoses', ['description', 'status', 'diagnosed_at']],
        ['medications', ['name', 'dose', 'route', 'frequency', 'status']],
        ['patient_allergies', ['substance', 'reaction', 'severity', 'status']],
        ['patient_conditions', ['name', 'status', 'onset_date']],
        [
          'lab_results',
          ['result_type', 'test_name', 'measured_value', 'unit', 'reference_range', 'abnormality', 'narrative', 'reported_at'],
        ],
      ];

      const contextParts = [];
      for (const [table, fields] of recordTables) {
        const { rows } = await db.query(
          `SELECT ${fields.join(', ')} FROM ${table}
           WHERE patient_id = $1 AND deleted_at IS NULL
           ORDER BY created_at DESC
           LIMIT 25`,
          [actor.id],
        );
        for (const row of rows) {
          const line = fields
            .filter((field) => row[field] !== null && row[field] !== undefined)
            .map((field) => `${field}=${row[field] instanceof Date ? row[field].toISOString() : row[field]}`)
            .join('; ');
          if (line) contextParts.push(line);
        }
      }

      const context = deidentify(contextParts.join('\n').slice(0, 20000), identifiers);
      const question = deidentify(body.content, identifiers);

      const priorRes = await db.query(
        `SELECT role, content
         FROM ai_messages
         WHERE conversation_id = $1
         ORDER BY created_at DESC
         LIMIT 20`,
        [conversationId],
      );
      const history = priorRes.rows
        .reverse()
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          role: m.role,
          content: m.role === 'user' ? deidentify(m.content, identifiers) : m.content,
        }));

      let aiResult;
      try {
        aiResult = await aiProviderFactory(settings).answer(context, question, history);
      } catch (err) {
        throw new HttpError(503, err.message || 'AI provider unavailable');
      }

      const saved = await withTransaction(db, async (client) => {
        const userId = crypto.randomUUID();
        const botId = crypto.randomUUID();
        await client.query(
          `INSERT INTO ai_messages (id, conversation_id, role, content)
           VALUES ($1, $2, 'user', $3)`,
          [userId, conversationId, body.content],
        );
        await client.query(
          `INSERT INTO ai_messages (id, conversation_id, role, content, provider, model)
           VALUES ($1, $2, 'assistant', $3, $4, $5)`,
          [botId, conversationId, aiResult.text, aiResult.provider, aiResult.model],
        );
        await recordAudit(client, {
          actorType: 'patient',
          actorId: actor.id,
          action: 'ai.chat.message',
          patientId: actor.id,
          resourceType: 'ai_conversation',
          resourceId: conversationId,
        });
        return {
          user_message: { id: userId, content: body.content },
          assistant_message: {
            id: botId,
            content: aiResult.text,
            provider: aiResult.provider,
            model: aiResult.model,
          },
        };
      });

      res.json(saved);
    }),
  );

  // ---- Error handler ----
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ detail: err.detail });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ detail: 'Invalid JSON payload' });
    }
    console.error('Unhandled backend error:', err);
    return res.status(500).json({ detail: 'Internal server error' });
  });

  return app;
}
