import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJsonc } from '../src/config.mjs';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));

test('CLI discovers models, writes a provider, stores the key separately, and backs up JSONC', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'opencode-provider-manager-e2e-'));
  const server = createServer((request, response) => {
    if (request.url !== '/v1/models') {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({
      data: [
        { id: 'qwen-coder', name: 'Qwen Coder', context_length: 65_536 },
        { id: 'text-embedding-3-small' },
      ],
    }));
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const configPath = join(directory, 'opencode.jsonc');
    const keyFile = join(directory, 'keys', 'gateway.key');
    const initialConfig = '{\n  "$schema": "https://opencode.ai/config.json",\n  // preserve this comment\n  "mcp": {}\n}\n';
    writeFileSync(configPath, initialConfig);

    const child = spawn(process.execPath, [
      'bin/opencode-provider-manager.mjs',
      '--config', configPath,
      '--base-url', `http://127.0.0.1:${port}/v1`,
      '--api-key', 'test-secret-value',
      '--provider-id', 'local-gateway',
      '--provider-name', 'Local Gateway',
      '--models', 'all',
      '--key-file', keyFile,
      '--yes',
    ], { cwd: projectDirectory });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    const exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });

    assert.equal(exitCode, 0, stderr || stdout);
    assert.doesNotMatch(stdout, /test-secret-value/);
    assert.match(stdout, /Найдено моделей/);
    const configText = readFileSync(configPath, 'utf8');
    const config = parseJsonc(configText, configPath);
    const provider = config.providers['local-gateway'];
    assert.equal(provider.models['qwen-coder'].modelID, 'qwen-coder');
    assert.equal(provider.settings.apiKey, `{file:${keyFile.replaceAll('\\', '/')}}`);
    assert.equal(readFileSync(keyFile, 'utf8').trim(), 'test-secret-value');
    assert.match(configText, /preserve this comment/);
    assert.equal(readFileSync(`${configPath}.bak`, 'utf8'), initialConfig);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('CLI removes a provider after --yes and keeps other JSONC settings intact', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'opencode-provider-manager-remove-e2e-'));
  try {
    const configPath = join(directory, 'opencode.jsonc');
    const initialConfig = '{\n  "$schema": "https://opencode.ai/config.json",\n  "providers": { "unused": { "models": { "old-model": {} } } },\n  // preserve comment\n  "mcp": {}\n}\n';
    writeFileSync(configPath, initialConfig);

    const child = spawn(process.execPath, [
      'bin/opencode-provider-manager.mjs',
      '--config', configPath,
      '--remove-provider', 'unused',
      '--yes',
    ], { cwd: projectDirectory });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    const exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });

    assert.equal(exitCode, 0, stderr || stdout);
    assert.match(stdout, /Удалён провайдер unused/);
    const configText = readFileSync(configPath, 'utf8');
    const config = parseJsonc(configText, configPath);
    assert.equal(Object.hasOwn(config, 'providers'), false);
    assert.deepEqual(config.mcp, {});
    assert.match(configText, /preserve comment/);
    assert.equal(readFileSync(`${configPath}.bak`, 'utf8'), initialConfig);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
