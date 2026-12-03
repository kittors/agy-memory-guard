import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConfigStore } from '../lib/config.mjs';
import { startSidecarServer } from '../lib/panel-ui.mjs';

test('startSidecarServer enforces token auth, serves UI/health, and handles config/action endpoints', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-mg-ui-'));
  const configStore = createConfigStore(join(dir, 'config.json'));
  const mockGuard = {
    async getFullState() {
      return {
        snapshot: {
          status: 'HEALTHY',
          ag_total_mb: 1800,
          swap: { used_mb: 1200, total_mb: 3072 },
          language_server: { pid: 1000, etime: '10:00', mem_mb: 500, total_fds: 420, closed_sockets: 0, brain_fds: 50, conv_db_fds: 30, cli_conv_fds: 20, has_gomemlimit: true, gomemlimit_value: '3072MiB' },
          renderers: { count: 4, total_mb: 600, max_mb: 300 },
          gpu_mb: 300,
          ag_main_mb: 100,
          sidecars: [],
          rpc_listconv_rpm: 6,
          active_conversations_15m: 2,
          launcher_guard: { present: true, synced: true, gomemlimit: '3072MiB', gogc: '50' }
        },
        slopeMbPerHour: 12.5,
        history: [],
        hotspots: { brainHotspots: [], cliDbCount: 20, cliStaleCount: 0 },
        rendererHeaps: { available: true, port: 63254, targets: [], totalUsedMb: 50, totalHeapMb: 80 },
        launchAgent: { installed: true, loaded: true, state: 'running', intervalSec: 900, label: 'com.kittors.agy-memory-guard', recentAlerts: [] },
        archives: { brainArchives: [], cliArchive: { count: 0, sizeMb: 0 } },
        config: configStore.get()
      };
    },
    async runRendererGc() { return { ok: true, gcCount: 2, reclaimedUsedMb: 42.5, reclaimedTotalMb: 60 }; },
    async runSafeAutoHeal() { return { orphansCleaned: [], brainArchived: [], cliArchived: { archivedCount: 0 }, spillsRemoved: 0 }; },
    async healLauncher() { return { ok: true, gomemlimit: '2560MiB', gogc: '50' }; },
    async restartSidecar() { return { ok: true, message: 'restarted' }; },
    async archiveConversation() { return { ok: true, archived: [] }; },
    async restoreArchive() { return { ok: true, restoredCount: 5 }; },
    async toggleLaunchAgent() { return { ok: true }; },
    async triggerLaunchAgent() { return { ok: true }; }
  };

  const server = await startSidecarServer({
    port: 49389,
    token: 'mg-secret-token',
    guardService: mockGuard,
    configStore
  });

  try {
    const health = await fetch(`http://127.0.0.1:${server.port}/health`).then(r => r.json());
    assert.equal(health.ok, true);

    const html = await fetch(`http://127.0.0.1:${server.port}/`).then(r => r.text());
    assert.match(html, /Memory Guard/);
    assert.match(html, /role="tablist"/);
    assert.match(html, /data-tab="overview"/);
    assert.match(html, /data-tab="processes"/);
    assert.match(html, /data-tab="governance"/);
    assert.match(html, /data-icon="refresh-cw"/);
    assert.match(html, /data-icon="settings"/);
    assert.doesNotMatch(html, /id="btn-theme"/);
    assert.match(html, /sn-seg/);
    assert.match(html, /sn-switch/);
    assert.doesNotMatch(html, /<select\b/i);
    assert.doesNotMatch(html, /linear-gradient|radial-gradient/i);
    assert.doesNotMatch(html, /一键|智能|赋能|极致/);
    assert.doesNotMatch(html, /window\.confirm/);
    // Validate inline script parses cleanly with zero syntax errors
    const scriptMatch = html.match(/<script>\s*([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1], 'inline script should exist');
    assert.doesNotThrow(() => new Function(scriptMatch[1]), 'inline script must parse cleanly');

    const unauth = await fetch(`http://127.0.0.1:${server.port}/api/state`);
    assert.equal(unauth.status, 401);

    const stateRes = await fetch(`http://127.0.0.1:${server.port}/api/state`, {
      headers: { 'x-sidecar-token': 'mg-secret-token' }
    });
    assert.equal(stateRes.status, 200);
    const stateBody = await stateRes.json();
    assert.equal(stateBody.snapshot.status, 'HEALTHY');

    const cfgRes = await fetch(`http://127.0.0.1:${server.port}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'mg-secret-token' },
      body: JSON.stringify({ default_gomemlimit: '2560MiB', ls_mem_warn_mb: 2560 })
    });
    assert.equal(cfgRes.status, 200);
    const cfgBody = await cfgRes.json();
    assert.equal(cfgBody.config.default_gomemlimit, '2560MiB');
    assert.equal(cfgBody.config.ls_mem_warn_mb, 2560);

    const gcRes = await fetch(`http://127.0.0.1:${server.port}/api/action/gc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sidecar-token': 'mg-secret-token' },
      body: '{}'
    });
    assert.equal(gcRes.status, 200);
    assert.equal((await gcRes.json()).reclaimedUsedMb, 42.5);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
