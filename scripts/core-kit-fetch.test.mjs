import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const archiveName = 'tachiko-core-kit-test.tar.gz';
const archiveUrl = `https://example.test/${archiveName}`;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function fixture(t, archiveSha256, artifactManifestSha256) {
  const root = await mkdtemp(path.join(tmpdir(), 'sheet-core-kit-fetch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'core-kit.lock.json'), JSON.stringify({
    sourceCommit: '0'.repeat(40),
    defaultKit: 'public/core-kit',
    archiveUrl,
    archiveSha256,
    artifactManifestSha256,
  }));
  const checksums = `${archiveSha256}  ${archiveName}\n${artifactManifestSha256}  core-kit/artifact-manifest.json\n`;
  return { root, checksums };
}

test('refuses an altered download before attempting tar extraction', async (t) => {
  const { root, checksums } = await fixture(t, sha256('original'), sha256('{}'));
  t.mock.method(globalThis, 'fetch', async (url) =>
    new Response(url === archiveUrl ? 'tampered and not a tar archive' : checksums));
  const { fetchCoreKit } = await import('./core-kit-fetch.mjs');

  await assert.rejects(fetchCoreKit(root), /archive SHA-256 mismatch/i);
  await assert.rejects(stat(path.join(root, 'public/core-kit')), { code: 'ENOENT' });
});

test('refuses an intact archive whose manifest digest disagrees with the lock', async (t) => {
  const source = await mkdtemp(path.join(tmpdir(), 'sheet-core-kit-archive-'));
  t.after(() => rm(source, { recursive: true, force: true }));
  await mkdir(path.join(source, 'core-kit'));
  await writeFile(path.join(source, 'core-kit/artifact-manifest.json'), '{}');
  const archive = path.join(source, archiveName);
  execFileSync('tar', ['-czf', archive, '-C', source, 'core-kit']);
  const archiveBytes = await readFile(archive);
  const { root, checksums } = await fixture(t, sha256(archiveBytes), sha256('{"different":true}'));
  t.mock.method(globalThis, 'fetch', async (url) =>
    new Response(url === archiveUrl ? archiveBytes : checksums));
  const { fetchCoreKit } = await import('./core-kit-fetch.mjs');

  await assert.rejects(fetchCoreKit(root), /manifest SHA-256 mismatch/i);
  await assert.rejects(stat(path.join(root, 'public/core-kit')), { code: 'ENOENT' });
});
