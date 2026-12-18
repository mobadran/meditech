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
