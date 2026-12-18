import { getSettings } from '../config.js';

export const API_URL = 'https://router.huggingface.co/v1/chat/completions';
export const DEFAULT_MODEL = 'openai/gpt-oss-20b';
export const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';

const SYSTEM_PROMPT =
  'You are a careful assistant that processes medical document text. ' +
  'Use only the supplied text. Do not invent or infer missing facts. ' +
  'Preserve dates, values, units, reference ranges, and uncertainty as written. ' +
  'Do not diagnose or recommend treatment.';

const SUMMARY_TASK =
  'Summarize this medical record in clear plain language. Include the main events, ' +
  'dates, medications or procedures mentioned, and unclear or missing details. ' +
  'Do not add medical conclusions.';

const CHAT_SYSTEM_PROMPT =
  "You are a careful assistant that answers a patient's questions using only the " +
  'supplied de-identified medical record context and conversation history. ' +
  'Do not invent or infer missing facts. Preserve dates, values, units, reference ranges, ' +
  'and uncertainty as written. Do not diagnose or recommend treatment.';

export class MediTechAIError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MediTechAIError';
  }
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function deidentify(text, identifiers = []) {
  let value = String(text ?? '');
  const sorted = [...(identifiers || [])]
    .filter((item) => typeof item === 'string' && item.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const item of sorted) {
    value = value.replace(new RegExp(escapeRegExp(item), 'gi'), '[IDENTIFIER]');
  }
  value = value.replace(/\b\d{14}\b/g, '[NATIONAL_ID]');
  value = value.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]');
  value = value.replace(/(?<!\w)\+?\d[\d ()-]{7,}\d(?!\w)/g, '[PHONE]');
  value = value.replace(
    /\b(patient\s+name|name|address|date\s+of\s+birth|dob|phone|email|national\s+id)\s*[:=]\s*[^\n,;]+/gim,
    (_, label) => `${label}: [IDENTIFIER]`,
  );
  return value;
}

export class MockAIProvider {
  constructor(settings = getSettings()) {
    this.provider = 'mock';
    this.model = settings.aiModel || 'mock-development';
  }

  async summarize(clinicalText) {
    return {
      text: `[MOCK SUMMARY] Review required. Source text length: ${clinicalText.length} characters.`,
      provider: this.provider,
      model: this.model,
    };
  }

  async answer() {
    return {
      text: '[MOCK RESPONSE] AI provider is not configured; this is not medical advice.',
      provider: this.provider,
      model: this.model,
    };
  }
}

class OpenAICompatibleAIProvider {
  constructor({ provider, apiUrl, token, model, missingTokenMessage, fetchImpl = fetch }) {
    this.provider = provider;
    this.apiUrl = apiUrl;
    this.token = token;
    this.model = model;
    this.missingTokenMessage = missingTokenMessage;
    this.fetchImpl = fetchImpl;
  }

  async _postChatCompletions(messages) {
    if (!this.token) {
      throw new MediTechAIError(this.missingTokenMessage);
    }

    let response;
    try {
      response = await this.fetchImpl(this.apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'MediTech-Backend/1.0',
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: 0.1,
          max_tokens: 1400,
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      throw new MediTechAIError(`Could not reach the model API: ${err.message || err}`);
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 1200);
      } catch {
        detail = response.statusText || '';
      }
      throw new MediTechAIError(`${this.provider} returned HTTP ${response.status}: ${detail}`);
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new MediTechAIError('The model API returned an unexpected response.');
    }

    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new MediTechAIError('The model API response did not contain answer text.');
    }
    return content;
  }

  async summarize(clinicalText) {
    if (!clinicalText || !clinicalText.trim()) {
      throw new MediTechAIError('Cannot summarize empty clinical text.');
    }
    const prompt = `TASK:\n${SUMMARY_TASK}\n\nSOURCE TEXT:\n${clinicalText.trim()}`;
    const text = await this._postChatCompletions([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ]);
    return { text, provider: this.provider, model: this.model };
  }

  async answer(clinicalContext, question, history = []) {
    if (!question || !question.trim()) {
      throw new MediTechAIError('Question cannot be empty.');
    }
    const contextBlock = (clinicalContext || '').trim() || 'No medical records available.';
    const messages = [
      { role: 'system', content: `${CHAT_SYSTEM_PROMPT}\n\nPATIENT RECORDS CONTEXT:\n${contextBlock}` },
    ];
    for (const msg of history || []) {
      const role = msg?.role || '';
      const content = String(msg?.content || '').trim();
      if ((role === 'user' || role === 'assistant') && content) {
        messages.push({ role, content });
      }
    }
    messages.push({ role: 'user', content: question.trim() });
    const text = await this._postChatCompletions(messages);
    return { text, provider: this.provider, model: this.model };
  }
}

export class HuggingFaceAIProvider extends OpenAICompatibleAIProvider {
  constructor({ settings = getSettings(), fetchImpl = fetch } = {}) {
    super({
      provider: 'huggingface',
      apiUrl: API_URL,
      token: settings.hfToken,
      model: settings.hfModel || DEFAULT_MODEL,
      missingTokenMessage: 'HF_TOKEN is not set. Add it to the backend environment.',
      fetchImpl,
    });
  }
}

export class GroqAIProvider extends OpenAICompatibleAIProvider {
  constructor({ settings = getSettings(), fetchImpl = fetch } = {}) {
    super({
      provider: 'groq',
      apiUrl: GROQ_API_URL,
      token: settings.groqApiKey || settings.aiApiKey,
      model: settings.groqModel || DEFAULT_GROQ_MODEL,
      missingTokenMessage: 'GROQ_API_KEY is not set. Add it to the backend environment.',
      fetchImpl,
    });
  }
}

export function getProvider({ settings = getSettings(), fetchImpl = fetch } = {}) {
  if (settings.aiProvider === 'mock' && ['development', 'test'].includes(settings.appEnv)) {
    return new MockAIProvider(settings);
  }
  if (settings.aiProvider === 'mock') {
    throw new MediTechAIError('Mock AI is available only in development and test environments');
  }
  if (settings.aiProvider === 'huggingface') {
    return new HuggingFaceAIProvider({ settings, fetchImpl });
  }
  if (settings.aiProvider === 'groq') {
    return new GroqAIProvider({ settings, fetchImpl });
  }
  throw new MediTechAIError(`AI provider adapter '${settings.aiProvider}' is not implemented/configured`);
}
