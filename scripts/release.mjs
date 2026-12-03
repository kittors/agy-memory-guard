#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

const args = process.argv.slice(2);
const target = args.find(a => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const noGit = args.includes('--no-git');

if (!target) {
  console.error('Usage: node scripts/release.mjs <patch|minor|major|X.Y.Z> [--dry-run] [--no-git]');
  process.exit(2);
}

const pkgPath = join(ROOT, 'package.json');
const pluginPath = join(ROOT, 'plugin.json');
const sidecarPath = join(ROOT, 'sidecars/memory-guard/sidecar.json');
const changelogPath = join(ROOT, 'CHANGELOG.md');

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const plugin = JSON.parse(readFileSync(pluginPath, 'utf8'));
const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'));

function computeNextVersion(current, spec) {
  if (SEMVER_RE.test(spec)) return spec;
  const m = SEMVER_RE.exec(current);
  if (!m) throw new Error(`Current version is not X.Y.Z: ${current}`);
  let [major, minor, patch] = m.slice(1).map(Number);
  if (spec === 'patch') patch += 1;
  else if (spec === 'minor') { minor += 1; patch = 0; }
  else if (spec === 'major') { major += 1; minor = 0; patch = 0; }
  else throw new Error(`Invalid bump target: ${spec}. Use patch, minor, major, or X.Y.Z`);
  return `${major}.${minor}.${patch}`;
}

const nextVersion = computeNextVersion(pkg.version, target);
const tag = `v${nextVersion}`;

function git(cmdArgs, opts = {}) {
  return execFileSync('git', cmdArgs, { cwd: ROOT, encoding: 'utf8', ...opts }).trim();
}

if (!noGit && !dryRun) {
  const dirty = git(['status', '--porcelain']);
  if (dirty) {
    console.error('Working tree is not clean. Commit or stash your changes before releasing.');
    process.exit(1);
  }
}

let commitLines = [];
try {
  const lastTag = git(['describe', '--tags', '--abbrev=0'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const log = git(['log', `${lastTag}..HEAD`, '--pretty=format:- %s (%h)']);
  commitLines = log ? log.split('\n') : [];
} catch {
  const log = git(['log', '--pretty=format:- %s (%h)', '-n', '20']);
  commitLines = log ? log.split('\n') : [];
}

const today = new Date().toISOString().slice(0, 10);
const sectionHeading = `## [${nextVersion}] - ${today}`;
const changelogSection = [
  sectionHeading,
  '',
  ...(commitLines.length ? commitLines : ['- Maintenance release.']),
  ''
].join('\n');

console.log(`Release plan: ${pkg.version} -> ${nextVersion} (tag: ${tag})`);
console.log('Files to update:');
console.log('  - package.json');
console.log('  - plugin.json');
console.log('  - sidecars/memory-guard/sidecar.json');
console.log('  - CHANGELOG.md');

if (dryRun) {
  console.log('\n[dry-run] Preview CHANGELOG entry:\n');
  console.log(changelogSection);
  process.exit(0);
}

pkg.version = nextVersion;
plugin.version = nextVersion;
sidecar.env = { ...(sidecar.env || {}), AGY_MEMORY_GUARD_VERSION: nextVersion };

writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
writeFileSync(pluginPath, `${JSON.stringify(plugin, null, 2)}\n`, 'utf8');
writeFileSync(sidecarPath, `${JSON.stringify(sidecar, null, 2)}\n`, 'utf8');

if (existsSync(changelogPath)) {
  const prev = readFileSync(changelogPath, 'utf8');
  if (!prev.includes(`## [${nextVersion}]`)) {
    const marker = prev.indexOf('\n## [');
    const updated = marker >= 0
      ? `${prev.slice(0, marker + 1)}${changelogSection}\n${prev.slice(marker + 1)}`
      : `${prev.trimEnd()}\n\n${changelogSection}`;
    writeFileSync(changelogPath, updated, 'utf8');
  }
}

// Run verification & tests before creating commit/tag
execFileSync(process.execPath, [join(ROOT, 'scripts/verify-release.mjs'), '--tag', tag], { cwd: ROOT, stdio: 'inherit' });
execFileSync(process.execPath, ['--test', 'test/collector.test.mjs', 'test/healer.test.mjs', 'test/panel-ui.test.mjs', 'test/titlebar-bridge.test.mjs'], { cwd: ROOT, stdio: 'inherit' });

if (!noGit) {
  git(['add', 'package.json', 'plugin.json', 'sidecars/memory-guard/sidecar.json', 'CHANGELOG.md']);
  git(['commit', '-m', `chore(release): ${tag}`]);
  git(['tag', '-a', tag, '-m', `Release ${tag}`]);
  console.log(`\nCreated release commit and tag ${tag}.`);
  console.log('Push to trigger automated GitHub Release:');
  console.log('  git push origin main --follow-tags');
}
