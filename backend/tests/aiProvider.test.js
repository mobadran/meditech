import assert from 'node:assert/strict';
import test from 'node:test';
import { getSettings } from '../src/config.js';
import {
  GroqAIProvider,
  HuggingFaceAIProvider,
  MediTechAIError,
  MockAIProvider,
  getProvider,
} from '../src/integrations/ai.js';

function fakeJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    async json() {
      return payload;
    },
    async text() {
      return typeof payload === 'string' ? payload : JSON.stringify(payload);
    },
  };
}

test('getProvider selects huggingface, groq, and mock appropriately', () => {
  assert.ok(getProvider({ settings: getSettings({ AI_PROVIDER: 'huggingface' }) }) instanceof HuggingFaceAIProvider);
  assert.ok(getProvider({ settings: getSettings({ AI_PROVIDER: 'groq' }) }) instanceof GroqAIProvider);
  assert.ok(
    getProvider({ settings: getSettings({ AI_PROVIDER: 'mock', APP_ENV: 'test' }) }) instanceof MockAIProvider,
  );
  assert.throws(
    () => getProvider({ settings: getSettings({ AI_PROVIDER: 'mock', APP_ENV: 'production' }) }),
    /Mock AI is available only in development and test/,
  );
});

test('huggingface missing token throws MediTechAIError', async () => {
  const provider = new HuggingFaceAIProvider({
    settings: getSettings({ HF_TOKEN: '' }),
  });
  await assert.rejects(() => provider.summarize('Hemoglobin 13.5 g/dL'), /HF_TOKEN is not set/);
});

test('huggingface summarize posts expected payload', async () => {
  const captured = {};
  const fakeFetch = async (url, init) => {
    captured.url = url;
    captured.headers = init.headers;
    captured.body = JSON.parse(init.body);
    return fakeJsonResponse({ choices: [{ message: { content: 'Plain language summary.' } }] });
  };

  const provider = new HuggingFaceAIProvider({
    settings: getSettings({ HF_TOKEN: 'hf_test_token', HF_MODEL: 'openai/gpt-oss-20b' }),
    fetchImpl: fakeFetch,
  });
  const result = await provider.summarize('Hemoglobin 13.5 g/dL');

  assert.equal(result.provider, 'huggingface');
  assert.equal(result.model, 'openai/gpt-oss-20b');
  assert.equal(result.text, 'Plain language summary.');
  assert.equal(captured.url, 'https://router.huggingface.co/v1/chat/completions');
  assert.equal(captured.headers.Authorization, 'Bearer hf_test_token');
  assert.equal(captured.body.model, 'openai/gpt-oss-20b');
  assert.equal(captured.body.messages[0].role, 'system');
  assert.ok(captured.body.messages[1].content.includes('Hemoglobin 13.5 g/dL'));
});

test('huggingface answer includes history and context', async () => {
  const captured = {};
  const fakeFetch = async (_url, init) => {
    captured.body = JSON.parse(init.body);
    return fakeJsonResponse({ choices: [{ message: { content: 'Your recorded hemoglobin is 13.5 g/dL.' } }] });
  };

  const history = [
    { role: 'user', content: 'What was my last test?' },
    { role: 'assistant', content: 'You have a Hemoglobin test recorded.' },
  ];
  const provider = new HuggingFaceAIProvider({
    settings: getSettings({ HF_TOKEN: 'hf_test_token' }),
    fetchImpl: fakeFetch,
  });
  const result = await provider.answer(
    'test_name=Hemoglobin; measured_value=13.5; unit=g/dL',
    'What was the value?',
    history,
  );

  assert.equal(result.text, 'Your recorded hemoglobin is 13.5 g/dL.');
  const { messages } = captured.body;
  assert.equal(messages[0].role, 'system');
  assert.ok(messages[0].content.includes('Hemoglobin'));
  assert.deepEqual(messages[1], history[0]);
  assert.deepEqual(messages[2], history[1]);
  assert.deepEqual(messages[3], { role: 'user', content: 'What was the value?' });
});

test('huggingface HTTP error does not leak token', async () => {
  const fakeFetch = async () => fakeJsonResponse('upstream error', 502);
  const provider = new HuggingFaceAIProvider({
    settings: getSettings({ HF_TOKEN: 'hf_secret_do_not_leak' }),
    fetchImpl: fakeFetch,
  });

  await assert.rejects(
    () => provider.summarize('Test text'),
    (err) => {
      assert.ok(err instanceof MediTechAIError);
      assert.ok(err.message.includes('huggingface returned HTTP 502: upstream error'));
      assert.ok(!err.message.includes('hf_secret_do_not_leak'));
      return true;
    },
  );
});

test('groq missing key throws MediTechAIError', async () => {
  const provider = new GroqAIProvider({
    settings: getSettings({ GROQ_API_KEY: '', AI_API_KEY: '' }),
  });
  await assert.rejects(() => provider.summarize('Hemoglobin 13.5 g/dL'), /GROQ_API_KEY is not set/);
});

test('groq summarize posts expected payload', async () => {
  const captured = {};
  const fakeFetch = async (url, init) => {
    captured.url = url;
    captured.headers = init.headers;
    captured.body = JSON.parse(init.body);
    return fakeJsonResponse({ choices: [{ message: { content: 'Groq summary.' } }] });
  };

  const provider = new GroqAIProvider({
    settings: getSettings({ GROQ_API_KEY: 'gsk_test_token', GROQ_MODEL: 'openai/gpt-oss-20b' }),
    fetchImpl: fakeFetch,
  });
  const result = await provider.summarize('Hemoglobin 13.5 g/dL');

  assert.equal(result.provider, 'groq');
  assert.equal(result.model, 'openai/gpt-oss-20b');
  assert.equal(result.text, 'Groq summary.');
  assert.equal(captured.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(captured.headers.Authorization, 'Bearer gsk_test_token');
  assert.equal(captured.body.model, 'openai/gpt-oss-20b');
});
