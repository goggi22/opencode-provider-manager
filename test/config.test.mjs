import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findConfig, parseJsonc, writeConfig } from '../src/config.mjs';

test('разбирает JSONC с комментариями и trailing comma', () => {
  const source = `{
    // comment
    "providers": {
      "demo": { /* inline */ "models": {}, },
    },
  }`;
  assert.deepEqual(parseJsonc(source), { providers: { demo: { models: {} } } });
});

test('не воспринимает комментарии внутри строк как комментарии', () => {
  const source = '{"url":"https://example.test//v1", "text":"/* keep */"}';
  assert.deepEqual(parseJsonc(source), { url: 'https://example.test//v1', text: '/* keep */' });
});

test('выбирает глобальный конфиг по умолчанию и проектный по запросу', () => {
  const directory = mkdtempSync(join(tmpdir(), 'opencode-provider-manager-discovery-'));
  try {
    const projectPath = join(directory, 'project', 'opencode.jsonc');
    const globalPath = join(directory, 'home', '.config', 'opencode', 'opencode.jsonc');
    mkdirSync(join(directory, 'project'), { recursive: true });
    mkdirSync(join(directory, 'home', '.config', 'opencode'), { recursive: true });
    writeFileSync(projectPath, '{}');
    writeFileSync(globalPath, '{}');

    assert.equal(findConfig({ cwd: join(directory, 'project'), home: join(directory, 'home') }), globalPath);
    assert.equal(findConfig({ cwd: join(directory, 'project'), home: join(directory, 'home'), global: false }), projectPath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('обновляет providers с сохранением других полей и комментариев, создаёт backup', () => {
  const directory = mkdtempSync(join(tmpdir(), 'opencode-provider-manager-'));
  try {
    const filePath = join(directory, 'opencode.jsonc');
    const initial = '{\n  "$schema": "https://opencode.ai/config.json",\n  // preserve me\n  "mcp": {},\n}\n';
    writeFileSync(filePath, initial);
    writeConfig(filePath, {
      $schema: 'https://opencode.ai/config.json',
      mcp: {},
      providers: { demo: { name: 'Demo' } },
    });

    const updated = readFileSync(filePath, 'utf8');
    const backup = readFileSync(`${filePath}.bak`, 'utf8');
    assert.match(updated, /\/\/ preserve me/);
    assert.deepEqual(parseJsonc(updated).providers, { demo: { name: 'Demo' } });
    assert.equal(backup, initial);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('удаляет providers из JSONC и оставляет остальные поля и комментарии', () => {
  const directory = mkdtempSync(join(tmpdir(), 'opencode-provider-manager-remove-'));
  try {
    const filePath = join(directory, 'opencode.jsonc');
    const initial = '{\n  "$schema": "https://opencode.ai/config.json",\n  "providers": { "demo": {} },\n  // keep this note\n  "mcp": {}\n}\n';
    writeFileSync(filePath, initial);
    writeConfig(filePath, { $schema: 'https://opencode.ai/config.json', mcp: {} });

    const updated = readFileSync(filePath, 'utf8');
    assert.match(updated, /keep this note/);
    assert.deepEqual(parseJsonc(updated), { $schema: 'https://opencode.ai/config.json', mcp: {} });
    assert.equal(readFileSync(`${filePath}.bak`, 'utf8'), initial);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
