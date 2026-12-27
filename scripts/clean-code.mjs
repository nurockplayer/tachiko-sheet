import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, posix } from 'node:path';

const baselinePath = 'scripts/clean-code-baseline.tsv';
const ceilings = new Map([['.ts', 800], ['.tsx', 800], ['.css', 1000]]);
const excludedDirectories = new Set([
  '.core-kit-cache',
  '.git',
  'coverage',
  'dist',
  'dist-acceptance',
  'dist-desktop',
  'playwright-report',
  'public/core-kit',
  'public/examples',
  'src-tauri/gen',
  'src-tauri/target',
  'test-results',
]);

function* sourceFiles(directory = '.') {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = posix.join(directory, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules' && !excludedDirectories.has(file)) {
      yield* sourceFiles(file);
    } else if (entry.isFile() && ceilings.has(extname(file))) {
      yield file;
    }
  }
}

const args = process.argv.slice(2);
const update = args.length === 1 && args[0] === '--update';
if (args.length && !update) {
  throw new Error('Usage: pnpm clean-code [--update]');
}

const [header, ...rows] = readFileSync(baselinePath, 'utf8').trimEnd().split(/\r?\n/);
const baseline = new Map();
for (const row of rows) {
  const [file, count, reason] = row.split('\t');
  const limit = Number(count);
  if (!ceilings.has(extname(file)) || !Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error(`${baselinePath}: invalid entry ${row}`);
  }
  baseline.set(file, { limit, reason });
}

const updatedRows = [];
for (const file of [...sourceFiles()].sort()) {
  const source = readFileSync(file, 'utf8');
  const lines = source ? source.split(/\r\n|\r|\n/).length - Number(/[\r\n]$/.test(source)) : 0;
  const ceiling = ceilings.get(extname(file));
  const entry = baseline.get(file);
  const limit = entry?.limit ?? ceiling;
  if (lines > limit) {
    console.error(`${file}: ${lines} lines exceeds limit of ${limit}`);
    process.exitCode = 1;
  } else if (entry && lines > ceiling) {
    updatedRows.push([file, lines, entry.reason].filter((value) => value !== undefined).join('\t'));
  }
}

if (!process.exitCode) {
  if (update) writeFileSync(baselinePath, [header, ...updatedRows, ''].join('\n'));
  console.log('TypeScript and CSS file sizes are within their limits.');
}
