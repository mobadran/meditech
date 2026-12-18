import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { getSettings } from '../src/config.js';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { tokenDigest } from '../src/security.js';

const testDatabaseUrl = (process.env.TEST_DATABASE_URL || '').replace(
  /^postgresql\+psycopg:\/\//i,
  'postgresql://',
);

function parseSetCookies(response) {
  const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  const cookies = {};
  for (const header of raw) {
    const first = header.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      cookies[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return cookies;
}

function cookieHeader(cookieMap) {
  return Object.entries(cookieMap)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

test(
  'full PostgreSQL workflow: identity, permissions, history, files, AI, and owner boundaries',
  { skip: !testDatabaseUrl },
  async () => {
    const dbName = new URL(testDatabaseUrl).pathname.replace(/^\//, '').toLowerCase();
    assert.ok(dbName.includes('test'), 'Refusing to reset a database whose name does not contain "test"');

    const pool = createPool(testDatabaseUrl);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(testDatabaseUrl);

    const settings = getSettings({
      APP_ENV: 'development',
      DATABASE_URL: testDatabaseUrl,
      SESSION_TOKEN_PEPPER: 'test-pepper-not-for-production',
      ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token',
      COOKIE_SECURE: 'false',
      AI_PROVIDER: 'mock',
    });

    const objects = new Map();
    const memoryStorage = {
      async put(patientId, payload, mediaType) {
        const key = `test/${patientId}/report`;
        objects.set(key, { payload, mediaType });
        return key;
      },
      async get(key) {
        return objects.get(key).payload;
      },
      async delete(key) {
        objects.delete(key);
      },
    };

    const app = createApp({
      pool,
      settingsProvider: () => settings,
      storageFactory: () => memoryStorage,
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      // 1. Bootstrap admin & login
      const bootstrap = await fetch(`${baseUrl}/api/v1/auth/admin/bootstrap`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bootstrap-Token': 'test-bootstrap-token',
        },
        body: JSON.stringify({ username: 'root', password: 'test-password-001' }),
      });
      assert.equal(bootstrap.status, 201);

      const adminLogin = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'root', password: 'test-password-001' }),
      });
      const admin = await adminLogin.json();
      assert.ok(admin.access_token);

      // 2. Create two organizations
      const orgARes = await fetch(`${baseUrl}/api/v1/admin/organizations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.access_token}`,
        },
        body: JSON.stringify({
          name: 'Hospital A',
          type: 'hospital',
          username: 'hospital-a',
          password: 'org-password-0001',
        }),
      });
      assert.equal(orgARes.status, 201);
      const orgA = await orgARes.json();

      const orgBRes = await fetch(`${baseUrl}/api/v1/admin/organizations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.access_token}`,
        },
        body: JSON.stringify({
          name: 'Clinic B',
          type: 'clinic',
          username: 'clinic-b',
          password: 'org-password-0002',
        }),
      });
      assert.equal(orgBRes.status, 201);
      const orgB = await orgBRes.json();

      // 3. Organization A login (cookie transport, no bearer token)
      const loginARes = await fetch(`${baseUrl}/api/v1/auth/organizations/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'hospital-a', password: 'org-password-0001' }),
      });
      const loginAJson = await loginARes.json();
      assert.equal(loginAJson.access_token, undefined);
      const orgACookies = parseSetCookies(loginARes);

      // 4. Create temporary patient + pre-claim visit
      const tempRes = await fetch(`${baseUrl}/api/v1/organizations/patients/temporary`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(orgACookies),
          'X-CSRF-Token': orgACookies.meditech_csrf,
        },
        body: JSON.stringify({ national_id: '12345678901234', full_name: 'Synthetic Person' }),
      });
      assert.equal(tempRes.status, 201);
      const { id: patientId } = await tempRes.json();

      const preVisit = await fetch(`${baseUrl}/api/v1/patients/${patientId}/visits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(orgACookies),
          'X-CSRF-Token': orgACookies.meditech_csrf,
        },
        body: JSON.stringify({ occurred_at: '2026-12-03T12:00:00Z', reason: 'Pre-claim visit' }),
      });
      assert.equal(preVisit.status, 201);

      // 5. Patient claims identity -> provisional grant revoked
      const claimRes = await fetch(`${baseUrl}/api/v1/auth/patients/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          national_id: '12345678901234',
          username: 'synthetic-patient',
          password: 'patient-password-0001',
        }),
      });
      assert.equal(claimRes.status, 201);
      const patientAuth = await claimRes.json();
      const patientToken = patientAuth.access_token;

      const blockedHistory = await fetch(`${baseUrl}/api/v1/patients/${patientId}/history`, {
        headers: { Cookie: cookieHeader(orgACookies) },
      });
      assert.equal(blockedHistory.status, 404);

      // 6. Patient grants write to Org A and uploads file
      const grantA = await fetch(`${baseUrl}/api/v1/patients/me/organizations/${orgA.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${patientToken}`,
        },
        body: JSON.stringify({ level: 'write' }),
      });
      assert.equal(grantA.status, 200);

      const form = new FormData();
      form.append('file', new Blob(['%PDF-1.7 synthetic'], { type: 'application/pdf' }), 'report.pdf');
      const uploadRes = await fetch(`${baseUrl}/api/v1/patients/${patientId}/files`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader(orgACookies),
          'X-CSRF-Token': orgACookies.meditech_csrf,
        },
        body: form,
      });
      assert.equal(uploadRes.status, 201);
      const { id: fileId } = await uploadRes.json();

      const downloadRes = await fetch(`${baseUrl}/api/v1/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(downloadRes.status, 200);
      assert.ok((await downloadRes.text()).startsWith('%PDF-'));

      // 7. Chatbot test
      const convRes = await fetch(`${baseUrl}/api/v1/patients/me/ai/conversations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(convRes.status, 201);
      const conv = await convRes.json();

      const msgRes = await fetch(`${baseUrl}/api/v1/patients/me/ai/conversations/${conv.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${patientToken}`,
        },
        body: JSON.stringify({ content: 'Synthetic question' }),
      });
      assert.equal(msgRes.status, 200);
      const msgJson = await msgRes.json();
      assert.ok(msgJson.assistant_message.content.includes('[MOCK RESPONSE]'));

      // 8. Org B cannot access patient chat
      const loginBRes = await fetch(`${baseUrl}/api/v1/auth/organizations/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'clinic-b', password: 'org-password-0002' }),
      });
      const orgBCookies = parseSetCookies(loginBRes);
      const forbiddenChat = await fetch(`${baseUrl}/api/v1/patients/me/ai/conversations/${conv.id}/messages`, {
        headers: { Cookie: cookieHeader(orgBCookies) },
      });
      assert.equal(forbiddenChat.status, 403);

      // 9. Expire session directly in DB and verify 401
      await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [
        tokenDigest(patientToken, settings),
      ]);
      const expiredMe = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(expiredMe.status, 401);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
    }
  },
);
