import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import {
  archiveIdleBrainPngs,
  archiveStaleCliDbs,
  cleanOldSpills,
  cleanOrphanSidecars,
  inspectHooksHealth,
  listArchives,
  restartSidecarProcess,
  restoreBrainArchive,
  scanFdHotspots,
  terminateSessionTaskProcess
} from '../lib/healer.mjs';
import { resolvePaths } from '../lib/paths.mjs';

function makeTempPaths() {
  const home = mkdtempSync(join(tmpdir(), 'agy-mg-test-'));
  const paths = resolvePaths({ home, env: {}, platform: 'darwin' });
  mkdirSync(paths.brainDir, { recursive: true });
  mkdirSync(paths.conversationsDir, { recursive: true });
  mkdirSync(paths.cliConversationsDir, { recursive: true });
  mkdirSync(paths.spillsDir, { recursive: true });
  mkdirSync(paths.guardDir, { recursive: true });
  return { home, paths };
}

test('archiveIdleBrainPngs archives idle PNG floods losslessly, protects active sessions, and restores cleanly', async () => {
  const { home, paths } = makeTempPaths();
  try {
    const now = Date.now();
    const oldDate = new Date(now - 10 * 3600 * 1000);
    const freshDate = new Date(now - 5 * 60 * 1000);

    // Idle session with 6 PNGs + 1 MP4 + .system_generated
    const idleShots = join(paths.brainDir, 'conv-idle', 'review-shots');
    const idleSys = join(paths.brainDir, 'conv-idle', '.system_generated', 'logs');
    mkdirSync(idleShots, { recursive: true });
    mkdirSync(idleSys, { recursive: true });
    writeFileSync(join(idleSys, 'transcript.jsonl'), '{}\n');
    utimesSync(join(idleSys, 'transcript.jsonl'), oldDate, oldDate);
    writeFileSync(join(idleShots, 'demo.mp4'), 'mp4-data');
    for (let i = 0; i < 6; i++) {
      const p = join(idleShots, `frame_${i}.png`);
      writeFileSync(p, `png-${i}`);
      utimesSync(p, oldDate, oldDate);
    }

    // Active session with 10 PNGs (MUST NOT BE TOUCHED)
    const activeShots = join(paths.brainDir, 'conv-active', 'review-shots');
    const activeSys = join(paths.brainDir, 'conv-active', '.system_generated', 'logs');
    mkdirSync(activeShots, { recursive: true });
    mkdirSync(activeSys, { recursive: true });
    writeFileSync(join(activeSys, 'transcript.jsonl'), '{}\n');
    utimesSync(join(activeSys, 'transcript.jsonl'), freshDate, freshDate);
    for (let i = 0; i < 10; i++) {
      const p = join(activeShots, `frame_${i}.png`);
      writeFileSync(p, `active-png-${i}`);
      utimesSync(p, freshDate, freshDate);
    }

    const cfg = { ...DEFAULT_CONFIG, brain_png_archive_threshold: 5, brain_idle_hours: 6 };
    const hotspots = scanFdHotspots(paths, cfg, now);
    assert.equal(hotspots.eligibleBrainCount, 1);

    const archived = await archiveIdleBrainPngs(paths, cfg, { nowMs: now });
    assert.equal(archived.length, 1);
    assert.equal(archived[0].conversationId, 'conv-idle');
    assert.equal(archived[0].pngCount, 6);
    assert.equal(existsSync(join(idleShots, 'frame_0.png')), false);
    assert.equal(existsSync(join(idleShots, 'demo.mp4')), true);
    assert.equal(existsSync(join(activeShots, 'frame_0.png')), true);

    const listing = listArchives(paths);
    assert.equal(listing.brainArchives.length, 1);

    const restored = await restoreBrainArchive(paths, listing.brainArchives[0].id);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredCount, 6);
    assert.equal(existsSync(join(idleShots, 'frame_0.png')), true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('archiveStaleCliDbs keeps newest DBs and skips when antigravity-cli is active', () => {
  const { home, paths } = makeTempPaths();
  try {
    const now = Date.now();
    const oldDate = new Date(now - 72 * 3600 * 1000);
    for (let i = 0; i < 15; i++) {
      const p = join(paths.cliConversationsDir, `c-${String(i).padStart(2, '0')}.db`);
      writeFileSync(p, 'sqlite');
      const d = new Date(oldDate.getTime() + i * 1000);
      utimesSync(p, d, d);
    }
    const cfg = { ...DEFAULT_CONFIG, cli_db_archive_trigger_count: 10, cli_db_keep_newest: 5, cli_db_min_age_hours: 48 };

    const skipped = archiveStaleCliDbs(paths, cfg, [{ args: '/usr/local/bin/antigravity-cli chat' }], { nowMs: now });
    assert.equal(skipped.archivedCount, 0);
    assert.equal(skipped.skippedReason, 'cli-running');

    const moved = archiveStaleCliDbs(paths, cfg, [], { nowMs: now });
    assert.equal(moved.archivedCount, 10);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('restartSidecarProcess strictly allows only LS-managed third-party sidecars and blocks LS/self/orphans', () => {
  const rawProcs = [
    { pid: 100, ppid: 1, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 300, ppid: 200, args: '/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper --import=file:///x/sidecar_sdk/register_loader.js main.mjs' },
    { pid: 301, ppid: 200, args: '/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper --import=file:///x/sidecar_sdk/register_loader.js main.mjs' },
    { pid: 400, ppid: 200, args: 'python3 user_training_job.py' }
  ];
  const killed = [];
  const fakeKill = (pid, sig) => killed.push([pid, sig]);

  assert.equal(restartSidecarProcess({ pid: 200, rawProcs, currentPid: 300, killFn: fakeKill }).ok, false);
  assert.equal(restartSidecarProcess({ pid: 300, rawProcs, currentPid: 300, killFn: fakeKill }).ok, false);
  assert.equal(restartSidecarProcess({ pid: 400, rawProcs, currentPid: 300, killFn: fakeKill }).ok, false);

  const okRes = restartSidecarProcess({ pid: 301, rawProcs, currentPid: 300, killFn: fakeKill });
  assert.equal(okRes.ok, true);
  assert.deepEqual(killed, [[301, 'SIGTERM']]);
});

test('terminateSessionTaskProcess strictly permits only LS-descendant user tasks and blocks core/sidecar/external procs', () => {
  const rawProcs = [
    { pid: 100, ppid: 1, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' },
    { pid: 200, ppid: 100, args: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' },
    { pid: 210, ppid: 100, args: '/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper (Renderer)' },
    { pid: 300, ppid: 200, args: 'Antigravity Helper --import=file:///x/sidecar_sdk/register_loader.js main.mjs' },
    { pid: 301, ppid: 300, args: 'top -l 1' },
    { pid: 320, ppid: 200, args: 'node /Users/x/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs' },
    { pid: 400, ppid: 200, args: 'zsh -c uv run python tts.py' },
    { pid: 401, ppid: 400, args: 'python3 tts.py' },
    { pid: 900, ppid: 1, args: 'python3 external_unrelated.py' }
  ];
  const killed = [];
  const fakeKill = (pid, sig) => killed.push([pid, sig]);

  // Must block LS, main, renderer, self, self child, MCP, and external process
  for (const blockedPid of [100, 200, 210, 300, 301, 320, 900]) {
    const res = terminateSessionTaskProcess({ pid: blockedPid, rawProcs, currentPid: 300, killFn: fakeKill });
    assert.equal(res.ok, false, `PID ${blockedPid} must be blocked`);
  }
  assert.equal(killed.length, 0);

  // Must permit genuine session task descendant under LS
  const okRes = terminateSessionTaskProcess({ pid: 401, rawProcs, currentPid: 300, killFn: fakeKill });
  assert.equal(okRes.ok, true);
  assert.deepEqual(killed, [[401, 'SIGTERM']]);
});

test('cleanOrphanSidecars, cleanOldSpills, and inspectHooksHealth enforce guardrails', async () => {
  const { home, paths } = makeTempPaths();
  try {
    const killed = [];
    const fakeKill = (pid, sig) => {
      if (sig === 0) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      killed.push([pid, sig]);
    };
    const cleaned = await cleanOrphanSidecars([
      { pid: 901, ppid: 1, age_sec: 500, rss_mb: 30, args: 'node sidecar_sdk/register_loader.js main.mjs' },
      { pid: 902, ppid: 200, age_sec: 500, rss_mb: 30, args: 'node sidecar_sdk/register_loader.js main.mjs' },
      { pid: 903, ppid: 1, age_sec: 500, rss_mb: 100, args: '/Applications/Antigravity.app/Contents/MacOS/Antigravity' }
    ], DEFAULT_CONFIG, fakeKill);
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].pid, 901);

    const oldSpill = join(paths.spillsDir, 'spill-old.txt');
    writeFileSync(oldSpill, 'old');
    const oldDate = new Date(Date.now() - 48 * 3600 * 1000);
    utimesSync(oldSpill, oldDate, oldDate);
    assert.equal(cleanOldSpills(paths, DEFAULT_CONFIG), 1);

    mkdirSync(join(paths.geminiDir, 'config'), { recursive: true });
    writeFileSync(paths.hooksPath, JSON.stringify({ 'orca-status': { PreToolUse: 'command -p cat >/dev/null &' } }));
    const hh = inspectHooksHealth(paths);
    assert.equal(hh.ok, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
