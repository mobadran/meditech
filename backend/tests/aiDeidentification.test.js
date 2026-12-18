import assert from 'node:assert/strict';
import test from 'node:test';
import { deidentify } from '../src/integrations/ai.js';

test('removes explicit and pattern identifiers', () => {
  const text = 'Patient Sarah Smith ID 12345678901234 phone +201001234567 email s@example.org';
  const safe = deidentify(text, ['Sarah Smith']);
  assert.ok(!safe.includes('Sarah Smith'));
  assert.ok(!safe.includes('12345678901234'));
  assert.ok(!safe.includes('s@example.org'));
  assert.ok(safe.includes('[IDENTIFIER]'));
  assert.ok(safe.includes('[NATIONAL_ID]'));
  assert.ok(safe.includes('[EMAIL]'));
  assert.ok(safe.includes('[PHONE]'));
});

test('identifier matching is longest first', () => {
  assert.equal(deidentify('Ali Ahmed', ['Ali', 'Ali Ahmed']), '[IDENTIFIER]');
});
