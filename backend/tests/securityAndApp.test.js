import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp, validateSecurityConfiguration } from '../src/app.js';
import { getSettings } from '../src/config.js';
import { hashPassword, tokenDigest, verifyPassword } from '../src/security.js';

async function startTestServer(options = {}) {
  const app = createApp(options);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('argon2id password hashing and verification', async () => {
  const hash = await hashPassword('super-secret-password-123');
  assert.ok(hash.startsWith('$argon2id$'));
  assert.equal(await verifyPassword('super-secret-password-123', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
  assert.equal(await verifyPassword('anything', 'malformed-hash'), false);
});

test('tokenDigest produces deterministic 64-char hex HMAC', () => {
  const settings = getSettings({ SESSION_TOKEN_PEPPER: 'unit-test-pepper' });
  const digest = tokenDigest('sample-token', settings);
  assert.equal(digest.length, 64);
  assert.equal(digest, tokenDigest('sample-token', settings));
});

test('validateSecurityConfiguration enforces pepper and production cookie_secure', () => {
  assert.throws(
    () => validateSecurityConfiguration(getSettings({ SESSION_TOKEN_PEPPER: '' })),
    /SESSION_TOKEN_PEPPER/,
  );
  assert.throws(
    () =>
      validateSecurityConfiguration(
        getSettings({
          SESSION_TOKEN_PEPPER: 'valid-pepper',
          APP_ENV: 'production',
          COOKIE_SECURE: 'false',
        }),
      ),
    /COOKIE_SECURE/,
  );
  assert.doesNotThrow(() =>
    validateSecurityConfiguration(
      getSettings({
        SESSION_TOKEN_PEPPER: 'valid-pepper',
        APP_ENV: 'development',
        COOKIE_SECURE: 'false',
      }),
    ),
  );
});

test('health, openapi, auth rejection, validation, and CSRF middleware', async () => {
  const fakePool = {
    async query(sql) {
      if (sql === 'SELECT 1') return { rows: [{ '?column?': 1 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        query: this.query,
        release() {},
      };
    },
  };

  const settings = getSettings({
    APP_ENV: 'test',
    SESSION_TOKEN_PEPPER: 'test-pepper-value',
    COOKIE_SECURE: 'false',
    AI_PROVIDER: 'mock',
  });

  const srv = await startTestServer({
    pool: fakePool,
    settingsProvider: () => settings,
  });

  try {
    const health = await fetch(`${srv.baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok', database: 'connected' });

    const openapi = await fetch(`${srv.baseUrl}/api/v1/openapi.json`);
    assert.equal(openapi.status, 200);
    const schema = await openapi.json();
    assert.equal(schema.openapi, '3.0.3');

    const unauth = await fetch(`${srv.baseUrl}/api/v1/auth/me`);
    assert.equal(unauth.status, 401);

    const invalidLogin = await fetch(`${srv.baseUrl}/api/v1/auth/patients/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'a', password: 'short' }),
    });
    assert.equal(invalidLogin.status, 422);

    const csrfBlocked = await fetch(`${srv.baseUrl}/api/v1/patients/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'meditech_session=fake; meditech_csrf=token-abc',
        'X-CSRF-Token': 'wrong-token',
      },
      body: JSON.stringify({ full_name: 'Test' }),
    });
    assert.equal(csrfBlocked.status, 403);
    assert.deepEqual(await csrfBlocked.json(), { detail: 'CSRF validation failed' });
  } finally {
    await srv.close();
  }
});

test('health returns 503 when database is unavailable', async () => {
  const brokenPool = {
    async query() {
      throw new Error('connection refused');
    },
  };
  const srv = await startTestServer({
    pool: brokenPool,
    settingsProvider: () =>
      getSettings({ APP_ENV: 'test', SESSION_TOKEN_PEPPER: 'test-pepper', COOKIE_SECURE: 'false' }),
  });

  try {
    const res = await fetch(`${srv.baseUrl}/health`);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { detail: 'Database unavailable' });
  } finally {
    await srv.close();
  }
});

function parseSetCookieHeaders(response) {
  return response.headers.getSetCookie ? response.headers.getSetCookie() : [];
}

function parseCookieValues(headers) {
  const map = {};
  for (const header of headers) {
    const first = header.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      map[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return map;
}

test('cross-origin cookie login, /auth/me csrf_token, temporary patient, and logout cookie clearing', async () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const passwordHash = await hashPassword('org-password-0001');
  const sessions = new Map();

  const mockQuery = async (sql, params = []) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM organizations WHERE username = $1')) {
      if (params[0] === 'hospital-a') {
        return {
          rows: [{ id: orgId, name: 'Hospital A', username: 'hospital-a', password_hash: passwordHash, is_active: true }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM organizations WHERE id = $1')) {
      return { rows: [{ id: orgId, is_active: true }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO sessions')) {
      const [id, subject_type, subject_id, token_hash, expires_at] = params;
      sessions.set(token_hash, {
        id,
        subject_type,
        subject_id,
        token_hash,
        created_at: new Date(),
        expires_at,
        revoked_at: null,
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM sessions') && sql.includes('WHERE token_hash = $1')) {
      const session = sessions.get(params[0]);
      if (!session || session.revoked_at) return { rows: [], rowCount: 0 };
      return { rows: [session], rowCount: 1 };
    }
    if (sql.includes('UPDATE sessions SET revoked_at = now() WHERE id = $1')) {
      for (const session of sessions.values()) {
        if (session.id === params[0]) session.revoked_at = new Date();
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM patients WHERE national_id = $1')) {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 1 };
  };

  const fakePool = {
    query: mockQuery,
    async connect() {
      return { query: mockQuery, release() {} };
    },
  };

  const settings = getSettings({
    APP_ENV: 'production',
    SESSION_TOKEN_PEPPER: 'test-production-pepper',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://web.example.com',
  });
  validateSecurityConfiguration(settings);

  const srv = await startTestServer({
    pool: fakePool,
    settingsProvider: () => settings,
  });

  try {
    // 1. Organization login emits SameSite=None; Secure cookies and csrf_token without access_token
    const loginRes = await fetch(`${srv.baseUrl}/api/v1/auth/organizations/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://web.example.com' },
      body: JSON.stringify({ username: 'hospital-a', password: 'org-password-0001' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookies = parseSetCookieHeaders(loginRes);
    const sessionHeader = setCookies.find((h) => h.startsWith('meditech_session='));
    const csrfHeader = setCookies.find((h) => h.startsWith('meditech_csrf='));
    assert.ok(sessionHeader);
    assert.ok(csrfHeader);
    assert.match(sessionHeader, /SameSite=None/i);
    assert.match(sessionHeader, /Secure/i);
    assert.match(sessionHeader, /HttpOnly/i);
    assert.match(csrfHeader, /SameSite=None/i);
    assert.match(csrfHeader, /Secure/i);

    const cookies = parseCookieValues(setCookies);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.access_token, undefined);
    assert.ok(loginBody.csrf_token);
    assert.equal(loginBody.csrf_token, cookies.meditech_csrf);

    // 2. /auth/me with both cookies returns Cache-Control: no-store and matching csrf_token
    const meWithCookies = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: `meditech_session=${cookies.meditech_session}; meditech_csrf=${cookies.meditech_csrf}` },
    });
    assert.equal(meWithCookies.status, 200);
    assert.equal(meWithCookies.headers.get('cache-control'), 'no-store');
    const meBody = await meWithCookies.json();
    assert.equal(meBody.csrf_token, cookies.meditech_csrf);

    // 3. /auth/me with session cookie only mints a new meditech_csrf cookie (SameSite=None; Secure)
    const meMissingCsrf = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: `meditech_session=${cookies.meditech_session}` },
    });
    assert.equal(meMissingCsrf.status, 200);
    assert.equal(meMissingCsrf.headers.get('cache-control'), 'no-store');
    const mintedHeaders = parseSetCookieHeaders(meMissingCsrf);
    const mintedCsrfHeader = mintedHeaders.find((h) => h.startsWith('meditech_csrf='));
    assert.ok(mintedCsrfHeader);
    assert.match(mintedCsrfHeader, /SameSite=None/i);
    assert.match(mintedCsrfHeader, /Secure/i);
    const mintedCookies = parseCookieValues(mintedHeaders);
    const mintedBody = await meMissingCsrf.json();
    assert.ok(mintedBody.csrf_token);
    assert.equal(mintedBody.csrf_token, mintedCookies.meditech_csrf);

    // 4. /auth/me with Bearer token only does NOT include csrf_token
    const bearerSession = [...sessions.entries()][0][0];
    assert.ok(bearerSession);
    const bearerRawToken = cookies.meditech_session;
    const meBearer = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${bearerRawToken}` },
    });
    assert.equal(meBearer.status, 200);
    const meBearerBody = await meBearer.json();
    assert.equal(meBearerBody.csrf_token, undefined);

    // 5. Temporary patient creation fails without X-CSRF-Token and succeeds with csrf_token from JSON
    const tempBlocked = await fetch(`${srv.baseUrl}/api/v1/organizations/patients/temporary`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `meditech_session=${cookies.meditech_session}; meditech_csrf=${cookies.meditech_csrf}`,
      },
      body: JSON.stringify({ national_id: '12345678901234', full_name: 'Synthetic Person' }),
    });
    assert.equal(tempBlocked.status, 403);
    assert.deepEqual(await tempBlocked.json(), { detail: 'CSRF validation failed' });

    const tempOk = await fetch(`${srv.baseUrl}/api/v1/organizations/patients/temporary`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `meditech_session=${cookies.meditech_session}; meditech_csrf=${cookies.meditech_csrf}`,
        'X-CSRF-Token': loginBody.csrf_token,
      },
      body: JSON.stringify({ national_id: '12345678901234', full_name: 'Synthetic Person' }),
    });
    assert.equal(tempOk.status, 201);
    const tempBody = await tempOk.json();
    assert.equal(tempBody.account_status, 'temporary');
    assert.ok(tempBody.id);

    // 6. Logout with valid X-CSRF-Token clears both cookies
    const logoutRes = await fetch(`${srv.baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `meditech_session=${cookies.meditech_session}; meditech_csrf=${cookies.meditech_csrf}`,
        'X-CSRF-Token': loginBody.csrf_token,
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);
    assert.deepEqual(await logoutRes.json(), { status: 'logged_out' });
    const clearedHeaders = parseSetCookieHeaders(logoutRes);
    const clearedSession = clearedHeaders.find((h) => h.startsWith('meditech_session='));
    const clearedCsrf = clearedHeaders.find((h) => h.startsWith('meditech_csrf='));
    assert.ok(clearedSession);
    assert.ok(clearedCsrf);
    assert.match(clearedSession, /SameSite=None/i);
    assert.match(clearedSession, /Secure/i);
    assert.match(clearedSession, /meditech_session=;/);
    assert.match(clearedCsrf, /SameSite=None/i);
    assert.match(clearedCsrf, /Secure/i);
    assert.match(clearedCsrf, /meditech_csrf=;/);
  } finally {
    await srv.close();
  }
});
