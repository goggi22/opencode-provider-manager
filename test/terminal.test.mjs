import test from 'node:test';
import assert from 'node:assert/strict';
import { printProviderTable } from '../src/terminal.mjs';

test('prints numbered providers in the same order used by the remove prompt', () => {
  const lines = [];
  const originalLog = console.log;
  console.log = (...values) => lines.push(values.join(' '));
  try {
    printProviderTable({
      xingchiapi: { name: 'XingChi API', models: { one: {} } },
      agentrouter: { name: 'agentrouter', models: { one: {}, two: {} } },
    });
  } finally {
    console.log = originalLog;
  }

  const output = lines.join('\n');
  assert.match(output, /1\s+xingchiapi\s+XingChi API\s+1/);
  assert.match(output, /2\s+agentrouter\s+agentrouter\s+2/);
});
