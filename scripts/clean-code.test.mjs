import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./clean-code.mjs', import.meta.url));
const header = '# Path\tLines\tReason (for reviewed increases)\n';

function fixture(t, baseline = '') {
  const root = mkdtempSync(join(tmpdir(), 'sheet-clean-code-'));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'src'));
  const baselinePath = join(root, 'scripts', 'clean-code-baseline.tsv');
  writeFileSync(baselinePath, header + baseline);
  return {
    write: (file, lines) => writeFileSync(join(root, 'src', file), '// line\n'.repeat(lines)),
    baseline: () => readFileSync(baselinePath, 'utf8'),
    run: (...args) => spawnSync(process.execPath, [checker, ...args], { cwd: root, encoding: 'utf8' }),
  };
}

test('a baselined file cannot grow, including in update mode', (t) => {
  const original = 'src/Shell.tsx\t850\n';
  const project = fixture(t, original);
  project.write('Shell.tsx', 851);
  for (const args of [[], ['--update']]) {
    const result = project.run(...args);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /src\/Shell\.tsx: 851 lines exceeds limit of 850/);
    assert.equal(project.baseline(), header + original);
  }
});

test('shrinking passes and update lowers or removes existing caps', (t) => {
  const original = 'src/Old.ts\t820\nsrc/Shell.tsx\t850\tReviewed reason\n';
  const project = fixture(t, original);
  project.write('Old.ts', 800);
  project.write('Shell.tsx', 835);
  assert.equal(project.run().status, 0);
  assert.equal(project.baseline(), header + original);
  const result = project.run('--update');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(project.baseline(), header + 'src/Shell.tsx\t835\tReviewed reason\n');
});

test('new files that exceed their ceilings fail', (t) => {
  const project = fixture(t);
  project.write('new.ts', 801);
  project.write('new.css', 1001);
  const result = project.run('--update');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /src\/new\.ts: 801 lines exceeds limit of 800/);
  assert.match(result.stderr, /src\/new\.css: 1001 lines exceeds limit of 1000/);
  assert.equal(project.baseline(), header);
});
