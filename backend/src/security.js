import crypto from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';
import { getSettings } from './config.js';

export class HttpError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' ? detail : 'Request error');
    this.name = 'HttpError';
    this.status = status;
    this.detail = detail;
  }
}

export async function hashPassword(raw) {
  const salt = crypto.randomBytes(16);
  return argon2id({
    password: raw,
    salt,
    parallelism: 1,
    iterations: 2,
    memorySize: 19456,
    hashLength: 32,
    outputType: 'encoded',
  });
}

export async function verifyPassword(raw, hashed) {
  if (typeof raw !== 'string' || typeof hashed !== 'string' || !hashed) {
    return false;
  }
  try {
    return await argon2Verify({ password: raw, hash: hashed });
  } catch {
    return false;
  }
}

export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function tokenDigest(token, settings = getSettings()) {
  return crypto
    .createHmac('sha256', settings.sessionTokenPepper)
    .update(token)
    .digest('hex');
}

export function randomToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export async function newSession(client, kind, subjectId, settings = getSettings()) {
  const token = randomToken(48);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 86400 * 1000);
  await client.query(
    `INSERT INTO sessions (id, subject_type, subject_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, kind, subjectId, tokenDigest(token, settings), expiresAt],
  );
  return token;
}

export function extractBearerToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

export async function authenticateRequest(req, db, settings = getSettings()) {
  const bearer = extractBearerToken(req);
  const token = bearer || req.cookies?.meditech_session || '';
  if (!token) {
    throw new HttpError(401, 'Authentication required');
  }
  const { rows } = await db.query(
    `SELECT id, subject_type, subject_id, token_hash, created_at, expires_at, revoked_at
     FROM sessions
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
     LIMIT 1`,
    [tokenDigest(token, settings)],
  );
  const sessionRow = rows[0];
  if (!sessionRow) {
    throw new HttpError(401, 'Invalid or expired session');
  }
  if (sessionRow.subject_type === 'organization') {
    const orgRes = await db.query(
      'SELECT id, is_active FROM organizations WHERE id = $1 LIMIT 1',
      [sessionRow.subject_id],
    );
    const org = orgRes.rows[0];
    if (!org || !org.is_active) {
      throw new HttpError(401, 'Organization is inactive');
    }
  }
  return {
    type: sessionRow.subject_type,
    id: sessionRow.subject_id,
    session: sessionRow,
  };
}

export function assertRole(actor, expectedRole) {
  if (actor.type !== expectedRole) {
    throw new HttpError(403, 'Insufficient role');
  }
}

export function requireCsrf(req) {
  if (extractBearerToken(req)) {
    return;
  }
  if (req.cookies?.meditech_session) {
    const cookie = req.cookies?.meditech_csrf || '';
    const header = req.headers['x-csrf-token'] || '';
    if (!cookie || !header || !constantTimeEqual(String(cookie), String(header))) {
      throw new HttpError(403, 'CSRF validation failed');
    }
  }
}
