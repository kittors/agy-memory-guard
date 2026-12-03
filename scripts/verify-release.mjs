#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const LOCAL_HOME_RE = /\/Users\/(?!x\b)[A-Za-z0-9._-]+\//;

const failures = [];
const ok = msg => console.log(`  ✓ ${msg}`);
const fail = msg => {
  console.error(`  ✗ ${msg}`);
  failures.push(msg);
};

function readJson(relPath) {
  const full = join(ROOT, relPath);
  if (!existsSync(full)) {
    fail(`Missing required JSON file: ${relPath}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(full, 'utf8'));
  } catch (err) {
    fail(`Invalid JSON in ${relPath}: ${err.message}`);
    return null;
  }
}

function collectFiles(dir, predicate, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, predicate, out);
    else if (predicate(full)) out.push(full);
  }
  return out;
}

const tagArgIdx = process.argv.indexOf('--tag');
const expectedTag = tagArgIdx >= 0 ? (process.argv[tagArgIdx + 1] || '') : '';

console.log('Verifying agy-memory-guard release readiness...\n');

// 1. Required files
const requiredFiles = [
  'package.json',
  'plugin.json',
  'LICENSE',
  'README.md',
  'README_ZH.md',
  'CHANGELOG.md',
  'assets/logo.svg',
  'sidecars/memory-guard/sidecar.json',
  'sidecars/memory-guard/main.mjs',
  'skills/memory-guard/SKILL.md'
];
for (const rel of requiredFiles) {
  if (existsSync(join(ROOT, rel))) ok(`Required file present: ${rel}`);
  else fail(`Missing required file: ${rel}`);
}

// 2. Version & manifest consistency
const pkg = readJson('package.json');
const plugin = readJson('plugin.json');
const sidecar = readJson('sidecars/memory-guard/sidecar.json');

if (pkg && plugin && sidecar) {
  const versions = {
    'package.json': pkg.version,
    'plugin.json': plugin.version,
    'sidecars/memory-guard/sidecar.json': sidecar.env?.AGY_MEMORY_GUARD_VERSION
  };
  for (const [name, ver] of Object.entries(versions)) {
    if (!ver || !SEMVER_RE.test(ver)) fail(`Invalid semver in ${name}: ${ver}`);
  }
  const unique = new Set(Object.values(versions));
  if (unique.size === 1) {
    ok(`Manifest versions aligned at ${pkg.version}`);
  } else {
    fail(`Manifest version mismatch: ${JSON.stringify(versions)}`);
  }

  if (expectedTag) {
    const cleanTag = expectedTag.replace(/^v/, '');
    if (cleanTag === pkg.version) ok(`Release tag ${expectedTag} matches package.json (${pkg.version})`);
    else fail(`Release tag ${expectedTag} does not match package.json (${pkg.version})`);
  }

  if (plugin.name === pkg.name && plugin.logo === 'assets/logo.svg') {
    ok(`Plugin manifest identity valid (${plugin.name} / ${plugin.displayName})`);
  } else {
    fail('plugin.json name or logo path is inconsistent');
  }
}

// 3. Syntax check all .mjs files
const mjsFiles = collectFiles(ROOT, f => f.endsWith('.mjs'));
for (const file of mjsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    fail(`Syntax error in ${relative(ROOT, file)}: ${err.stderr?.toString() || err.message}`);
  }
}
ok(`Syntax check passed for ${mjsFiles.length} .mjs files`);

// 4. Privacy & hardcoded local path guard
const scanFiles = collectFiles(ROOT, f => {
  const rel = relative(ROOT, f).replace(/\\/g, '/');
  if (rel.startsWith('test/')) return false;
  return /\.(mjs|js|json|md|svg|yml|yaml)$/i.test(f);
});
let leaks = 0;
for (const file of scanFiles) {
  const text = readFileSync(file, 'utf8');
  if (LOCAL_HOME_RE.test(text)) {
    fail(`Hardcoded local macOS path detected in ${relative(ROOT, file)}`);
    leaks++;
  }
}
if (leaks === 0) ok(`Privacy scan passed across ${scanFiles.length} files (zero local path leaks)`);

console.log('');
if (failures.length > 0) {
  console.error(`Verification failed with ${failures.length} error(s).`);
  process.exit(1);
}
console.log('All release verification checks passed.');
