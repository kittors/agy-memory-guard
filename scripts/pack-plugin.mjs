#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const outArgIdx = process.argv.indexOf('--out');
const outDir = outArgIdx >= 0 ? resolve(ROOT, process.argv[outArgIdx + 1]) : join(ROOT, 'dist');

const BUNDLE_ITEMS = [
  'plugin.json',
  'package.json',
  'LICENSE',
  'README.md',
  'README_ZH.md',
  'CHANGELOG.md',
  'install.sh',
  'uninstall.sh',
  'assets',
  'lib',
  'sidecars',
  'skills'
];

const bundleName = `agy-memory-guard-v${version}`;
const stageRoot = join(outDir, '.stage');
const stageBundleDir = join(stageRoot, bundleName);
const tarFile = join(outDir, `${bundleName}.tar.gz`);
const zipFile = join(outDir, `${bundleName}.zip`);
const sumsFile = join(outDir, 'SHA256SUMS.txt');

rmSync(stageRoot, { recursive: true, force: true });
mkdirSync(stageBundleDir, { recursive: true });
rmSync(tarFile, { force: true });
rmSync(zipFile, { force: true });

for (const item of BUNDLE_ITEMS) {
  const src = join(ROOT, item);
  if (!existsSync(src)) {
    throw new Error(`Missing bundle item: ${item}`);
  }
  cpSync(src, join(stageBundleDir, item), {
    recursive: true,
    filter: p => !p.endsWith('.DS_Store')
  });
}

// Create reproducible-friendly tar.gz and zip archives
execFileSync('tar', ['-czf', tarFile, '-C', stageRoot, bundleName], { stdio: 'inherit' });
execFileSync('zip', ['-rq', zipFile, bundleName], { cwd: stageRoot, stdio: 'inherit' });

// Verify tar contents include plugin manifest and sidecar entrypoint
const tarList = execFileSync('tar', ['-tzf', tarFile], { encoding: 'utf8' });
for (const expected of [`${bundleName}/plugin.json`, `${bundleName}/sidecars/memory-guard/main.mjs`]) {
  if (!tarList.includes(expected)) {
    throw new Error(`Archive verification failed: missing ${expected}`);
  }
}

// Compute SHA-256 checksums using Node crypto (cross-platform)
const sha256 = filePath => createHash('sha256').update(readFileSync(filePath)).digest('hex');
const sumsContent = [
  `${sha256(tarFile)}  ${bundleName}.tar.gz`,
  `${sha256(zipFile)}  ${bundleName}.zip`
].join('\n') + '\n';
writeFileSync(sumsFile, sumsContent, 'utf8');

rmSync(stageRoot, { recursive: true, force: true });

const fmtKb = p => `${(statSync(p).size / 1024).toFixed(1)} KB`;
console.log(`Built distributable plugin packages in ${outDir}:`);
console.log(`  - ${bundleName}.tar.gz (${fmtKb(tarFile)})`);
console.log(`  - ${bundleName}.zip (${fmtKb(zipFile)})`);
console.log(`  - SHA256SUMS.txt`);
