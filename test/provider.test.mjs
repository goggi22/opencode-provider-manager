import test from 'node:test';
import assert from 'node:assert/strict';
import { addProviderToConfig, buildProvider, selectNewModels } from '../src/provider.mjs';

test('создаёт OpenCode V2 provider и сохраняет существующие поля', () => {
  const provider = buildProvider({
    providerId: 'demo',
    displayName: 'Demo API',
    baseUrl: 'https://demo.test/v1',
    keyReference: '{file:~/.config/opencode/provider-keys/demo.key}',
    existing: { headers: { 'X-Tenant': 'one' }, models: { old: { name: 'Old' } } },
    models: [{ id: 'new-model', name: 'New Model' }],
  });

  assert.equal(provider.package, '@opencode/ai/providers/openai-compatible');
  assert.equal(provider.settings.baseURL, 'https://demo.test/v1');
  assert.equal(provider.settings.apiKey, '{file:~/.config/opencode/provider-keys/demo.key}');
  assert.deepEqual(Object.keys(provider.models), ['old', 'new-model']);
  assert.deepEqual(provider.headers, { 'X-Tenant': 'one' });
});

test('не предлагает уже существующие модели', () => {
  assert.deepEqual(
    selectNewModels([{ id: 'old' }, { id: 'new' }], { old: {} }).map((model) => model.id),
    ['new'],
  );
});

test('добавляет провайдера в конфиг, не удаляя остальные настройки', () => {
  const result = addProviderToConfig({ $schema: 'schema', mcp: { servers: {} }, providers: { old: {} } }, {
    providerId: 'demo',
    displayName: 'Demo',
    baseUrl: 'https://demo.test/v1',
    keyReference: '{env:DEMO_KEY}',
    models: [{ id: 'model', name: 'Model' }],
  });
  assert.deepEqual(result.config.mcp, { servers: {} });
  assert.ok(result.config.providers.demo);
  assert.deepEqual(result.addedModels, ['model']);
});
