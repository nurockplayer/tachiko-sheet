import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

test.each([
  'scripts/clean-code.test.mjs',
  'scripts/core-kit-fetch.test.mjs',
  'tests/scripts/product-acceptance-shards.test.mjs',
  'tests/scripts/product-acceptance-step.test.mjs',
])('Node suite %s', (file) => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const result = spawnSync(process.execPath, ['--test', file], { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}, 120_000);
