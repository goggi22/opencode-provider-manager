import test from 'node:test';
import assert from 'node:assert/strict';
import { extractModels, fetchModels, normalizeBaseUrl, rankModels } from '../src/models.mjs';

test('нормализует base URL и принимает /models на входе', () => {
  assert.equal(normalizeBaseUrl('https://api.example.test/v1/'), 'https://api.example.test/v1');
  assert.equal(normalizeBaseUrl('https://api.example.test/v1/models'), 'https://api.example.test/v1');
});

test('извлекает и дедуплицирует OpenAI models response', () => {
  const models = extractModels({ data: [{ id: 'zeta' }, { id: 'alpha', name: 'Alpha' }, { id: 'zeta' }] });
  assert.deepEqual(models.map((model) => model.id), ['alpha', 'zeta']);
});

test('поддерживает альтернативный ключ models', () => {
  assert.deepEqual(extractModels({ models: [{ model_id: 'qwen-coder', context_length: 32768 }] }), [{
    id: 'qwen-coder',
    name: 'qwen-coder',
    context: 32768,
    output: undefined,
    family: undefined,
    capabilities: {},
    raw: { model_id: 'qwen-coder', context_length: 32768 },
  }]);
});

test('fetchModels пробует /models и /v1/models', async () => {
  const requests = [];
  const result = await fetchModels({
    baseUrl: 'https://api.example.test',
    apiKey: 'secret',
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url.endsWith('/models')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'gpt-test' }] }) };
      }
      throw new Error('unexpected endpoint');
    },
  });
  assert.equal(result.models[0].id, 'gpt-test');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer secret');
});

test('ранжирует кодовые модели выше embedding', () => {
  const models = rankModels([{ id: 'text-embedding-3-small' }, { id: 'qwen-coder' }, { id: 'chat-basic' }]);
  assert.deepEqual(models.map((model) => model.id), ['qwen-coder', 'chat-basic', 'text-embedding-3-small']);
});
