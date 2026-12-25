import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const inventoryCheck = fileURLToPath(new URL('../tests/kit.mjs', import.meta.url));
const manifestName = 'artifact-manifest.json';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function readIfPresent(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Core-kit download failed (HTTP ${response.status}): ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

async function verifyKit(kit, lock, manifest) {
  const digest = sha256(manifest);
  if (digest !== lock.artifactManifestSha256) {
    throw new Error(`Core-kit manifest SHA-256 mismatch: expected ${lock.artifactManifestSha256}, got ${digest}`);
  }
  await run(process.execPath, [inventoryCheck], {
    env: { ...process.env, WORK_CLIENT_KIT: kit, WORK_CORE_COMMIT: lock.sourceCommit },
  });
}

export async function fetchCoreKit(root = repoRoot) {
  const lock = JSON.parse(await readFile(path.join(root, 'core-kit.lock.json'), 'utf8'));
  if (!/^[a-f0-9]{64}$/.test(lock.archiveSha256) || !/^[a-f0-9]{64}$/.test(lock.artifactManifestSha256)) {
    throw new Error('core-kit.lock.json must pin the archive and manifest SHA-256 digests.');
  }
  const archiveName = path.posix.basename(new URL(lock.archiveUrl).pathname);
  const cache = path.join(root, '.core-kit-cache');
  const cacheEntry = path.join(cache, lock.archiveSha256);
  const archivePath = path.join(cacheEntry, archiveName);
  const kit = path.join(root, 'public/core-kit');
  const manifestPath = path.join(kit, manifestName);

  const cachedArchive = await readIfPresent(archivePath);
  const archive = cachedArchive ?? await download(lock.archiveUrl);
  const archiveDigest = sha256(archive);
  if (archiveDigest !== lock.archiveSha256) {
    throw new Error(`Core-kit archive SHA-256 mismatch: expected ${lock.archiveSha256}, got ${archiveDigest}`);
  }
  const checksums = cachedArchive
    ? await readFile(`${archivePath}.sha256`)
    : await download(`${lock.archiveUrl}.sha256`);
  const expectedChecksums = `${lock.archiveSha256}  ${archiveName}\n${lock.artifactManifestSha256}  core-kit/${manifestName}\n`;
  if (!checksums.equals(Buffer.from(expectedChecksums))) {
    throw new Error('Core-kit .sha256 records do not match the archive and manifest pins.');
  }

  const installed = await readIfPresent(manifestPath);
  if (cachedArchive && installed && sha256(installed) === lock.artifactManifestSha256) {
    await verifyKit(kit, lock, installed);
    return kit;
  }

  await mkdir(cache, { recursive: true });
  const staging = await mkdtemp(path.join(cache, 'staging-'));
  try {
    const stagedArchive = path.join(staging, archiveName);
    const stagedKit = path.join(staging, 'core-kit');
    await writeFile(stagedArchive, archive);
    await run('tar', ['-xzf', stagedArchive, '-C', staging]);
    await verifyKit(stagedKit, lock, await readFile(path.join(stagedKit, manifestName)));

    if (!cachedArchive) {
      await mkdir(cacheEntry, { recursive: true });
      await writeFile(`${stagedArchive}.sha256`, checksums);
      await rename(`${stagedArchive}.sha256`, `${archivePath}.sha256`);
      await rename(stagedArchive, archivePath);
    }
    await mkdir(path.dirname(kit), { recursive: true });
    const currentManifest = await readIfPresent(manifestPath);
    if (currentManifest && sha256(currentManifest) !== lock.artifactManifestSha256) {
      await rename(kit, path.join(staging, 'previous-kit'));
    }
    try {
      await rename(stagedKit, kit);
    } catch (error) {
      // A concurrent fetch may already have installed this pin.
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      const current = await readIfPresent(manifestPath);
      if (!current) throw error;
      await verifyKit(kit, lock, current);
    }
    return kit;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Verified Work core-kit at ${await fetchCoreKit()}`);
}
